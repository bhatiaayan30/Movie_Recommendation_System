import { useState } from "react";
import { Link } from "react-router";
import { Star } from "lucide-react";
import { imageUrl } from "../api/tmdb";
import MovzenLogo from "./MovzenLogo";
import WatchlistAction from "./WatchlistAction";

export default function MovieCard({ movie, onRemove, compact = false, mediaType = "movie", showReason = false }) {
  const [imageFailed, setImageFailed] = useState(false);
  const title = movie.title || movie.name || "Untitled film";
  const year = movie.release_date?.slice(0, 4) || movie.first_air_date?.slice(0, 4);
  const rating = Number(movie.vote_average || 0);
  const poster = imageUrl(movie.poster_path, "w342");
  const isSeries = mediaType === "series";
  const cardDetail = isSeries ? movie.network || movie.genre_names?.[0] : movie.genre_names?.[0];
  const detailUrl = isSeries ? "/series/" + movie.id : "/movies/" + movie.id;
  const linkProps = { to: detailUrl };

  return (
    <article className={compact ? "movie-card compact" : "movie-card"}>
      <div className="poster-frame">
        <MediaLink {...linkProps} className="poster-link" aria-label={"View " + title}>
          {poster && !imageFailed ? <img src={poster} alt={"Poster for " + title} loading="lazy" decoding="async" onError={() => setImageFailed(true)} /> : <span className="poster-fallback"><MovzenLogo compact /></span>}
          <span className="poster-scrim" />
        </MediaLink>
        {rating > 0 && <span className="poster-rating"><Star size={12} fill="currentColor" />{rating.toFixed(1)}</span>}
        {isSeries && movie.status && <span className="poster-status">{movie.status === "Returning Series" ? "On air" : movie.status}</span>}
        <MediaLink {...linkProps} className="poster-open">{isSeries ? "View series" : "View film"} <span>↗</span></MediaLink>
      </div>
      {!isSeries && <WatchlistAction movie={movie} compact onRemove={onRemove} />}
      <div className="movie-card-copy">
        <MediaLink {...linkProps} className="movie-card-title">{title}</MediaLink>
        <div className="movie-card-meta"><span>{year || "Release date TBA"}</span>{cardDetail && <><i /> <span>{cardDetail}</span></>}</div>
        {showReason && movie.reason && <p className="recommendation-reason">{movie.reason}</p>}
      </div>
    </article>
  );
}

function MediaLink({ to, ...props }) {
  return <Link to={to} {...props} />;
}
