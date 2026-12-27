import test from "node:test";
import assert from "node:assert/strict";
import { emptyWatchlists, mergeWatchlists, setListMovie, watchlistMovies } from "../src/watchlists.js";

test("adding the same movie twice does not duplicate it", () => {
  const movie = { id: 42, title: "Example" };
  const state = setListMovie(setListMovie(emptyWatchlists(), "default", movie, true), "default", movie, true);
  assert.deepEqual(state.lists[0].movies, [movie]);
});

test("movie identifiers are compared consistently across lists", () => {
  const lists = [
    { id: "default", name: "My watchlist", movies: [{ id: 42 }] },
    { id: "weekend", name: "Weekend", movies: [{ id: "42" }, { id: 7 }] },
  ];
  assert.deepEqual(watchlistMovies(lists).map((movie) => movie.id), [42, 7]);
});

test("an unknown list leaves the watchlist state unchanged", () => {
  const state = emptyWatchlists();
  assert.equal(setListMovie(state, "missing", { id: 42 }, true), state);
});

test("merging repeated incoming movies keeps one copy and preserves the inputs", () => {
  const base = emptyWatchlists();
  const incoming = { lists: [{ id: "guest", name: "My watchlist", movies: [{ id: 42 }, { id: "42" }] }], lastListId: "guest" };
  const merged = mergeWatchlists(base, incoming);
  assert.equal(merged.lastListId, "default");
  assert.deepEqual(merged.lists[0].movies, [{ id: 42 }]);
  assert.deepEqual(base.lists[0].movies, []);
  assert.equal(incoming.lists[0].movies.length, 2);
});
