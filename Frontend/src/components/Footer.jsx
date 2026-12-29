import { Link } from "react-router";
import { ArrowUpRight } from "lucide-react";
import MovzenLogo from "./MovzenLogo";

const EXPLORE_LINKS = [
  { to: "/", label: "Home" },
  { to: "/discover", label: "Discover" },
  { to: "/movies", label: "Movies" },
  { to: "/series", label: "TV Series" },
  { to: "/recommendations", label: "For you" },
];

const LIBRARY_LINKS = [
  { to: "/watchlist", label: "Watchlist" },
  { to: "/history", label: "Watch history" },
  { to: "/profile", label: "Profile" },
  { to: "/settings", label: "Settings" },
  { to: "/personalization", label: "Personalization" },
];

const TRUST_LINKS = [
  { to: "/about", label: "About Movzen" },
  { to: "/payments", label: "Plans & billing" },
  { to: "/privacy", label: "Privacy Policy" },
  { to: "/terms", label: "Terms of Use" },
];

export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="site-footer-shell">
      <div className="site-footer">
        <div className="footer-grid">
          <div className="footer-brand-col">
            <Link className="brand" to="/" aria-label="Movzen home">
              <MovzenLogo compact />
              <span>movzen<span className="brand-period">.</span></span>
            </Link>
            <p className="footer-tagline">
              Your calm, ad-free space to discover films and series, organize watchlists, and find stories shaped by your taste.
            </p>
            <a
              className="tmdb-attribution-card"
              href="https://www.themoviedb.org"
              target="_blank"
              rel="noreferrer"
              aria-label="Movie and TV metadata provided by TMDB (opens in a new tab)"
            >
              <span className="tmdb-wordmark" aria-hidden="true">TMDB</span>
              <span className="tmdb-meta">
                <strong>
                  Data &amp; images by TMDB <ArrowUpRight size={13} aria-hidden="true" />
                </strong>
                <span>The Movie Database API</span>
              </span>
            </a>
          </div>

          <nav className="footer-nav-col" aria-label="Explore Movzen">
            <h2>Explore</h2>
            <ul>
              {EXPLORE_LINKS.map((item) => (
                <li key={item.to}>
                  <Link to={item.to}>{item.label}</Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav className="footer-nav-col" aria-label="Your library">
            <h2>Library</h2>
            <ul>
              {LIBRARY_LINKS.map((item) => (
                <li key={item.to}>
                  <Link to={item.to}>{item.label}</Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav className="footer-nav-col" aria-label="About and legal">
            <h2>Movzen</h2>
            <ul>
              {TRUST_LINKS.map((item) => (
                <li key={item.to}>
                  <Link to={item.to}>{item.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className="footer-bottom">
          <p className="footer-copy">© {year} Movzen. All rights reserved.</p>
          <p className="footer-disclaimer">
            This product uses the TMDB API but is not endorsed or certified by TMDB.
          </p>
          <div className="footer-legal-links">
            <Link to="/about">About</Link>
            <span aria-hidden="true">·</span>
            <Link to="/privacy">Privacy</Link>
            <span aria-hidden="true">·</span>
            <Link to="/terms">Terms</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
