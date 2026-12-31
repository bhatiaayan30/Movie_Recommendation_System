import test, { after, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import { createElement as h, act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { compactLists, emptyWatchlists, rebaseLists, setListMovie, validLists } from "../src/watchlists.js";
import { computeSurfaceTokens, contrastRatio } from "../src/utils/appearance.js";
import { getAuthSession, setMovieActivityAccount, saveMovieActivity } from "../src/api/auth.js";
import { getDemoResponse } from "../src/api/demoCatalog.js";
import { sortHistory } from "../src/context/saveQueue.js";

let server, root, dom, app, ctx;
const originalFetch = globalThis.fetch;
const movie = { id: 5, title: "Example" };
const member = { authenticated: true, user: { id: "u", name: "Sam", email: "sam@example.com" } };
const guest = { authenticated: false, user: null };
const json = (value, status = 200) => Response.json(value, { status });
const calls = [];
const load = async path => (await server.ssrLoadModule("/src/" + path + ".jsx")).default;

before(async () => {
  dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/" });
  const { window } = dom;
  Object.assign(globalThis, { window, document: window.document, location: window.location,
    localStorage: window.localStorage, IS_REACT_ACT_ENVIRONMENT: true });
  document.cookie = "csrftoken=fixture";
  server = await createServer({ envDir: false, server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true } });
  ctx = await server.ssrLoadModule("/src/context/AppContext.jsx");
});

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = null;
  calls.length = 0;
  localStorage.clear();
  globalThis.fetch = originalFetch;
});

after(async () => {
  await server?.close();
  dom?.window.close();
});

function mockApi({ session = member, lists = emptyWatchlists(), override = () => null } = {}) {
  globalThis.fetch = async (url, options = {}) => {
    const path = new URL(url, location.origin).pathname.replace(/^\/api/, "");
    const body = options.body && JSON.parse(options.body);
    calls.push([path, body, url]);
    const custom = override(path, body);
    if (custom) return custom;
    if (path === "/auth/session/") return json(session);
    if (path === "/auth/logout/") return json(guest);
    if (path === "/watchlists/") return json(body ? { revision: body.revision + 1 } : { ...lists, revision: 0 });
    if (path === "/activity/sync/") return json({ changed: [5] });
    if (path === "/activity/") return json({ results: [] });
    if (path === "/watch/providers/") return json({ results: [] });
    return json({ genres: [], results: [movie], total_results: 1, total_pages: 1 });
  };
}

async function mount(elements = [], url = "/") {
  function Probe() {
    app = ctx.useApp();
    return null;
  }
  root = createRoot(document.querySelector("#root"));
  await act(async () => {
    root.render(h(MemoryRouter, { initialEntries: [url] }, h(ctx.AppProvider, null, h(Probe), ...elements)));
  });
}

test("invalid or unavailable session never becomes a guest implicitly", async () => {
  for (const response of [new Response("<html>"), new Response("{", { headers: { "content-type": "application/json" } }),
    json({}), json({ authenticated: true, user: {} })]) {
    globalThis.fetch = async () => response;
    await assert.rejects(getAuthSession);
  }
  globalThis.fetch = async () => { throw new Error("offline"); };
  await mount();
  assert.equal(app.authReady, false);
  assert.ok(app.sessionError);
  assert.equal(localStorage.getItem("movezen-watchlists-guest"), null);
  mockApi({ session: guest });
  await act(async () => app.retrySession());
  assert.ok(app.authReady && !app.signedIn);
});

test("mounted provider retains a failed list save when activity succeeds, then retries only lists", async () => {
  let offline = true;
  mockApi({ override: (path, body) => path === "/watchlists/" && body && offline ? json({ detail: "Try later" }, 503) : null });
  await mount();
  assert.ok(app.activityReady);
  await act(async () => {
    app.setWatchlistMovie(movie, "default", true);
    app.saveRating(movie, 8);
  });
  assert.equal(app.activityError, "Try later");
  assert.equal(app.watchlist.length, 1);
  offline = false;
  await act(async () => app.retryActivitySync());
  assert.equal(app.activityError, "");
  assert.equal(calls.filter(([p]) => p === "/activity/sync/").length, 1);
  assert.equal(calls.filter(([p, b]) => p === "/watchlists/" && b).length, 2);
  assert.equal(calls.filter(([p]) => p === "/activity/").length, 1);
});

