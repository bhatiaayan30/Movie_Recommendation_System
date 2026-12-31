import { useState } from "react";
import { Link } from "react-router";
import { ArrowRight, BrainCircuit, BookmarkPlus, Sparkles } from "lucide-react";
import { useApp } from "../context/AppContext";
import { REGION_OPTIONS } from "../context/AppContext";
import useApi from "../hooks/useApi";
import usePageMeta from "../hooks/usePageMeta";
import MovieGrid, { EmptyState, ErrorState, LoadingGrid } from "../components/MovieGrid";

const MAX_GENRES = 8;

export default function RecommendationsPage() {
  const [selectedGenres, setSelectedGenres] = useState([]);
  const { ratings, watchlist, watched, preferences } = useApp();
  const atLimit = selectedGenres.length >= MAX_GENRES;
  const genreQuery = selectedGenres.length ? "&genres=" + encodeURIComponent(selectedGenres.join(",")) : "";
  const recommendations = useApi("/recommendations/?limit=20" + genreQuery);
  const genreOptions = ["Action", "Adventure", "Animation", "Children", "Comedy", "Crime", "Documentary", "Drama", "Fantasy", "Horror", "Mystery", "Romance", "Sci-Fi", "Thriller", "War", "Western"];
  const regionLabel = REGION_OPTIONS.find(([code]) => code === preferences.region)?.[1] || preferences.region;
  usePageMeta({
    title: "For you | Movzen",
    description: "Personalized movie recommendations shaped by your ratings on Movzen.",
    noIndex: true,
  });

  return <main id="main-content" className="page-main recommendations-page">
    <section className="page-heading compact-heading">
      <p className="eyebrow"><Sparkles size={14} /> YOUR MOVZEN</p>
      <h1>A better kind<br /><em>of movie night.</em></h1>
      <p>Movie picks ranked from your ratings, with watched films kept out of the results.</p>
    </section>
    <section className="content-section personalized-results" aria-labelledby="personalized-title">
      <div className="section-heading"><div><p className="eyebrow"><BrainCircuit size={14} /> PERSONALIZED FOR YOU</p><h2 id="personalized-title">Your next favorites</h2><p>Each pick includes a short note about the signal behind its rank.</p></div></div>
      <div className="recommendation-genres" role="group" aria-label="Boost genres in recommendations">
        <span aria-live="polite" aria-atomic="true">
          {selectedGenres.length} of {MAX_GENRES} selected · {atLimit ? "Remove a genre to choose another." : "Choose genres to boost."}
        </span>
        {genreOptions.map((genre) => {
          const selected = selectedGenres.includes(genre);
          return <button key={genre} className={selected ? "genre-chip active" : "genre-chip"} type="button"
            aria-pressed={selected} disabled={atLimit && !selected}
            onClick={() => setSelectedGenres((current) => current.includes(genre)
              ? current.filter((item) => item !== genre)
              : [...current, genre].slice(0, MAX_GENRES))}>{genre}</button>;
        })}
      </div>
      {recommendations.loading ? <LoadingGrid count={8} /> : recommendations.error ? <ErrorState message={recommendations.error} onRetry={recommendations.retry} /> : recommendations.data?.results?.length ? <MovieGrid movies={recommendations.data.results} showReason /> : <EmptyState title={selectedGenres.length ? "No picks for these genres" : "Add a few movie ratings"} copy={selectedGenres.length ? "Clear a genre choice or try a wider mix." : "Rate films you have seen to give the model a personal signal. Your watchlist and watched titles stay excluded."} />}
      {!recommendations.loading && <div className="model-empty-actions"><Link className="button button-primary" to="/discover">Explore the catalog <ArrowRight size={15} /></Link><Link className="button button-glass" to="/watchlist"><BookmarkPlus size={15} />Open your watchlist</Link></div>}
    </section>
    <section className="model-library-summary" aria-label="Your movie activity">
      <p className="eyebrow">YOUR MOVIE ACTIVITY</p>
      <div><span><strong>{watchlist.length}</strong> saved to watchlist</span><span><strong>{watched.length}</strong> marked watched</span><span><strong>{Object.keys(ratings).length}</strong> ratings</span></div>
      <p>Your selected region is {regionLabel}. It affects streaming availability filters; the current model ranks from your ratings and the MovieLens catalog.</p>
    </section>
  </main>;
}
