export const DEFAULT_TITLE = "Movzen | Find your next favorite";
export const DEFAULT_DESCRIPTION =
  "Movzen is your space to discover films, save your next watch, and find stories made for your mood.";
export const SITE_NAME = "Movzen";

const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p/";

export function normalizeSiteUrl(rawUrl) {
  if (typeof rawUrl !== "string") return "";
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    const pathname = parsed.pathname.replace(/\/+$/, "");
    return pathname && pathname !== "/" ? parsed.origin + pathname : parsed.origin;
  } catch {
    return "";
  }
}

export function buildCanonicalUrl(pathname, siteUrl) {
  const base = normalizeSiteUrl(siteUrl);
  if (!base || typeof pathname !== "string") return "";
  const cleanPath = pathname.split(/[?#]/, 1)[0].trim();
  if (!cleanPath) return "";
  const withLeadingSlash = cleanPath.startsWith("/") ? cleanPath : "/" + cleanPath;
  const normalizedPath = withLeadingSlash === "/" ? "/" : withLeadingSlash.replace(/\/+$/, "") || "/";
  return base + normalizedPath;
}

export function truncateDescription(text, maxLength = 160) {
  const cleaned = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const limit = Number.isFinite(maxLength) && maxLength > 1 ? Math.floor(maxLength) : 160;
  if (cleaned.length <= limit) return cleaned;
  const slice = cleaned.slice(0, limit - 1);
  const lastSpace = slice.lastIndexOf(" ");
  const boundary = lastSpace >= Math.floor(limit * 0.6) ? slice.slice(0, lastSpace) : slice;
  return boundary.replace(/[,;:.!?\-—–\s]+$/, "") + "…";
}

function buildTmdbImageUrl(path, size) {
  if (typeof path !== "string" || !/^\/[A-Za-z0-9._-]+$/.test(path)) return "";
  return `${TMDB_IMAGE_BASE}${size}${path}`;
}

export function buildMovieMeta(movie, siteUrl = "", fallbackId = "") {
  const id = movie?.id ?? fallbackId;
  const canonicalPath = id ? `/movies/${encodeURIComponent(String(id))}` : "";
  const titleText = typeof movie?.title === "string" ? movie.title.trim() : "";
  if (!titleText) {
    return {
      title: "Movie details | Movzen",
      description: "Explore film details, cast, ratings, and where to watch on Movzen.",
      type: "video.movie",
      image: "",
      canonicalPath,
      canonicalUrl: buildCanonicalUrl(canonicalPath, siteUrl),
    };
  }
  const year = typeof movie?.release_date === "string" ? movie.release_date.slice(0, 4) : "";
  const genres = Array.isArray(movie?.genres)
    ? movie.genres.map((genre) => genre?.name).filter(Boolean).slice(0, 3).join(", ")
    : "";
  const fallbackDescription = [
    year ? `${titleText} (${year})` : titleText,
    genres ? `— ${genres}` : "",
    "on Movzen. View synopsis, cast, viewer ratings, streaming availability, and similar films.",
  ].filter(Boolean).join(" ");
  const image = buildTmdbImageUrl(movie?.backdrop_path, "w1280") || buildTmdbImageUrl(movie?.poster_path, "w500");
  return {
    title: `${titleText} | Movzen`,
    description: truncateDescription(movie?.overview) || truncateDescription(fallbackDescription),
    type: "video.movie",
    image,
    canonicalPath,
    canonicalUrl: buildCanonicalUrl(canonicalPath, siteUrl),
  };
}

export function buildSeriesMeta(show, siteUrl = "", fallbackId = "") {
  const id = show?.id ?? fallbackId;
  const canonicalPath = id ? `/series/${encodeURIComponent(String(id))}` : "";
  const nameText = typeof show?.name === "string" ? show.name.trim() : "";
  if (!nameText) {
    return {
      title: "Series details | Movzen",
      description: "Explore TV series details, seasons, cast, and ratings on Movzen.",
      type: "video.tv_show",
      image: "",
      canonicalPath,
      canonicalUrl: buildCanonicalUrl(canonicalPath, siteUrl),
    };
  }
  const year = typeof show?.first_air_date === "string" ? show.first_air_date.slice(0, 4) : "";
  const genres = Array.isArray(show?.genres)
    ? show.genres.map((genre) => genre?.name).filter(Boolean).slice(0, 3).join(", ")
    : "";
  const fallbackDescription = [
    year ? `${nameText} (${year})` : nameText,
    genres ? `— ${genres}` : "",
    "on Movzen. Explore seasons, cast, viewer scores, and episode details.",
  ].filter(Boolean).join(" ");
  const image = buildTmdbImageUrl(show?.backdrop_path, "w1280") || buildTmdbImageUrl(show?.poster_path, "w500");
  return {
    title: `${nameText} | Movzen`,
    description: truncateDescription(show?.overview) || truncateDescription(fallbackDescription),
    type: "video.tv_show",
    image,
    canonicalPath,
    canonicalUrl: buildCanonicalUrl(canonicalPath, siteUrl),
  };
}
