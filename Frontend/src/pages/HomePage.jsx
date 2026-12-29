import { useMemo } from "react";
import { Link } from "react-router";
import { ArrowDown, ArrowRight, Play, Star } from "lucide-react";
import { imageUrl } from "../api/tmdb";
import useApi from "../hooks/useApi";
import usePageMeta from "../hooks/usePageMeta";
import { buildWebsiteJsonLd } from "../utils/seo";
import MovieSection from "../components/MovieSection";
import { ErrorState } from "../components/MovieGrid";

const SITE_URL = import.meta.env.VITE_SITE_URL || "";

export default function HomePage() {
  const trending = useApi("/movies/trending/");
  const popular = useApi("/movies/popular/");
  const topRated = useApi("/movies/top-rated/");
  const upcoming = useApi("/movies/upcoming/");
  const nowPlaying = useApi("/movies/now-playing/");
  const feature = trending.data?.results?.[0];
  const backdrop = imageUrl(feature?.backdrop_path, "w1280");

  const websiteJsonLd = useMemo(() => buildWebsiteJsonLd(SITE_URL), []);
  usePageMeta({
    title: "Movzen | Find your next favorite",
    description: "Discover trending movies, top-rated classics, now-playing releases, and upcoming films tailored to your mood on Movzen.",
    canonicalPath: "/",
    type: "website",
    jsonLd: websiteJsonLd,
  });

  return (
    <>
      <main id="main-content" className="home-main">
        {trending.error && !feature ? <div className="hero-error"><ErrorState message={trending.error} onRetry={trending.retry} /></div> : (
          <section className="hero">
            {backdrop && <img className="hero-backdrop" src={backdrop} alt="" fetchPriority="high" decoding="async" />}
            <div className="hero-shade" />
            <div className="hero-copy">
              <p className="hero-kicker"><span className="live-dot" /> YOUR NEXT FAVORITE FILM</p>
              {feature ? <>
                <p className="hero-overline">THIS WEEK ON THE BIG SCREEN</p>
                <h1>{feature.title}</h1>
                <div className="hero-meta"><span><Star size={15} fill="currentColor" /> {Number(feature.vote_average || 0).toFixed(1)}</span><span>{feature.release_date?.slice(0, 4) || "New release"}</span><span>Trending now</span></div>
                <p className="hero-description">{feature.overview || "Explore this film and find your next favorite."}</p>
                <div className="hero-actions"><Link className="button button-primary" to={"/movies/" + feature.id}><Play size={15} fill="currentColor" /> Discover film</Link><Link className="button button-glass" to="/watchlist"><span>+</span> My watchlist</Link></div>
              </> : <><p className="hero-overline">A BETTER WAY TO FIND YOUR NEXT FAVORITE</p><h1>Find a film.<br />Find a feeling.</h1><p className="hero-description">Browse by genre, rating, or mood to find your next favorite.</p><Link className="button button-primary" to="/discover">Start exploring <ArrowRight size={16} /></Link></>}
            </div>
            {feature && <div className="hero-credit"><span>FEATURED ON MOVZEN</span><strong>{feature.original_title || feature.title}</strong></div>}
            <a className="hero-scroll" href="#trending"><ArrowDown size={14} /> Scroll to explore</a>
            <div className="hero-index"><span>01</span><i /><span>04</span></div>
          </section>
        )}
        <div id="trending"><MovieSection eyebrow="THE MOMENT" title="Trending this week" to="/discover" feed={trending} /></div>
        <MovieSection eyebrow="CROWD FAVORITES" title="Popular picks" to="/movies" feed={popular} />
        <MovieSection eyebrow="ON THE BIG SCREEN" title="Now playing" to="/movies?sort=now-playing" feed={nowPlaying} compact />
        <MovieSection eyebrow="THE ALL-TIME LIST" title="Highest rated" to="/movies?sort=rating" feed={topRated} compact />
        <MovieSection eyebrow="COMING SOON" title="On the horizon" to="/movies?sort=upcoming" feed={upcoming} />
      </main>
    </>
  );
}
