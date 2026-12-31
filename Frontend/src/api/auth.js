import { compactLists, validLists } from "../watchlists.js";

const API_ROOT = (import.meta.env?.VITE_API_BASE_URL || "/api").replace(/\/$/, "");
let activitySyncQueue = Promise.resolve();
let activityAccountId = null;
let cachedCsrfToken = "";

function readCookie(name) {
  const prefix = name + "=";
  const part = document.cookie.split(";").map((value) => value.trim()).find((value) => value.startsWith(prefix));
  return part ? decodeURIComponent(part.slice(prefix.length)) : "";
}

function captureCsrfToken(response) {
  const headerToken = response?.headers?.get?.("X-CSRFToken");
  if (headerToken) cachedCsrfToken = headerToken;
  else {
    const cookieToken = readCookie("csrftoken");
    if (cookieToken) cachedCsrfToken = cookieToken;
  }
}

function getCsrfToken() {
  return cachedCsrfToken || readCookie("csrftoken");
}

async function fetchSessionCsrf() {
  const sessionResponse = await fetch(API_ROOT + "/auth/session/", {
    credentials: "include",
    signal: AbortSignal.timeout(10000),
    headers: { Accept: "application/json" },
  });
  captureCsrfToken(sessionResponse);
  if (!sessionResponse.ok) {
    const payload = await sessionResponse.json().catch(() => ({}));
    throw new Error(payload.detail || "Account service is unavailable. Please try again.");
  }
}

async function request(path, { method = "GET", body, allowCsrfRetry = false } = {}) {
  if (method !== "GET" && !getCsrfToken()) {
    await fetchSessionCsrf();
  }
  const csrfToken = method !== "GET" ? getCsrfToken() : "";
  const response = await fetch(API_ROOT + path, {
    method,
    credentials: "include",
    signal: AbortSignal.timeout(10000),
    headers: {
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(csrfToken ? { "X-CSRFToken": csrfToken } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  captureCsrfToken(response);
  const contentType = response.headers?.get?.("content-type") || "";
  const payload = await response.json().catch(() => null);
  if (response.status === 403 && allowCsrfRetry && !payload?.detail && !contentType.includes("application/json")) {
    cachedCsrfToken = "";
    await fetchSessionCsrf();
    if (getCsrfToken()) {
      return request(path, { method, body, allowCsrfRetry: false });
    }
  }
  if (!response.ok) throw Object.assign(new Error(payload?.detail || "Account service is unavailable. Please try again."), { status: response.status });
  if (!contentType.toLowerCase().includes("application/json") || !payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("The account service returned an invalid response.");
  }
  return payload;
}

export async function getAuthSession() {
  const session = await request("/auth/session/");
  const user = session.user;
  if (session.authenticated === false && user === null) return session;
  if (session.authenticated === true && user?.id && typeof user.email === "string") return session;
  throw new Error("Invalid account session. Try again.");
}
export const signUpWithEmail = (name, email, password) => request("/auth/signup/", { method: "POST", body: { name, email, password } });
export const signInWithEmail = (email, password) => request("/auth/login/", { method: "POST", body: { email, password } });
export const signInWithGoogle = (credential) => request("/auth/google/", { method: "POST", body: { credential }, allowCsrfRetry: true });
export const signInWithGoogleAccessToken = (accessToken) => request("/auth/google/", { method: "POST", body: { access_token: accessToken }, allowCsrfRetry: true });
export const updateAccountProfile = (profile) => request("/auth/profile/", { method: "PUT", body: profile });
export const signOutFromAccount = async () => {
  try {
    return await request("/auth/logout/", { method: "POST", body: {} });
  } finally {
    cachedCsrfToken = "";
  }
};
export const getAdminOverview = () => request("/admin/overview/");
export const getAdminUsers = ({ query = "", role = "", tier = "", page = 1, limit = 50 } = {}) => {
  const params = new URLSearchParams();
  if (query.trim()) params.set("query", query.trim());
  if (role) params.set("role", role);
  if (tier) params.set("tier", tier);
  if (page > 1) params.set("page", String(page));
  if (limit !== 50) params.set("limit", String(limit));
  const suffix = params.toString();
  return request("/admin/users/" + (suffix ? "?" + suffix : ""));
};
export const updateAdminUserTier = (userId, tier) => request(`/admin/users/${encodeURIComponent(userId)}/tier/`, { method: "PUT", body: { tier } });
export async function getMovieActivity() {
  const data = await request("/activity/");
  if (!Array.isArray(data.results) || !data.results.every(row => row?.id && row.movie?.id === row.id &&
      typeof row.watched === "boolean" && (row.rating === null || Number.isFinite(row.rating)))) {
    throw new Error("Invalid activity response.");
  }
  return data;
}

export async function getWatchlists() {
  const data = await request("/watchlists/?compact=1");
  if (data.cardsById && Array.isArray(data.lists)) {
    data.lists = data.lists.map(group => ({
      ...group, movies: group.movies.map(id => data.cardsById[id]),
    }));
    delete data.cardsById;
  }
  if (!validLists(data) || !Number.isInteger(data.revision)) throw new Error("Invalid watchlist response.");
  return data;
}

export const setMovieActivityAccount = id => { activityAccountId = id == null ? null : String(id); };

function enqueue(accountId, operation) {
  const expected = accountId == null ? null : String(accountId);
  activitySyncQueue = activitySyncQueue.catch(() => {}).then(() => {
    if (!expected || activityAccountId !== expected) throw new Error("Save cancelled after account change.");
    return operation(expected);
  });
  return activitySyncQueue;
}

export function saveWatchlists(value, accountId = activityAccountId) {
  return enqueue(accountId, async account => {
    const saved = await request("/watchlists/", { method: "PUT", body: { ...compactLists(value), account } });
    if (!Number.isInteger(saved.revision)) throw new Error("Watchlist save was not confirmed.");
    return { ...value, revision: saved.revision };
  });
}

export function saveMovieActivity(items, patch = true, accountId = activityAccountId) {
  return enqueue(accountId, async account => {
    const data = await request("/activity/sync/", { method: "POST", body: { account, items, patch } });
    if (!Array.isArray(patch ? data.changed : data.results)) throw new Error("Activity save was not confirmed.");
    return data;
  });
}
