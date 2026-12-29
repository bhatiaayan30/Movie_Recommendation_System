import { Link } from "react-router";
import { ArrowRight, Compass, Database, ShieldCheck, Sparkles } from "lucide-react";
import usePageMeta from "../hooks/usePageMeta";

export default function AboutPage() {
  usePageMeta({
    title: "About Movzen | Movzen",
    description: "Learn how Movzen helps you discover films and TV series, how recommendations work, and how catalog data is credited.",
    canonicalPath: "/about",
    type: "website",
  });

  return (
    <main id="main-content" className="page-main info-page">
      <section className="page-heading compact-heading">
        <p className="eyebrow"><Compass size={14} /> ABOUT MOVZEN</p>
        <h1>A calmer way to<br /><em>find what to watch.</em></h1>
        <p>
          Movzen is built for people who spend too long scrolling menus and not enough time watching something great.
        </p>
      </section>

      <div className="info-grid">
        <article className="profile-panel info-card">
          <span className="info-card-icon"><Sparkles size={18} /></span>
          <h2>How recommendations work</h2>
          <p>
            When you sign in and rate movies, Movzen ranks personalized picks using a hybrid recommendation model combining collaborative signals and content similarity. Titles you have already watched are kept out of your personalized feed, and every recommendation includes a short note explaining why it appeared.
          </p>
        </article>

        <article className="profile-panel info-card">
          <span className="info-card-icon"><Database size={18} /></span>
          <h2>Catalog &amp; TMDB attribution</h2>
          <p>
            Movzen does not host or stream copyrighted video. Film and TV metadata—including synopses, posters, cast, crew, ratings, and regional streaming availability—comes from The Movie Database (TMDB).
          </p>
          <p className="info-callout">
            This product uses the TMDB API but is not endorsed or certified by TMDB.
          </p>
        </article>

        <article className="profile-panel info-card">
          <span className="info-card-icon"><ShieldCheck size={18} /></span>
          <h2>Transparent by design</h2>
          <p>
            You can browse, search, build guest watchlists, and track watched films right in your browser without creating an account. Creating an account syncs your watchlists, watched history, and ratings with your Movzen profile. Paid plans shown on the billing page are previews only—no payment cards are collected yet.
          </p>
        </article>
      </div>

      <section className="profile-panel info-cta">
        <div>
          <p className="eyebrow">EXPLORE POLICIES</p>
          <h2>Want the details?</h2>
          <p>Read how your data is handled and the straightforward terms for using Movzen.</p>
        </div>
        <div className="info-cta-actions">
          <Link className="button button-primary" to="/discover">Start exploring <ArrowRight size={15} /></Link>
          <Link className="quiet-button" to="/privacy">Privacy Policy</Link>
          <Link className="quiet-button" to="/terms">Terms of Use</Link>
        </div>
      </section>
    </main>
  );
}
