import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { Star } from "lucide-react";
import { useApp } from "../context/AppContext";

export default function MovieRating({ movie }) {
  const { signedIn, authReady, activityReady, activityStatus, ratings, saveRating } = useApp();
  const location = useLocation();
  const existing = ratings[String(movie.id)]?.rating;
  const [value, setValue] = useState(existing ?? 5);
  useEffect(() => setValue(existing ?? 5), [existing, movie.id]);
  if (!authReady || (signedIn && !activityReady)) return <p className="rating-loading">Loading your rating…</p>;
  if (!signedIn) return <div className="movie-rating"><span><Star size={15} /> Your rating</span><Link className="button button-glass" to={"/signin?next=" + encodeURIComponent(location.pathname + location.search)}>Sign in to rate</Link></div>;
  return <form className="movie-rating" onSubmit={(event) => { event.preventDefault(); saveRating(movie, Number(value)); }}>
    <div className="movie-rating-heading"><label htmlFor="movie-rating"><Star size={15} /> Your rating</label><output htmlFor="movie-rating">{Number(value).toFixed(1)} / 10</output></div>
    <input id="movie-rating" type="range" min="1" max="10" step="0.1" value={value} aria-valuetext={`${Number(value).toFixed(1)} out of 10`} onChange={(event) => setValue(Number(event.target.value))} />
    <div className="rating-scale" aria-hidden="true"><span>1</span><span>5</span><span>10</span></div>
    <div className="rating-actions"><button className="button button-primary" type="submit">{existing != null ? "Update rating" : "Save rating"}</button>{existing != null && <button className="quiet-button" type="button" onClick={() => saveRating(movie, null)}>Remove rating</button>}</div>
    {activityStatus ? <small role="status">{activityStatus === "saving" ? "Saving rating…" : "Rating not confirmed"}</small> : existing != null && <small role="status">Saved rating {Number(existing).toFixed(1)} / 10</small>}
  </form>;
}