test("failed rating is not shown as saved and cancellation keeps the account active", async () => {
  mockApi({ override: path => path === "/activity/sync/" ? json({ detail: "Offline" }, 503) : null });
  await mount([h(await load("components/MovieRating"), { movie })]);
  await act(async () => app.saveRating(movie, 7));
  assert.match(document.body.textContent, /Rating not confirmed/);
  window.confirm = () => false;
  await act(async () => app.signOut());
  assert.ok(app.signedIn);
  assert.equal(calls.some(([p]) => p === "/auth/logout/"), false);
});

test("immediate logout drains edits first, and a cancelled account cannot write", async () => {
  mockApi();
  await mount();
  await act(async () => {
    app.saveRating(movie, 7.5);
    await app.signOut();
  });
  assert.deepEqual(calls.slice(-2).map(([p]) => p), ["/activity/sync/", "/auth/logout/"]);
  const body = calls.at(-2)[1];
  assert.equal(body.patch, true);
  assert.deepEqual(body.items[0].before, { rating: null });
  assert.equal(app.signedIn, false);
  setMovieActivityAccount("old");
  const queued = saveMovieActivity([]);
  setMovieActivityAccount("next");
  await assert.rejects(queued, /cancelled/);
});

test("over-cap guest merge is deferred and leaves the account usable", async () => {
  const lists = emptyWatchlists();
  for (let i = 1; i < 50; i++) lists.lists.push({ id: String(i), name: String(i), movies: [] });
  const pending = emptyWatchlists();
  pending.lists.push({ id: "more", name: "Later", movies: [movie] });
  localStorage.setItem("movezen-watchlists-guest", JSON.stringify(pending));
  mockApi({ lists });
  const { AccountStatus } = await server.ssrLoadModule("/src/App.jsx");
  await mount([h(AccountStatus)]);
  assert.equal(app.watchlists.lists.length, 50);
  assert.equal(app.activityReady, true);
  assert.match(app.importNotice, /Guest lists kept/);
  assert.deepEqual(JSON.parse(localStorage.getItem("movezen-watchlists-guest")), pending);
  assert.equal(validLists({ lists: null }), false);
  const combine = document.querySelector(".sync-banner button");
  assert.match(combine.textContent, /Combine guest films/);
  await act(async () => combine.click());
  assert.equal(app.watchlists.lists.length, 50);
  assert.equal(app.watchlist[0].id, movie.id);
  assert.equal(app.guestDeferred, false);
});

test("bounded list encoding retains every reference and rebases independent edits", () => {
  const value = emptyWatchlists();
  const movies = Array.from({ length: 5000 }, (_, i) => ({ id: i + 1, title: "映".repeat(180), overview: "x".repeat(800) }));
  value.lists[0].movies = movies;
  for (let i = 1; i < 50; i++) value.lists.push({ id: String(i), name: String(i), movies });
  const encoded = compactLists(value);
  assert.ok(Buffer.byteLength(JSON.stringify(encoded)) < 2000000);
  assert.equal(encoded.catalog.length, 5000);
  assert.equal(encoded.lists[49].movies.length, 5000);
  const start = emptyWatchlists();
  const mine = setListMovie(start, "default", movie, true);
  const theirs = setListMovie(start, "default", { id: 6 }, true);
  assert.deepEqual(rebaseLists(start, mine, theirs).lists[0].movies.map(m => m.id), [5, 6]);
  assert.deepEqual(sortHistory([{ id: 1 }, { id: 3, watchedAt: 2 }, { id: 2, watchedAt: 2 }]).map(m => m.id), [2, 3, 1]);
});

