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
    headers: {
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(csrfToken ? { "X-CSRFToken": csrfToken } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  captureCsrfToken(response);
  const contentType = response.headers?.get?.("content-type") || "";
  const payload = await response.json().catch(() => ({}));
  if (response.status === 403 && allowCsrfRetry && !payload.detail && !contentType.includes("application/json")) {
    cachedCsrfToken = "";
    await fetchSessionCsrf();
    if (getCsrfToken()) {
      return request(path, { method, body, allowCsrfRetry: false });
    }
  }
  if (!response.ok) throw new Error(payload.detail || "Account service is unavailable. Please try again.");
  return payload;
}

export const getAuthSession = () => request("/auth/session/");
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
export const getMovieActivity = () => request("/activity/");
export const getWatchlists = () => request("/watchlists/");
export const saveWatchlists = (value, accountId = activityAccountId) => {
  const expectedAccountId = accountId == null ? null : String(accountId);
  const operation = activitySyncQueue.catch(() => {}).then(() => {
    if (!expectedAccountId || activityAccountId !== expectedAccountId) return null;
    return request("/watchlists/", { method: "PUT", body: value });
  });
  activitySyncQueue = operation;
  return operation;
};
export const setMovieActivityAccount = (id) => { activityAccountId = id == null ? null : String(id); };
export const saveMovieActivity = (items, replace = true, accountId = activityAccountId) => {
  const expectedAccountId = accountId == null ? null : String(idOrNull(accountId));
  const operation = activitySyncQueue.catch(() => {}).then(() => {
    if (!expectedAccountId || activityAccountId !== expectedAccountId) return { results: [] };
    return request("/activity/sync/", { method: "POST", body: { items, replace } });
  });
  activitySyncQueue = operation;
  return operation;
};

function idOrNull(value) {
  return value == null ? null : String(value);
}
