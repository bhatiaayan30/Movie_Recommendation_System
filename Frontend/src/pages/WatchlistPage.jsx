import { Link } from "react-router";
import { useMemo, useState } from "react";
import { BookmarkCheck, Compass, Plus } from "lucide-react";
import { useApp } from "../context/AppContext";
import MovieGrid, { EmptyState } from "../components/MovieGrid";
import usePageMeta from "../hooks/usePageMeta";

export default function WatchlistPage() {
  usePageMeta({
    title: "Watchlist | Movzen",
    description: "Manage your saved movies and custom watchlists on Movzen.",
    noIndex: true,
  });
  const { watchlists, watched, setWatchlistMovie, chooseWatchlist, createWatchlist, authReady, signedIn, activityReady } = useApp();
  const current = watchlists.lists.find((list) => list.id === watchlists.lastListId) || watchlists.lists[0];
  const watchlist = current.movies;
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const create = (event) => {
    event.preventDefault();
    if (!createWatchlist(name)) { setError("Enter a unique name of up to 60 characters. Keep up to 50 lists and 5,000 distinct films."); return; }
    setCreating(false); setName(""); setError("");
  };
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("saved");
  const visible = useMemo(() => {
    const watchedIds = new Set(watched.map((movie) => String(movie.id)));
    const result = watchlist.filter((movie) => filter === "all" || (filter === "watched" ? watchedIds.has(String(movie.id)) : !watchedIds.has(String(movie.id))));
    if (sort === "title") result.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
    if (sort === "rating") result.sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0));
    if (sort === "release") result.sort((a, b) => (b.release_date || "").localeCompare(a.release_date || ""));
    return result;
  }, [watchlist, watched, filter, sort]);
  return <main id="main-content" className="page-main">
    <section className="page-heading compact-heading"><p className="eyebrow"><BookmarkCheck size={14} /> YOUR PERSONAL REEL</p><h1>For a night<br /><em>just like this.</em></h1><p>Every story you save, together in one place.</p></section>
    <section className="content-section"><div className="section-heading"><div><p className="eyebrow">SAVED FOR LATER</p><h2>{current.name} <span className="count-badge">{watchlist.length}</span></h2></div></div>
      <div className="watchlist-switcher" aria-label="Your watchlists">{watchlists.lists.map((list) => <button className={list.id === current.id ? "filter-pill active" : "filter-pill"} type="button" key={list.id} aria-pressed={list.id === current.id} onClick={() => chooseWatchlist(list.id)}>{list.name} · {list.movies.length}</button>)}<button className="filter-pill" type="button" disabled={!authReady || (signedIn && !activityReady)} onClick={() => setCreating(!creating)}><Plus size={14} /> New watchlist</button></div>
      {creating && <form className="watchlist-create-page" onSubmit={create}><label htmlFor="watchlist-name">Watchlist name</label><input id="watchlist-name" value={name} onChange={(event) => { setName(event.target.value); setError(""); }} maxLength={60} required autoFocus /><button className="button button-primary" type="submit">Create</button>{error && <small role="alert">{error}</small>}</form>}
      {watchlist.length ? <><div className="watchlist-toolbar"><div className="watchlist-filters" role="group" aria-label="Filter watchlist">{[["all", "All saved"], ["unwatched", "Not watched"], ["watched", "Watched"]].map(([value, label]) => <button key={value} className={filter === value ? "filter-pill active" : "filter-pill"} type="button" onClick={() => setFilter(value)}>{label}</button>)}</div><label className="sort-control">Sort <select value={sort} onChange={(event) => setSort(event.target.value)}><option value="saved">Recently saved</option><option value="title">Title</option><option value="rating">Rating</option><option value="release">Release date</option></select></label></div>{visible.length ? <MovieGrid movies={visible} onRemove={(movie) => setWatchlistMovie(movie, current.id, false)} /> : <EmptyState title="No films in this filter" copy="Try another watchlist filter to see your saved films." />}</> : <div className="empty-watchlist"><EmptyState title="Your watchlist is waiting" copy="Save up to 5,000 distinct movies across 50 lists, including your default list." /><Link className="button button-primary" to="/discover"><Compass size={15} /> Discover films</Link></div>}
    </section>
  </main>;
}
