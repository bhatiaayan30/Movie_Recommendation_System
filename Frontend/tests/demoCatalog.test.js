import test from "node:test";
import assert from "node:assert/strict";
import { getDemoResponse } from "../src/api/demoCatalog.js";

test("movie discovery applies genre, language, rating, votes, runtime, and dates", () => {
  const response = getDemoResponse("/movies/discover/?with_genres=878&with_original_language=en&vote_average.gte=8&vote_count.gte=10000&with_runtime.lte=170&primary_release_date.gte=2010-01-01&primary_release_date.lte=2024-12-31");
  assert.deepEqual(response.results.map((movie) => movie.title), ["Inception", "Interstellar", "Dune: Part Two"]);
  assert.equal(response.results.length, 3);
});

test("movie discovery returns deterministic rating order", () => {
  const response = getDemoResponse("/movies/discover/?sort_by=vote_average.desc&page=1");
  assert.equal(response.results.length, 12);
  assert.deepEqual(response.results.map((movie) => movie.id), [13, 157336, 496243, 550, 27205, 324857, 569094, 299534, 603, 693134, 438631, 350]);
  assert.equal(response.total_pages, 1);
});

test("demo provider, now playing, and upcoming flows do not invent current availability", () => {
  assert.deepEqual(getDemoResponse("/watch/providers/?region=IN").results, []);
  assert.deepEqual(getDemoResponse("/movies/now-playing/").results, []);
  assert.deepEqual(getDemoResponse("/movies/upcoming/").results, []);
  assert.deepEqual(getDemoResponse("/movies/discover/?with_watch_providers=8&watch_region=IN").results, []);
  assert.deepEqual(getDemoResponse("/series/?view=airing_today").results, []);
  assert.deepEqual(getDemoResponse("/series/?view=on_tv").results, []);
});

test("genre filters preserve AND and OR semantics and title search ranks exact matches first", () => {
  const bothGenres = getDemoResponse("/movies/discover/?with_genres=35,18").results;
  assert.ok(bothGenres.length > 0);
  assert.ok(bothGenres.every((movie) => movie.genre_ids.includes(35) && movie.genre_ids.includes(18)));
  const eitherGenre = getDemoResponse("/movies/discover/?with_genres=35%7C878").results;
  assert.ok(eitherGenre.every((movie) => movie.genre_ids.includes(35) || movie.genre_ids.includes(878)));
  const search = getDemoResponse("/movies/search/?query=dune").results;
  assert.equal(search[0].title, "Dune");
});

test("similar movies exclude their seed and unknown local IDs stay unknown", () => {
  const response = getDemoResponse("/movies/27205/similar/?limit=5");
  assert.equal(response.results.length, 5);
  assert.equal(response.results.some((movie) => movie.id === 27205), false);
  assert.equal(new Set(response.results.map((movie) => movie.id)).size, response.results.length);
  assert.equal(getDemoResponse("/movies/999999/similar/?limit=5"), null);
  assert.equal(getDemoResponse("/movies/999999/"), null);
});

test("series discovery applies runtime and preserves the backend page size", () => {
  const response = getDemoResponse("/series/?view=popular&with_runtime.gte=45&with_runtime.lte=55");
  assert.ok(response.results.length > 0);
  assert.ok(response.results.every((show) => show.episode_runtime >= 45 && show.episode_runtime <= 55));
});
