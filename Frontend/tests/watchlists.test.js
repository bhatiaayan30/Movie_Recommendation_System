import test from "node:test";
import assert from "node:assert/strict";
import { emptyWatchlists, mergeWatchlists, setListMovie, watchlistMovies } from "../src/watchlists.js";

test("quick add remembers the selected list and keeps movies in other lists", () => {
  const state = { lists: [...emptyWatchlists().lists, { id: "weekend", name: "Weekend", movies: [] }], lastListId: "default" };
  const movie = { id: 42, title: "Example" };
  const next = setListMovie(setListMovie(state, "default", movie, true), "weekend", movie, true);
  assert.equal(next.lastListId, "weekend");
  assert.equal(watchlistMovies(next.lists).length, 1);
  const removed = setListMovie(next, "weekend", movie, false);
  assert.equal(removed.lists[0].movies.length, 1);
  assert.equal(removed.lists[1].movies.length, 0);
  assert.equal(state.lists[0].movies.length, 0);
});

test("guest lists merge by name and retain their most recently used list", () => {
  const base = { lists: [...emptyWatchlists().lists, { id: "existing", name: "Weekend", movies: [{ id: 1 }] }], lastListId: "default" };
  const incoming = { lists: [{ id: "guest", name: "weekend", movies: [{ id: 1 }, { id: 2 }] }], lastListId: "guest" };
  const merged = mergeWatchlists(base, incoming);
  assert.equal(merged.lastListId, "existing");
  assert.deepEqual(merged.lists[1].movies.map((movie) => movie.id), [1, 2]);
  assert.equal(base.lists[1].movies.length, 1);
});