test("custom mixed surfaces choose readable regular and muted text", () => {
  for (const surface of ["#ffffff", "#000000", "#757575", "#997799"]) {
    const background = surface === "#ffffff" ? "#000000" : "#ffffff";
    const t = computeSurfaceTokens({ surface, background });
    for (const [bg, ink, muted] of [[surface,t.panelInk,t.panelMuted],[background,t.ink,t.muted],[t.raised,t.raisedInk,t.raisedMuted]]) {
      assert.ok(contrastRatio(bg, ink) >= 4.5 && contrastRatio(bg, muted) >= 4.5);
    }
  }
});

test("region fallback, single card link and guest account copy", async () => {
  mockApi({ session: guest });
  await mount([h(await load("components/Navbar")), h(await load("components/MovieCard"), { movie }),
    h(await load("pages/SettingsPage")), h(await load("pages/PaymentsPage")), h(await load("pages/ProfilePage"))]);
  const flag = document.querySelector(".region-trigger img");
  await act(async () => flag.dispatchEvent(new window.Event("error")));
  assert.equal(document.querySelector(".region-code-fallback").textContent, "IN");
  assert.equal(document.querySelectorAll(".movie-card a").length, 1);
  assert.ok(document.querySelector(".movie-card .quick-save"));
  assert.match(document.body.textContent, /Sign in to rate films/);
  assert.equal(document.querySelector(".payment-plan-panel .account-state").textContent, "Guest access");
  const phone = document.querySelector("input[name=phone]");
  phone.value = "1-----2";
  assert.equal(phone.checkValidity(), false);
  phone.value = "+1 (234) 567";
  assert.ok(phone.checkValidity());
});

test("recommendations honor the artifact and show the eight-genre limit", async () => {
  mockApi();
  await mount([h(await load("pages/RecommendationsPage"))]);
  const buttons = document.querySelectorAll(".recommendation-genres button");
  for (const button of [...buttons].slice(0, 8)) await act(async () => button.click());
  assert.equal(buttons[8].disabled, true);
  const status = document.querySelector(".recommendation-genres [aria-live=polite]");
  assert.match(status.textContent, /8 of 8 selected · Remove a genre/);
  assert.equal(status.getAttribute("aria-atomic"), "true");
  assert.ok([...buttons].every(button => button.disabled === (button.getAttribute("aria-pressed") === "false")));
  assert.ok(calls.some(([p]) => p === "/recommendations/"));
  assert.ok(calls.every(([, , url]) => !url.includes("diversity=")));
  await act(async () => buttons[0].click());
  assert.equal(buttons[8].disabled, false);
  assert.match(status.textContent, /7 of 8 selected · Choose genres/);
});

test("catalog labels use actual counts, applied searches and sample provenance", async () => {
  mockApi({ override: path => path === "/movies/trending/" ? json({ __demo: true, results: [] }) : null });
  await mount([h(await load("pages/SeriesPage")), h(await load("pages/MoviesPage")), h(await load("pages/DiscoverPage"))], "/?query=a");
  assert.match(document.body.textContent, /1 on this page/);
  assert.match(document.body.textContent, /Sample catalog/);
  assert.doesNotMatch(document.body.textContent, /Results for “a”/);
  assert.match(document.body.textContent, /at least two characters/i);
});

test("compact GET expands shared references and list conflicts merge both changes", async () => {
  let writes = 0;
  mockApi({ override: (path, body) => {
    if (path !== "/watchlists/") return null;
    if (body) return ++writes === 1 ? json({ detail: "Stale" }, 409) : json({ revision: 3 });
    return json({ revision: writes + 1, lastListId: "default",
      lists: [{ id: "default", name: "Saved", movies: writes ? [1, 2] : [1] }],
      cardsById: { 1: { id: 1 }, 2: { id: 2 } } });
  } });
  await mount();
  await act(async () => app.setWatchlistMovie(movie, "default", true));
  assert.equal(writes, 2);
  assert.deepEqual(app.watchlist.map(item => item.id), [5, 1, 2]);
});

