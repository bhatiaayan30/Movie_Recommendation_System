import { getDemoResponse } from "./demoCatalog";

const API_ROOT = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/$/, "");
const markDemo = (value) => value && typeof value === "object" ? { ...value, __demo: true } : value;
const demoFallback = (path) => {
  const demo = getDemoResponse(path);
  if (demo === null) throw new Error("That title is not in the local catalog.");
  return demo === undefined ? undefined : markDemo(demo);
};

async function request(path, { signal } = {}) {
  let response;
  try {
    response = await fetch(API_ROOT + path, {
      credentials: "include",
      headers: { Accept: "application/json" },
      signal,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    const demo = demoFallback(path);
    if (demo !== undefined) return demo;
    throw new Error("Movzen could not reach the movie service. Check that the Django API is running.");
  }

  const contentType = response.headers.get("content-type") || "";
  const payload = await response.json().catch(() => null);
  // A missing VITE_API_BASE_URL can make Vercel serve index.html for /api/*.
  // Treat that as a configuration error instead of rendering a misleading empty catalog.
  if (!contentType.toLowerCase().includes("application/json") || payload === null) {
    throw new Error("The movie API is not connected. Set VITE_API_BASE_URL to your Django backend URL ending in /api, then redeploy the frontend.");
  }
  if (!response.ok) {
    // Only fall back to the local sample when the server lacks TMDB credentials;
    // real upstream 404s and errors must remain visible with accurate messages.
    if (response.status === 503 && /TMDB_ACCESS_TOKEN|not configured/i.test(payload.detail || "")) {
      const demo = demoFallback(path);
      if (demo !== undefined) return demo;
    }
    throw new Error(payload.detail || "The movie service is unavailable right now.");
  }
  return payload;
}

export const getTrending = (signal) => request("/movies/trending/", { signal });
export const getPopular = (signal) => request("/movies/popular/", { signal });
export const getTopRated = (signal) => request("/movies/top-rated/", { signal });
export const getUpcoming = (signal) => request("/movies/upcoming/", { signal });
export const getNowPlaying = (signal) => request("/movies/now-playing/", { signal });
export const getGenres = (signal) => request("/genres/", { signal });
export const getWatchProviders = (region = "IN", signal) =>
  request("/watch/providers/?region=" + encodeURIComponent(region), { signal });
export const discoverMovies = (params, signal) => {
  const search = new URLSearchParams(params);
  return request("/movies/discover/?" + search.toString(), { signal });
};
export const getMovie = (id, signal) => request("/movies/" + encodeURIComponent(id) + "/", { signal });
export const getJson = (path, signal) => request(path, { signal });

const ALLOWED_IMAGE_SIZES = new Set(["w92", "w154", "w185", "w342", "w500", "w780", "w1280", "original"]);

export function imageUrl(path, size = "w500") {
  if (typeof path !== "string" || !/^\/[A-Za-z0-9._-]+$/.test(path)) return "";
  const safeSize = ALLOWED_IMAGE_SIZES.has(size) ? size : "w500";
  return "https://image.tmdb.org/t/p/" + safeSize + path;
}
