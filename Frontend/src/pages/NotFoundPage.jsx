import { Link, useLocation } from "react-router";
import { ArrowRight, Compass, Film } from "lucide-react";
import usePageMeta from "../hooks/usePageMeta";

export default function NotFoundPage() {
  const { pathname } = useLocation();

  usePageMeta({
    title: "Page not found | Movzen",
    description: "The page you requested could not be found on Movzen.",
    noIndex: true,
  });

  return (
    <main id="main-content" className="page-main not-found-page">
      <section className="profile-panel not-found-panel">
        <p className="eyebrow"><Film size={14} /> 404 · REEL NOT FOUND</p>
        <h1>This page isn&rsquo;t in the catalog.</h1>
        <p>
          We couldn&rsquo;t find a Movzen page at <code>{pathname}</code>. It may have moved, or the link might be incomplete.
        </p>
        <div className="not-found-actions">
          <Link className="button button-primary" to="/"><Compass size={15} /> Back to home</Link>
          <Link className="button button-glass" to="/discover">Explore discovery <ArrowRight size={15} /></Link>
          <Link className="quiet-button" to="/movies">Browse movies</Link>
        </div>
      </section>
    </main>
  );
}
