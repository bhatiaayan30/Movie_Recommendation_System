import { Link } from "react-router";
import { Compass } from "lucide-react";
import useApi from "../hooks/useApi";
import usePageMeta from "../hooks/usePageMeta";
import MovieGrid, { ErrorState, LoadingGrid } from "../components/MovieGrid";
import { SectionHeader } from "../components/MovieSection";

export default function DiscoverPage() {
  usePageMeta({
    title: "Discover Movies | Movzen",
    description: "Browse movies by genre and mood, and see what is trending across the big screen on Movzen.",
    canonicalPath: "/discover",
    type: "website",
  });
  const feed = useApi("/movies/trending/");
  const genres = useApi("/genres/");
  return <main id="main-content" className="page-main">
    <section className="page-heading"><p className="eyebrow"><Compass size={14} /> A LITTLE CURIOSITY GOES A LONG WAY</p><h1>Discover<br /><em>your next favorite.</em></h1><p>Fresh stories, bold worlds, and the films everyone’s talking about.</p></section>
    <section className="genre-strip"><div className="genre-strip-heading"><div><p className="eyebrow">FOLLOW THE FEELING</p><h2>Browse by mood</h2></div><Link className="text-link" to="/movies">Explore movies</Link></div>
      {genres.loading ? <p className="subtle-copy">Gathering genres…</p> : genres.error ? <ErrorState message={genres.error} onRetry={genres.retry} /> : <div className="genre-chips">{(genres.data?.genres || []).map((genre, index) => <Link to={"/movies?genre=" + genre.id} className={"genre-chip genre-tone-" + (index % 5)} key={genre.id}><span>{String(index + 1).padStart(2, "0")}</span>{genre.name}<b>↗</b></Link>)}</div>}
    </section>
    <section className="content-section">{feed.data?.__demo && <p className="demo-catalog-note" role="status">Showing sample titles while the live catalog is unavailable.</p>}<SectionHeader eyebrow={feed.data?.__demo ? "PREVIEW" : "RIGHT NOW"} title={feed.data?.__demo ? "Sample catalog" : "Trending across the big screen"} to="/movies" />{feed.loading ? <LoadingGrid /> : feed.error ? <ErrorState message={feed.error} onRetry={feed.retry} /> : <MovieGrid movies={feed.data?.results || []} />}</section>
  </main>;
}