test("malformed guest data is preserved before resetting and demo TV genres match titles", async () => {
  localStorage.setItem("movezen-watchlists-guest", "{broken");
  mockApi({ session: guest });
  await mount();
  assert.equal(localStorage.getItem("movezen-watchlists-recovery"), "{broken");
  assert.ok(app.activityReady);
  const genres = getDemoResponse("/series/genres/").genres;
  assert.ok(genres.some(genre => genre.id === 10765));
  assert.ok(getDemoResponse("/series/?genre=10765").results.length);
});

test("guest profile explains ratings, required labels stay together and billing stays a preview", async () => {
  mockApi({ session: guest });
  await mount([h(await load("pages/ProfilePage")), h(await load("pages/PaymentsPage"))]);
  const link = document.querySelector(".history-section a");
  assert.equal(link.textContent, "Sign in to rate films");
  assert.equal(link.getAttribute("href"), "/signin?next=%2Fprofile");
  for (const name of ["name", "email"]) {
    const input = document.querySelector(`.account-form input[name="${name}"]`);
    assert.equal(input.required, true);
    assert.equal(input.labels[0].querySelector("span > em[aria-hidden=true]").textContent, "*");
  }
  const plan = document.querySelector(".payment-plan-panel");
  assert.doesNotMatch(plan.textContent, /current plan|current account|active/i);
  assert.match(plan.textContent, /stay on this device/);
  assert.equal(document.querySelectorAll(".plan-coming-soon").length, 3);
});

test("member settings and plan reflect the signed-in account", async () => {
  mockApi({ session: { ...member, user: { ...member.user, tier: "plus" } } });
  await mount([h(await load("pages/SettingsPage")), h(await load("pages/PaymentsPage")), h(await load("pages/ProfilePage"))]);
  const library = document.querySelector(".settings-activity-panel");
  assert.match(library.textContent, /ratings sync with your Movzen account/);
  assert.doesNotMatch(library.textContent, /guest|sign in to rate/i);
  assert.match(document.querySelector(".history-section").textContent, /leave a rating/);
  assert.equal(document.querySelector(".payment-plan-panel h2").textContent, "Movzen Plus");
  assert.equal(document.querySelector(".payment-plan-panel .account-state").textContent, "Current access");
});

test("one movie and one series use singular totals and one accessible search hint", async () => {
  mockApi();
  await mount([h(await load("pages/SeriesPage")), h(await load("pages/MoviesPage"))], "/?query=a");
  assert.equal(document.querySelector(".result-count").textContent, "1 movie · 1 on this page");
  assert.equal(document.querySelector(".series-results-heading > p").textContent, "1 title");
  const search = document.querySelector(".series-search-field input");
  const hint = document.getElementById(search.getAttribute("aria-describedby"));
  assert.equal(hint.getAttribute("role"), "status");
  assert.equal(document.body.textContent.match(/characters? to search/gi)?.length, 1);
  assert.equal(document.querySelector(".series-results-heading h2").textContent, "Popular");
});

test("partial movie pages and applied TV searches preserve the actual totals", async () => {
  const results = [movie, { id: 9, title: "Second" }];
  mockApi({ override: path => path === "/movies/search/" || path === "/series/"
    ? json({ results, total_results: 42, total_pages: 3 }) : null });
  await mount([h(await load("pages/SeriesPage")), h(await load("pages/MoviesPage"))], "/?query=%20Arcane%20&page=3");
  assert.equal(document.querySelector(".result-count").textContent, "42 movies · 2 on this page");
  assert.equal(document.querySelector(".series-results-heading > p").textContent, "42 titles");
  assert.equal(document.querySelector(".series-results-heading h2").textContent, "Results for “Arcane”");
  assert.equal(document.querySelector(".series-search-hint"), null);
  assert.equal(document.querySelector(".series-search-field input").hasAttribute("aria-describedby"), false);
});
