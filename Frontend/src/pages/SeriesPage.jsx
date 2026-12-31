import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { RotateCcw, Search, Sparkles, Tv } from "lucide-react";
import useApi from "../hooks/useApi";
import usePageMeta from "../hooks/usePageMeta";
import MovieGrid, { EmptyState, ErrorState, LoadingGrid } from "../components/MovieGrid";
import Pagination from "../components/Pagination";
import RangeFilter from "../components/RangeFilter";
import LANGUAGE_OPTIONS from "../languages";

const views = [
  ["popular", "Popular"],
  ["airing_today", "Airing today"],
  ["on_tv", "On TV"],
  ["top_rated", "Top rated"],
];

const fallbackGenres = [
  ["", "Every genre"], ["10759", "Action & Adventure"], ["16", "Animation"],
  ["35", "Comedy"], ["80", "Crime"], ["99", "Documentary"], ["18", "Drama"],
  ["10751", "Family"], ["9648", "Mystery"], ["10765", "Sci-Fi & Fantasy"],
  ["10768", "War & Politics"], ["37", "Western"],
];

const sorts = [["popularity", "Most popular"], ["rating", "Highest rated"], ["newest", "Recently aired"], ["title", "Title A–Z"]];
const vibes = [["35", "Laugh & unwind"], ["9648", "Mystery mode"], ["10765", "Other worlds"]];
const decades = Array.from({ length: 15 }, (_, index) => 2020 - index * 10).map((start) => [String(start), `${start}s`]);
const MAX_EPISODE_RUNTIME = 180;

