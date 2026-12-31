import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";

// Exercise the production bundle without a network, a database or real accounts.
const server = await preview({ configFile: false, preview: { host: "127.0.0.1", port: 0 } });
const origin = server.resolvedUrls.local[0];
const film = {
  id: 27205, title: "Inception", poster_path: "/poster.jpg", release_date: "2010-07-15",
  overview: "A team is given an unexpected assignment. ".repeat(9),
  genres: [{ name: "Action" }, { name: "Science Fiction" }, { name: "Crime" }],
  runtime: 148, vote_average: 8.4, vote_count: 41215, tagline: "A story in a dream."
};
const show = { ...film, id: 1396, name: "Breaking Bad", first_air_date: "2008-01-20", number_of_seasons: 5 };
let browser;
try {
  browser = await chromium.launch({ channel: process.env.CHROMIUM_CHANNEL || undefined });
  for (const width of [320, 390, 700, 1440]) {
    const page = await browser.newPage({
      viewport: { width, height: 844 }, isMobile: width <= 700, hasTouch: width <= 700,
    });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.hostname === "image.tmdb.org") {
        return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"/>' });
      }
      if (url.pathname.startsWith("/api/")) {
        const data = {
          "/api/auth/session/": { authenticated: false, user: null },
          "/api/movies/27205/": film, "/api/series/1396/": show,
        };
        return route.fulfill({ json: data[url.pathname] ?? { results: [] },
          headers: { "Access-Control-Allow-Origin": new URL(origin).origin, "Access-Control-Allow-Credentials": "true" } });
      }
      return url.origin === new URL(origin).origin ? route.continue() : route.abort();
    });
    for (const [path, prefix] of [["movies/27205", "detail"], ["series/1396", "series-detail"]]) {
      await page.goto(new URL(path, origin).href);
      const poster = page.locator("." + prefix + "-poster");
      await poster.evaluate(image => image.decode(), null, { timeout: 10000 });
      const cover = await poster.boundingBox();
      assert.ok(cover?.width && cover?.height);
      const items = page.locator("." + prefix + "-copy > :is(h1, p, div, form)");
      assert.ok(await items.count() >= 4);
      for (const item of await items.all()) {
        const box = await item.boundingBox();
        if (!box) continue;
        const clear = box.x >= cover.x + cover.width || box.x + box.width <= cover.x + 0.5 ||
          box.y >= cover.y + cover.height - 0.5 || box.y + box.height <= cover.y;
        assert.ok(clear, path + " at " + width + "px overlaps " + await item.evaluate(el => el.className || el.tagName));
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      console.log("PASS", path, width);
    }
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
