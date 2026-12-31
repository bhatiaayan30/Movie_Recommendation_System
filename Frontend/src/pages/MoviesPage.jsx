import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { Film, RotateCcw } from "lucide-react";
import useApi from "../hooks/useApi";
import usePageMeta from "../hooks/usePageMeta";
import MovieGrid, { EmptyState, ErrorState, LoadingGrid } from "../components/MovieGrid";
import Pagination from "../components/Pagination";
import RangeFilter from "../components/RangeFilter";
import LANGUAGE_OPTIONS from "../languages";
import { REGION_OPTIONS, useApp } from "../context/AppContext";

const sortOptions = [["popularity.desc", "Popular"], ["rating", "Top rated"], ["primary_release_date.desc", "Newest"], ["primary_release_date.asc", "Oldest"], ["revenue.desc", "Box office"], ["upcoming", "Upcoming"], ["now-playing", "Now playing"]];
const decades = Array.from({ length: 15 }, (_, index) => 2020 - index * 10).map((start) => [String(start), `${start}s`]);
const MAX_RUNTIME = 240;

function parsePositiveInt(raw, fallback = 1) {
  return /^\d+$/.test(raw || "") && Number(raw) >= 1 ? Number(raw) : fallback;
}

function parseRating(raw) {
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 10 ? value : 0;
}

function parseRuntime(raw) {
  const value = Number(raw);
  return Number.isFinite(value) && value >= 60 && value <= MAX_RUNTIME ? value : MAX_RUNTIME;
}

