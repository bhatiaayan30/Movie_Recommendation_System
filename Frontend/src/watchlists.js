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
