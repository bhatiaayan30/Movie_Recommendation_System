import { Clapperboard } from "lucide-react";
import MovieCard from "./MovieCard";

export function LoadingGrid({ count = 10 }) {
  return <div className="movie-grid" aria-label="Loading movies">{Array.from({ length: count }, (_, index) => <div className="movie-skeleton" key={index}><div /><span /><i /></div>)}</div>;
}

export function ErrorState({ message, onRetry, headingLevel = "h3" }) {
  const Heading = headingLevel;
  return (
    <div className="state-card error-state" role="alert">
      <span className="state-icon"><Clapperboard size={21} /></span>
      <Heading>The reel stopped</Heading>
      <p>{message}</p>
      {onRetry && <button className="quiet-button" type="button" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function EmptyState({ title = "Nothing on this reel yet", copy, headingLevel = "h3" }) {
  const Heading = headingLevel;
  return <div className="state-card"><span className="state-icon"><Clapperboard size={21} /></span><Heading>{title}</Heading><p>{copy}</p></div>;
}

export default function MovieGrid({ movies = [], compact = false, onRemove, mediaType = "movie", showReason = false }) {
  return <div className={compact ? "movie-grid compact-grid" : "movie-grid"}>{movies.map((movie) => <MovieCard key={movie.id} movie={movie} compact={compact} onRemove={onRemove} mediaType={mediaType} showReason={showReason} />)}</div>;
}
