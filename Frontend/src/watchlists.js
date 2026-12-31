export const emptyWatchlists = () => ({ lists: [{ id: "default", name: "My watchlist", movies: [] }], lastListId: "default" });

export function mergeWatchlists(base, incoming) {
  const lists = base.lists.map((list) => ({ ...list, movies: [...list.movies] }));
  let lastListId = base.lastListId;
  for (const source of incoming.lists) {
    let target = lists.find((list) => list.id === source.id || list.name.toLowerCase() === source.name.toLowerCase());
    if (!target) {
      target = { ...source, movies: [] };
      lists.push(target);
    }
    const ids = new Set(target.movies.map((movie) => String(movie.id)));
    for (const movie of source.movies) if (!ids.has(String(movie.id))) {
      target.movies.push(movie);
      ids.add(String(movie.id));
    }
    if (source.id === incoming.lastListId) lastListId = target.id;
  }
  return { lists, lastListId };
}

export function watchlistMovies(lists) {
  const movies = new Map();
  if (!Array.isArray(lists)) return [];
  for (const list of lists) for (const movie of list.movies) if (!movies.has(String(movie.id))) movies.set(String(movie.id), movie);
  return [...movies.values()];
}

export function setListMovie(state, listId, movie, present) {
  if (!state.lists.some((list) => list.id === listId)) return state;
  return { ...state, lastListId: listId, lists: state.lists.map((list) => {
    if (list.id !== listId) return list;
    const rest = list.movies.filter((item) => String(item.id) !== String(movie.id));
    return { ...list, movies: present ? [movie, ...rest] : rest };
  }) };
}

export function validLists(value) {
  return Array.isArray(value?.lists) && value.lists.some(list => list?.id === "default") &&
    value.lists.some(list => list?.id === value.lastListId) &&
    value.lists.every(list => typeof list?.name === "string" && typeof list.id === "string" &&
      Array.isArray(list.movies) && list.movies.every(movie => Number.isSafeInteger(Number(movie?.id)) && Number(movie.id) > 0));
}

export function checkCapacity(value) {
  if (!validLists(value) || value.lists.length > 50 || watchlistMovies(value.lists).length > 5000) {
    throw new Error("Keep up to 50 lists and 5,000 distinct movies across all lists.");
  }
  return value;
}

// Index shared movies once. At the maximum 250,000 references use <1.25 MB.
// Trim display metadata to the remaining budget without dropping membership.
export function compactLists(value) {
  checkCapacity(value);
  const movies = watchlistMovies(value.lists);
  const index = new Map(movies.map((movie, i) => [String(movie.id), i]));
  const lists = value.lists.map(({ id, name, movies }) => ({
    id, name, movies: movies.map(movie => index.get(String(movie.id))),
  }));
  const payload = { lists, lastListId: value.lastListId, revision: value.revision ?? 0, catalog: [] };
  const encoder = new TextEncoder();
  const bytes = item => encoder.encode(JSON.stringify(item)).length;
  const budget = Math.floor((1999000 - bytes(payload)) / Math.max(1, movies.length)) - 1;
  payload.catalog = movies.map(({ id, title, name, poster_path, release_date, vote_average, genre_names }) => {
    const card = { id, title: title || name, poster_path, release_date, vote_average, genre_names };
    for (const key of ["genre_names", "vote_average", "release_date", "poster_path"]) {
      if (bytes(card) <= budget) break;
      delete card[key];
    }
    if (typeof card.title === "string" && bytes(card) > budget) {
      const chars = Array.from(card.title);
      while (chars.length && bytes(card) > budget) {
        chars.length = Math.floor(chars.length * 0.8);
        card.title = chars.join("") + "…";
      }
    }
    return card;
  });
  if (bytes(payload) > 2000000) throw new Error("Watchlist data exceeds 2 MB.");
  return payload;
}

// Reapply only local membership changes after another device advances the revision.
export function rebaseLists(base, next, remote) {
  const groups = new Map(remote.lists.map(list => [list.id, list]));
  for (const local of next.lists) {
    const old = base.lists.find(list => list.id === local.id);
    const latest = groups.get(local.id);
    if (!old && !latest) {
      groups.set(local.id, local);
      continue;
    }
    if (!latest || latest.name !== local.name) throw new Error("A list changed elsewhere. Reload to review.");
    const before = new Set((old?.movies || []).map(movie => String(movie.id)));
    const after = new Set(local.movies.map(movie => String(movie.id)));
    const added = local.movies.filter(movie => !before.has(String(movie.id)));
    const addedIds = new Set(added.map(movie => String(movie.id)));
    const kept = latest.movies.filter(({ id }) => !addedIds.has(String(id)) && (!before.has(String(id)) || after.has(String(id))));
    groups.set(local.id, { ...latest, movies: [...added, ...kept] });
  }
  return checkCapacity({ ...remote, lists: [...groups.values()], lastListId: next.lastListId });
}