export default function SeriesPage() {
  const [params, setParams] = useSearchParams();
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const rawPage = params.get("page");
  const page = /^\d+$/.test(rawPage || "") && Number(rawPage) >= 1 ? Number(rawPage) : 1;
  const [settledQuery, setSettledQuery] = useState(params.get("query") || "");
  const tabRefs = useRef([]);
  const view = params.get("view") || "popular";
  const query = params.get("query") || "";
  const genre = params.get("genre") || "";
  const year = params.get("year") || "";
  const decade = params.get("decade") || "";
  const language = params.get("language") || "";
  const status = params.get("status") || "";
  const rating = params.get("rating") || "";
  const votes = params.get("votes") || "";
  const runtime = params.get("runtime") || "";
  const maximumRuntimeParam = params.get("max_runtime") || "";
  const maximumRuntime = /^\d+$/.test(maximumRuntimeParam) && Number(maximumRuntimeParam) >= 15 && Number(maximumRuntimeParam) <= MAX_EPISODE_RUNTIME ? Number(maximumRuntimeParam) : MAX_EPISODE_RUNTIME;
  const sort = params.get("sort") || (view === "top_rated" ? "rating" : "popularity");
  const [ratingDraft, setRatingDraft] = useState(rating || "0");
  const [runtimeDraft, setRuntimeDraft] = useState(String(maximumRuntime));
  const genreFeed = useApi("/series/genres/");
  const genreOptions = genreFeed.data?.genres || fallbackGenres.map(([id, name]) => ({ id, name }));

  usePageMeta({
    title: "TV Series | Movzen",
    description: "Browse popular, airing today, on-TV, and top-rated TV series by genre, mood, decade, language, and episode length on Movzen.",
    canonicalPath: "/series",
    type: "website",
  });
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledQuery(query), 300);
    return () => window.clearTimeout(timer);
  }, [query]);
  useEffect(() => { setRatingDraft(rating || "0"); }, [rating]);
  useEffect(() => { setRuntimeDraft(String(maximumRuntime)); }, [maximumRuntime]);

  const setPage = (nextPage) => {
    const next = new URLSearchParams(paramsRef.current);
    if (nextPage > 1) next.set("page", String(nextPage));
    else next.delete("page");
    paramsRef.current = next;
    setParams(next);
  };

  const updateParam = (key, value, replace = false) => {
    const nextValue = value || "";
    const next = new URLSearchParams(paramsRef.current);
    if ((next.get(key) || "") === nextValue) return;
    if (nextValue) next.set(key, nextValue);
    else next.delete(key);
    next.delete("page");
    // Reset sort when switching collection tabs so stale sort values don't show in a disabled select.
    if (key === "view") next.delete("sort");
    if (key === "year" && nextValue.length === 4) next.delete("decade");
    if (key === "decade" && nextValue) next.delete("year");
    paramsRef.current = next;
    setParams(next, { replace: replace || key === "query" });
  };
  const handleTabKeyDown = (event, index) => {
    let nextIndex = index;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % views.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + views.length) % views.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = views.length - 1;
    else return;
    event.preventDefault();
    const [nextView] = views[nextIndex];
    updateParam("view", nextView);
    tabRefs.current[nextIndex]?.focus();
  };

  const clearFilters = () => {
    const next = new URLSearchParams();
    if (view !== "popular") next.set("view", view);
    if (query) next.set("query", query);
    paramsRef.current = next;
    setParams(next);
  };

  const apiParams = new URLSearchParams({ view, page: String(page), sort });
  const activeQuery = settledQuery.trim().length >= 2 ? settledQuery.trim() : "";
  if (activeQuery) apiParams.set("query", activeQuery);
  else {
    if (genre) apiParams.set("genre", genre);
    if (/^(18|19|20|21)\d{2}$/.test(year)) apiParams.set("year", year);
    else if (/^(18|19|20|21)\d0$/.test(decade)) {
      apiParams.set("first_air_date.gte", decade + "-01-01");
      apiParams.set("first_air_date.lte", String(Number(decade) + 9) + "-12-31");
    }
    if (language) apiParams.set("language", language);
    if (rating) apiParams.set("vote_average.gte", rating);
    if (votes) apiParams.set("vote_count.gte", votes);
    if (status) apiParams.set("status", status);
    if (runtime === "short") apiParams.set("with_runtime.lte", "29");
    if (runtime === "medium") { apiParams.set("with_runtime.gte", "30"); apiParams.set("with_runtime.lte", "59"); }
    if (runtime === "long") apiParams.set("with_runtime.gte", "60");
    if (maximumRuntimeParam && maximumRuntime < MAX_EPISODE_RUNTIME) apiParams.set("with_runtime.lte", String(maximumRuntime));
  }
  const feed = useApi("/series/?" + apiParams.toString());
  const results = feed.data?.results || [];
  const totalTitles = Number(feed.data?.total_results ?? results.length);
  const needsMoreText = query.trim().length === 1;
  const activeFilterCount = [genre, year.length === 4 ? year : decade, language, status, rating, votes, runtime, maximumRuntimeParam].filter(Boolean).length;

  return <main id="main-content" className="page-main series-page">
    <section className="page-heading compact-heading series-heading">
      <p className="eyebrow"><Tv size={14} /> THE SERIES GUIDE</p>
      <h1>Worlds worth<br /><em>coming back to.</em></h1>
      <p>Search series and explore shows from around the world.</p>
    </section>

    <section className="content-section series-catalog" aria-label="Browse TV series">
      <div className="series-view-tabs" role="tablist" aria-label="Series collections">
        {views.map(([value, label], index) => <button ref={(el) => { tabRefs.current[index] = el; }} key={value} id={`series-tab-${value}`} type="button" role="tab" aria-selected={view === value} aria-controls="series-results-panel" tabIndex={view === value ? 0 : -1} className={view === value ? "series-view-tab active" : "series-view-tab"} onClick={() => updateParam("view", value)} onKeyDown={(event) => handleTabKeyDown(event, index)}>
          {label}{view === value && feed.data?.total_results > 0 && <span>{Number(feed.data.total_results).toLocaleString()}</span>}
        </button>)}
      </div>

      <div className="series-discovery-bar">
        <label className="series-search-field"><Search size={17} /><span className="sr-only">Search series by title</span><input type="search" aria-describedby={needsMoreText ? "series-search-hint" : undefined} value={query} onChange={(event) => updateParam("query", event.target.value.slice(0, 100))} placeholder="Search series by title" /></label>
        <label className="sort-control">Sort by <select value={sort} disabled={Boolean(activeQuery) || (["airing_today", "on_tv", "top_rated"].includes(view) && activeFilterCount === 0)} onChange={(event) => updateParam("sort", event.target.value)}>{sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      </div>
      {needsMoreText && <p className="series-search-hint" id="series-search-hint" role="status">Enter at least two characters to search.</p>}
      {activeQuery && activeFilterCount > 0 && <p className="demo-catalog-note" role="status">Title search runs across all TV series; catalog filters are paused until you clear the search.</p>}

      <div className={activeQuery ? "series-browse-layout searching" : "series-browse-layout"}>
      <aside className="series-filter-sidebar">
      {!activeQuery && <>
        <div className="series-vibe-rail" aria-label="Quick picks by mood">
          <span><Sparkles size={14} /> Pick a vibe</span>
          {vibes.map(([value, label]) => <button className={genre === value ? "series-vibe active" : "series-vibe"} key={value} type="button" onClick={() => updateParam("genre", genre === value ? "" : value)}>{label}</button>)}
        </div>

        <div className="movie-filter-panel series-filter-panel" aria-label="Filter series catalog">
          <label className="sort-control">Genre <select value={genre} onChange={(event) => updateParam("genre", event.target.value)}><option value="">Every genre</option>{genreOptions.filter((item) => item.id).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="sort-control">First aired <input className="year-filter" value={year} inputMode="numeric" maxLength={4} onChange={(event) => updateParam("year", event.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="Any year" aria-label="Filter first air year" /></label>
          <label className="sort-control">Decade <select value={decade} disabled={year.length === 4} onChange={(event) => updateParam("decade", event.target.value)}>{[["", "Any decade"], ...decades].map(([value, label]) => <option value={value} key={value || "all"}>{label}</option>)}</select></label>
          <label className="sort-control">Language <select value={language} onChange={(event) => updateParam("language", event.target.value)}>{LANGUAGE_OPTIONS.map(([value, label]) => <option key={value || "all"} value={value}>{label}</option>)}</select></label>
          <RangeFilter id="series-minimum-rating" label="Minimum score" value={ratingDraft} min={0} max={10} step={0.5} formatValue={(value) => Number(value) === 0 ? "Any score" : `${Number(value).toFixed(Number(value) % 1 ? 1 : 0)}+ / 10`} scaleLabels={["0 · Any", "5", "10"]} onChange={setRatingDraft} onCommit={(value) => updateParam("rating", value === "0" ? "" : value, true)} />
          <label className="sort-control">Series status <select value={status} onChange={(event) => updateParam("status", event.target.value)}><option value="">Any status</option><option value="Returning Series">Returning</option><option value="In Production">In production</option><option value="Ended">Ended</option></select></label>
          <RangeFilter id="series-maximum-runtime" label="Maximum episode length" value={runtimeDraft} min={15} max={MAX_EPISODE_RUNTIME} step={15} formatValue={(value) => Number(value) === MAX_EPISODE_RUNTIME ? "Any length" : `Up to ${value} min`} scaleLabels={["15 min", "90", `${MAX_EPISODE_RUNTIME} · Any`]} onChange={setRuntimeDraft} onCommit={(value) => updateParam("max_runtime", value === String(MAX_EPISODE_RUNTIME) ? "" : value, true)} />
          <label className="sort-control">Minimum votes <select value={votes} onChange={(event) => updateParam("votes", event.target.value)}><option value="">Any number</option><option value="1000">1,000+</option><option value="5000">5,000+</option><option value="10000">10,000+</option></select></label>
          <button className="filter-reset" type="button" onClick={clearFilters}><RotateCcw size={14} /> Clear{activeFilterCount ? ` (${activeFilterCount})` : ""}</button>
        </div>
      </>}
      </aside>

      <div id="series-results-panel" role="tabpanel" aria-labelledby={`series-tab-${view}`} className="series-results-content"><div className="series-results-heading"><div><p className="eyebrow">{view === "airing_today" ? "FRESH EPISODES" : view === "on_tv" ? "STORIES STILL UNFOLDING" : view === "top_rated" ? "COMMUNITY FAVORITES" : "THE SERIES SHELF"}</p><h2>{activeQuery ? `Results for “${activeQuery}”` : views.find(([value]) => value === view)?.[1] || "Popular series"}</h2></div><p>{totalTitles.toLocaleString()} {totalTitles === 1 ? "title" : "titles"}</p></div>

      <p className="series-data-note">{feed.data?.__demo ? "Showing a small sample catalog. Current airing and on-TV collections need live TMDB data." : "Use decade and year filters to explore more series across different time periods."}</p>
      {feed.loading ? <LoadingGrid count={15} /> : feed.error ? <ErrorState message={feed.error} onRetry={feed.retry} /> : results.length ? <><MovieGrid movies={results} mediaType="series" /><Pagination page={page} totalPages={feed.data?.total_pages} onChange={setPage} /></> : <EmptyState title="No series match this mix" copy="Try a different title or clear a filter to widen your search." />}
      </div></div>
    </section>
  </main>;
}
