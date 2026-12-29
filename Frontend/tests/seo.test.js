import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCanonicalUrl,
  buildMovieJsonLd,
  buildMovieMeta,
  buildSeriesJsonLd,
  buildSeriesMeta,
  buildWebsiteJsonLd,
  normalizeSiteUrl,
  truncateDescription,
} from "../src/utils/seo.js";

test("normalizeSiteUrl keeps valid http(s) origins and strips trailing slashes", () => {
  assert.equal(normalizeSiteUrl("https://movzen.example/"), "https://movzen.example");
  assert.equal(normalizeSiteUrl("  https://movzen.example/app///  "), "https://movzen.example/app");
  assert.equal(normalizeSiteUrl("http://127.0.0.1:5173/"), "http://127.0.0.1:5173");
  assert.equal(normalizeSiteUrl(""), "");
  assert.equal(normalizeSiteUrl("ftp://movzen.example"), "");
  assert.equal(normalizeSiteUrl("javascript:alert(1)"), "");
  assert.equal(normalizeSiteUrl("not-a-url"), "");
});

test("buildCanonicalUrl normalizes paths and omits URL when siteUrl is missing or invalid", () => {
  assert.equal(buildCanonicalUrl("/", "https://movzen.example/"), "https://movzen.example/");
  assert.equal(buildCanonicalUrl("/movies/", "https://movzen.example"), "https://movzen.example/movies");
  assert.equal(buildCanonicalUrl("movies/27205/?ref=home#cast", "https://movzen.example/"), "https://movzen.example/movies/27205");
  assert.equal(buildCanonicalUrl("/movies", ""), "");
  assert.equal(buildCanonicalUrl("/movies", "invalid"), "");
  assert.equal(buildCanonicalUrl("", "https://movzen.example"), "");
});

test("truncateDescription collapses whitespace and truncates cleanly on word boundary", () => {
  assert.equal(truncateDescription("  Hello   world  "), "Hello world");
  assert.equal(truncateDescription(""), "");
  const longText = "A remarkable science fiction journey across distant worlds and dreams where every choice echoes through memory and time.";
  const truncated = truncateDescription(longText, 70);
  assert.ok(truncated.length <= 70);
  assert.ok(truncated.endsWith("…"));
  assert.equal(truncated.includes("  "), false);
});

test("buildMovieMeta produces movie metadata with image and canonical when siteUrl is set", () => {
  const meta = buildMovieMeta(
    {
      id: 27205,
      title: "Inception",
      overview: "A thief steals corporate secrets through dream-sharing technology.",
      release_date: "2010-07-15",
      backdrop_path: "/backdrop.jpg",
      poster_path: "/poster.jpg",
      genres: [{ name: "Sci-Fi" }],
    },
    "https://movzen.example/",
  );
  assert.equal(meta.title, "Inception | Movzen");
  assert.equal(meta.type, "video.movie");
  assert.equal(meta.image, "https://image.tmdb.org/t/p/w1280/backdrop.jpg");
  assert.equal(meta.canonicalPath, "/movies/27205");
  assert.equal(meta.canonicalUrl, "https://movzen.example/movies/27205");

  const withoutSiteUrl = buildMovieMeta({ id: 27205, title: "Inception", release_date: "2010-07-15" }, "");
  assert.equal(withoutSiteUrl.canonicalUrl, "");
  assert.equal(withoutSiteUrl.image, "");
  assert.match(withoutSiteUrl.description, /Inception \(2010\)/);
});

test("buildSeriesMeta produces series metadata and falls back to poster image", () => {
  const meta = buildSeriesMeta(
    {
      id: 224377,
      name: "Harry Potter",
      overview: "",
      first_air_date: "2026-01-01",
      poster_path: "/series-poster.jpg",
      genres: [{ name: "Sci-Fi & Fantasy" }, { name: "Drama" }],
    },
    "https://movzen.example",
  );
  assert.equal(meta.title, "Harry Potter | Movzen");
  assert.equal(meta.type, "video.tv_show");
  assert.equal(meta.image, "https://image.tmdb.org/t/p/w500/series-poster.jpg");
  assert.equal(meta.canonicalPath, "/series/224377");
  assert.equal(meta.canonicalUrl, "https://movzen.example/series/224377");
  assert.match(meta.description, /Harry Potter \(2026\)/);
});

test("JSON-LD builders emit valid structured data and omit empty/invalid fields", () => {
  const site = buildWebsiteJsonLd("https://movzen.example/");
  assert.equal(site["@type"], "WebSite");
  assert.equal(site.url, "https://movzen.example/");
  assert.equal(site.potentialAction["@type"], "SearchAction");

  const siteNoUrl = buildWebsiteJsonLd("");
  assert.equal(siteNoUrl.url, undefined);
  assert.equal(siteNoUrl.potentialAction, undefined);

  const movie = buildMovieJsonLd(
    {
      id: 27205,
      title: "Inception",
      overview: "Dream heist.",
      release_date: "2010-07-15",
      poster_path: "/poster.jpg",
      genres: [{ name: "Action" }, { name: "Sci-Fi" }],
      credits: { crew: [{ job: "Director", name: "Christopher Nolan" }], cast: [{ name: "Leonardo DiCaprio" }] },
      vote_average: 8.4,
      vote_count: 35000,
    },
    "https://movzen.example",
  );
  assert.equal(movie["@type"], "Movie");
  assert.equal(movie.aggregateRating.ratingValue, 8.4);
  assert.equal(movie.director[0].name, "Christopher Nolan");
  assert.equal(movie.url, "https://movzen.example/movies/27205");
  assert.equal(buildMovieJsonLd({ id: 1 }), null);

  const series = buildSeriesJsonLd(
    {
      id: 1396,
      name: "Breaking Bad",
      first_air_date: "2008-01-20",
      number_of_seasons: 5,
      number_of_episodes: 62,
      vote_average: 8.9,
      vote_count: 15000,
    },
    "https://movzen.example",
  );
  assert.equal(series["@type"], "TVSeries");
  assert.equal(series.numberOfSeasons, 5);
  assert.equal(series.numberOfEpisodes, 62);
  assert.equal(series.url, "https://movzen.example/series/1396");
  assert.equal(buildSeriesJsonLd({ id: 2 }), null);
});