export default function MoviesPage() {
  usePageMeta({
    title: "Browse Movies | Movzen",
    description: "Filter the Movzen movie catalog by genre, release year, decade, language, rating, runtime, streaming provider, and filmmaker.",
    canonicalPath: "/movies",
    type: "website",
  });
  const { preferences } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramsRef = useRef(searchParams);
  paramsRef.current = searchParams;

  const rawSort = searchParams.get("sort");
  const sort = sortOptions.some(([value]) => value === rawSort) ? rawSort : "popularity.desc";
  const genre = searchParams.get("genre") || "";
  const year = (searchParams.get("year") || "").replace(/\D/g, "").slice(0, 4);
  const decade = searchParams.get("decade") || "";
  const language = searchParams.get("language") || "";
  const minimumRating = parseRating(searchParams.get("rating"));
  const maximumRuntime = searchParams.get("max_runtime") ? parseRuntime(searchParams.get("max_runtime")) : MAX_RUNTIME;
  const provider = searchParams.get("provider") || "";
  const filmmakerId = searchParams.get("filmmaker_id") || "";
  const filmmakerName = searchParams.get("filmmaker_name") || "";
  const filmmaker = filmmakerId ? { id: filmmakerId, name: filmmakerName || `Person #${filmmakerId}` } : null;
  const page = parsePositiveInt(searchParams.get("page"), 1);
  const searchText = (searchParams.get("query") || "").trim();
  const activeSearch = searchText.length >= 2 ? searchText : "";
  const region = preferences.region;

  const [ratingDraft, setRatingDraft] = useState(minimumRating);
  const [runtimeDraft, setRuntimeDraft] = useState(maximumRuntime);
  const [filmmakerQuery, setFilmmakerQuery] = useState("");
  const [settledFilmmakerQuery, setSettledFilmmakerQuery] = useState("");
  const [activeFilmmakerIndex, setActiveFilmmakerIndex] = useState(-1);

  useEffect(() => { setRatingDraft(minimumRating); }, [minimumRating]);
  useEffect(() => { setRuntimeDraft(maximumRuntime); }, [maximumRuntime]);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledFilmmakerQuery(filmmakerQuery.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [filmmakerQuery]);

  const updateParams = useCallback((patch, { replace = false, resetPage = true } = {}) => {
    const next = new URLSearchParams(paramsRef.current);
    for (const [key, value] of Object.entries(patch)) {
      if (value === "" || value == null) next.delete(key);
      else next.set(key, String(value));
    }
    if (resetPage && !("page" in patch)) next.delete("page");
    paramsRef.current = next;
    setSearchParams(next, { replace });
  }, [setSearchParams]);

  const genres = useApi("/genres/");
  const providerList = useApi("/watch/providers/?region=" + region);
  const providerOptions = useMemo(() => providerList.data?.results || [], [providerList.data]);
  const peopleSearch = useApi(settledFilmmakerQuery.length >= 2 ? "/people/search/?query=" + encodeURIComponent(settledFilmmakerQuery) : "");
  const filmmakerSearchCurrent = settledFilmmakerQuery === filmmakerQuery.trim();
  const filmmakerOptions = useMemo(() => (peopleSearch.data?.results || []).filter((person) => ["Directing", "Writing", "Production", "Editing", "Camera"].includes(person.known_for_department)).slice(0, 6), [peopleSearch.data]);

  const sortBy = sort === "rating" ? "vote_average.desc" : sort;
  const query = new URLSearchParams({ sort_by: sortBy, page: String(page) });
  if (genre) query.set("with_genres", genre);
  if (year.length === 4) query.set("year", year);
  else if (decade) {
    query.set("primary_release_date.gte", decade + "-01-01");
    query.set("primary_release_date.lte", String(Number(decade) + 9) + "-12-31");
  }
  if (language) query.set("with_original_language", language);
  if (minimumRating > 0) query.set("vote_average.gte", String(minimumRating));
  if (maximumRuntime < MAX_RUNTIME) query.set("with_runtime.lte", String(maximumRuntime));
  query.set("region", region);
  if (filmmaker) query.set("with_people", String(filmmaker.id));
  if (provider) { query.set("with_watch_providers", provider); query.set("watch_region", region); }

  const feed = useApi(activeSearch.length >= 2
    ? "/movies/search/?query=" + encodeURIComponent(activeSearch) + "&page=" + page
    : sort === "upcoming" ? "/movies/upcoming/?page=" + page
      : sort === "now-playing" ? "/movies/now-playing/?page=" + page
        : "/movies/discover/?" + query.toString());

  const totalMovies = Number(feed.data?.total_results ?? feed.data?.results?.length ?? 0);

  const clearFilters = () => {
    setFilmmakerQuery("");
    const next = sort === "popularity.desc" ? {} : { sort };
    paramsRef.current = new URLSearchParams(next);
    setSearchParams(next);
  };

  const setPage = (nextPage) => {
    updateParams({ page: nextPage > 1 ? String(nextPage) : "" }, { resetPage: false });
  };

  const filmmakerListOpen = filmmakerQuery.trim().length >= 2 && filmmakerSearchCurrent && filmmakerOptions.length > 0;
  const selectFilmmaker = (person) => {
    updateParams({ filmmaker_id: String(person.id), filmmaker_name: person.name });
    setFilmmakerQuery("");
    setActiveFilmmakerIndex(-1);
  };
  const handleFilmmakerKeys = (event) => {
    if (event.key === "Escape") {
      setFilmmakerQuery("");
      setActiveFilmmakerIndex(-1);
      return;
    }
    if (!filmmakerListOpen) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActiveFilmmakerIndex((index) => (event.key === "ArrowDown" ? (index + 1) % filmmakerOptions.length : index <= 0 ? filmmakerOptions.length - 1 : index - 1));
    } else if (event.key === "Enter" && activeFilmmakerIndex >= 0 && filmmakerOptions[activeFilmmakerIndex]) {
      event.preventDefault();
      selectFilmmaker(filmmakerOptions[activeFilmmakerIndex]);
    }
  };

  return <main id="main-content" className="page-main">
    <section className="page-heading compact-heading"><p className="eyebrow"><Film size={14} /> THE MOVIE SHELF</p><h1>All the films.<br /><em>All the feelings.</em></h1><p>Explore the movie collection and shape the results around the kind of night you want.</p></section>
    <section className={activeSearch ? "content-section movie-catalog searching" : "content-section movie-catalog"}>
      <div className="catalog-toolbar"><div><p className="eyebrow">{activeSearch ? "SEARCH RESULTS" : "THE FULL PICTURE"}</p><h2>{activeSearch ? "Matches for “" + activeSearch + "”" : "Movies to explore"}</h2></div>{!activeSearch && <label className="sort-control">Sort by <select value={sort} onChange={(event) => { const value = event.target.value; updateParams({ sort: value === "popularity.desc" ? "" : value }); }}>{sortOptions.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>}</div>
      {!activeSearch && !["upcoming", "now-playing"].includes(sort) && <div className="movie-filter-panel" aria-label="Filter movie catalog">
        <label className="sort-control">Genre <select value={genre} onChange={(event) => updateParams({ genre: event.target.value })}><option value="">Every genre</option>{(genres.data?.genres || []).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
        <label className="sort-control">Year <input className="year-filter" value={year} inputMode="numeric" maxLength={4} onChange={(event) => { const digits = event.target.value.replace(/\D/g, "").slice(0, 4); updateParams({ year: digits, decade: digits.length === 4 ? "" : decade }, { replace: true }); }} placeholder="Any" aria-label="Filter release year" /></label>
        <label className="sort-control">Decade <select value={decade} disabled={year.length === 4} onChange={(event) => updateParams({ decade: event.target.value, year: "" })}>{[["", "Any decade"], ...decades].map(([value, label]) => <option value={value} key={value || "all"}>{label}</option>)}</select></label>
        <label className="sort-control">Original language <select value={language} onChange={(event) => updateParams({ language: event.target.value })}>{LANGUAGE_OPTIONS.map(([value, label]) => <option value={value} key={value || "all"}>{label}</option>)}</select></label>
        <RangeFilter id="movie-minimum-rating" label="Community rating" value={ratingDraft} min={0} max={10} step={0.5} formatValue={(value) => Number(value) === 0 ? "Any rating" : `${Number(value).toFixed(Number(value) % 1 ? 1 : 0)}+ / 10`} scaleLabels={["0 · Any", "5", "10"]} onChange={(value) => setRatingDraft(Number(value))} onCommit={(value) => updateParams({ rating: Number(value) > 0 ? String(value) : "" }, { replace: true })} />
        <RangeFilter id="movie-maximum-runtime" label="Maximum runtime" value={runtimeDraft} min={60} max={MAX_RUNTIME} step={15} formatValue={(value) => Number(value) === MAX_RUNTIME ? "Any length" : `Up to ${value} min`} scaleLabels={["60 min", "150", `${MAX_RUNTIME} · Any`]} onChange={(value) => setRuntimeDraft(Number(value))} onCommit={(value) => updateParams({ max_runtime: Number(value) < MAX_RUNTIME ? String(value) : "" }, { replace: true })} />
        <label className="sort-control">Provider in {REGION_OPTIONS.find(([code]) => code === region)?.[1] || region} <select value={provider} disabled={providerList.data?.coverage === "live-only"} onChange={(event) => updateParams({ provider: event.target.value })}><option value="">{providerList.data?.coverage === "live-only" ? "Live catalog required" : "Any provider"}</option>{providerOptions.map((item) => <option value={item.provider_id} key={item.provider_id}>{item.provider_name}</option>)}</select></label>
        <div className="filmmaker-filter">
          <label htmlFor="filmmaker-search">Filmmaker</label>
          {filmmaker && <span className="filmmaker-selected">{filmmaker.name}<button type="button" onClick={() => updateParams({ filmmaker_id: "", filmmaker_name: "" })} aria-label={"Remove filmmaker filter for " + filmmaker.name}>×</button></span>}
          <input id="filmmaker-search" value={filmmakerQuery} onChange={(event) => { setFilmmakerQuery(event.target.value.slice(0, 80)); setActiveFilmmakerIndex(-1); }} onKeyDown={handleFilmmakerKeys} onBlur={() => setActiveFilmmakerIndex(-1)} placeholder="Search directors, writers…" autoComplete="off" role="combobox" aria-autocomplete="list" aria-expanded={filmmakerListOpen} aria-controls={filmmakerListOpen ? "filmmaker-options" : undefined} aria-activedescendant={filmmakerListOpen && activeFilmmakerIndex >= 0 && filmmakerOptions[activeFilmmakerIndex] ? `filmmaker-option-${filmmakerOptions[activeFilmmakerIndex].id}` : undefined} />
          {filmmakerListOpen && <div id="filmmaker-options" className="filmmaker-options" role="listbox" aria-label="Filmmaker results">{filmmakerOptions.map((person, index) => <button id={`filmmaker-option-${person.id}`} key={person.id} type="button" role="option" aria-selected={index === activeFilmmakerIndex} onMouseDown={(event) => event.preventDefault()} onClick={() => selectFilmmaker(person)}><strong>{person.name}</strong><small>{person.known_for_department || "Filmmaker"}</small></button>)}</div>}
          {filmmakerQuery.trim().length >= 2 && (!filmmakerSearchCurrent || peopleSearch.loading) && <small className="filmmaker-hint">Looking up filmmakers…</small>}
        </div>
        <button className="filter-reset" type="button" onClick={clearFilters}><RotateCcw size={14} /> Clear filters</button>
      </div>}
      {!activeSearch && ["upcoming", "now-playing"].includes(sort) && <p className="demo-catalog-note">Genre, language, and rating filters apply to the full catalog. Switch to Popular, Top rated, or Newest to use them.</p>}
      {activeSearch && <button className="filter-reset search-clear-button" type="button" onClick={clearFilters}><RotateCcw size={14} /> Clear search</button>}
      <div className="movie-results-column">{!feed.loading && feed.data?.__demo && <p className="demo-catalog-note" role="status">Showing the small local sample catalog. Streaming availability, box office, and current releases need the live TMDB catalog.</p>}{feed.loading ? <LoadingGrid count={15} /> : feed.error ? <ErrorState message={feed.error} onRetry={feed.retry} /> : feed.data?.results?.length ? <><p className="result-count">{totalMovies.toLocaleString()} {totalMovies === 1 ? "movie" : "movies"} · {feed.data.results.length} on this page</p><p className="catalog-limit-note">{feed.data.partial ? "Some results are unavailable. Try again shortly." : "Browse by decade, year, or genre to explore more titles."}</p><MovieGrid movies={feed.data.results} /><Pagination page={page} totalPages={feed.data.total_pages} onChange={setPage} /></> : <EmptyState title="No movies found" copy={activeSearch ? "Try a different title." : feed.data?.__demo ? "The local sample has no matching metadata. Try another filter or connect the live catalog." : "Try a wider year, a different region, or fewer filters."} />}</div>
    </section>
  </main>;
}
