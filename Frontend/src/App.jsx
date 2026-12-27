import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useSearchParams } from "react-router";
import { ArrowRight, ArrowUp, Clock3, UserPlus, UserRound, X } from "lucide-react";
import { AppProvider, useApp } from "./context/AppContext";
import Navbar from "./components/Navbar";
import HomePage from "./pages/HomePage";
import MovzenLogo from "./components/MovzenLogo";
import "./styles.css";
import "./feature-styles.css";

const DiscoverPage = lazy(() => import("./pages/DiscoverPage"));
const MoviesPage = lazy(() => import("./pages/MoviesPage"));
const RecommendationsPage = lazy(() => import("./pages/RecommendationsPage"));
const WatchlistPage = lazy(() => import("./pages/WatchlistPage"));
const HistoryPage = lazy(() => import("./pages/HistoryPage"));
const PaymentsPage = lazy(() => import("./pages/PaymentsPage"));
const AdminPage = lazy(() => import("./pages/AdminPage"));
const MovieDetailsPage = lazy(() => import("./pages/MovieDetailsPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const SeriesPage = lazy(() => import("./pages/SeriesPage"));
const SeriesDetailsPage = lazy(() => import("./pages/SeriesDetailsPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
const PersonalizationPage = lazy(() => import("./pages/PersonalizationPage"));
const AuthPage = lazy(() => import("./pages/AuthPage"));
const NotFoundPage = lazy(() => import("./pages/NotFoundPage"));

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    const behavior = document.documentElement.dataset.reduceMotion === "true" ? "auto" : "smooth";
    if (hash) {
      requestAnimationFrame(() => {
        try {
          const id = decodeURIComponent(hash.slice(1));
          document.getElementById(id)?.scrollIntoView({ behavior });
        } catch {
          window.scrollTo({ top: 0, behavior });
        }
      });
    } else {
      window.scrollTo({ top: 0, behavior });
    }
  }, [pathname, hash]);
  return null;
}

function FloatingScrollToTop() {
  const [visible, setVisible] = useState(() => window.scrollY > 120);

  useEffect(() => {
    const updateVisibility = () => setVisible(window.scrollY > 120);
    updateVisibility();
    window.addEventListener("scroll", updateVisibility, { passive: true });
    return () => window.removeEventListener("scroll", updateVisibility);
  }, []);

  if (!visible) return null;
  const scrollToTop = () => {
    const behavior = document.documentElement.dataset.reduceMotion === "true" ? "auto" : "smooth";
    const scrollRoot = document.scrollingElement || document.documentElement;
    if (typeof scrollRoot.scrollTo === "function") scrollRoot.scrollTo({ top: 0, behavior });
    else window.scrollTo({ top: 0, behavior });
  };

  return <button className="floating-top" type="button" onClick={scrollToTop} aria-label="Scroll to top"><ArrowUp size={18} strokeWidth={1.8} /></button>;
}

function Footer() {
  return <footer className="site-footer"><Link className="brand" to="/"><MovzenLogo compact /><span>movzen<span className="brand-period">.</span></span></Link><p>Stories worth staying in for.</p><a className="tmdb-attribution" href="https://www.themoviedb.org" target="_blank" rel="noreferrer"><img width="32" height="23" src="https://www.themoviedb.org/assets/2/v4/logos/v2/blue_square_2-d537fb228cf3ded904ef09b136fe3fec72548ebc1fea3fbbd1ad9e36364db38b.svg" alt="TMDB" loading="lazy" decoding="async" /><span>Movie data &amp; images by TMDB</span></a><small>This product uses the TMDB API but is not endorsed or certified by TMDB.</small></footer>;
}

function LegacyGenresRedirect() {
  const [params] = useSearchParams();
  const genre = params.get("genre");
  return <Navigate to={genre ? "/movies?genre=" + encodeURIComponent(genre) : "/movies"} replace />;
}

function RouteFallback() {
  return <main id="main-content" className="auth-check"><span className="auth-check-spinner" /><p>Loading page…</p></main>;
}

function RecommendationGate() {
  const { signedIn, authReady, activityReady, activityError } = useApp();
  const location = useLocation();
  if (!authReady) return <main id="main-content" className="auth-check"><span className="auth-check-spinner" /><p>Checking your Movzen account…</p></main>;
  if (!signedIn) return <Navigate to={"/signin?next=" + encodeURIComponent(location.pathname + location.search)} replace />;
  if (!activityReady && !activityError) return <main id="main-content" className="auth-check"><span className="auth-check-spinner" /><p>Loading your movie activity…</p></main>;
  return <RecommendationsPage />;
}

function AdminGate() {
  const { signedIn, authReady, authUser } = useApp();
  const location = useLocation();
  if (!authReady) return <main id="main-content" className="auth-check"><span className="auth-check-spinner" /><p>Checking admin authorization…</p></main>;
  if (!signedIn) return <Navigate to={"/signin?next=" + encodeURIComponent(location.pathname + location.search)} replace />;
  if (!authUser?.isAdmin) {
    return (
      <main id="main-content" className="page-main">
        <section className="profile-panel admin-denied-panel">
          <p className="eyebrow">RESTRICTED AREA</p>
          <h1>Admin access required.</h1>
          <p>This area is reserved for authorized Movzen admins.</p>
          <Link className="quiet-button" to="/">Return home <ArrowRight size={14} /></Link>
        </section>
      </main>
    );
  }
  return <AdminPage />;
}

function GuestAccountPrompt({ enabled, destination }) {
  const { signedIn, authReady } = useApp();
  const [open, setOpen] = useState(false);
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!enabled || !authReady || signedIn) {
      setOpen(false);
      return undefined;
    }
    try { if (sessionStorage.getItem("movzen-guest-prompt-shown") === "true") return undefined; } catch { /* The prompt still works when storage is unavailable. */ }
    const timer = window.setTimeout(() => {
      try { sessionStorage.setItem("movzen-guest-prompt-shown", "true"); } catch { /* Keep the current session usable. */ }
      setOpen(true);
    }, 180_000);
    return () => window.clearTimeout(timer);
  }, [enabled, authReady, signedIn]);

  useEffect(() => {
    if (!open) return undefined;
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    const focusables = () => Array.from(dialog?.querySelectorAll('button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])') || []);
    (focusables()[0] || dialog)?.focus();
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
        return;
      }
      if (event.key === "Tab") {
        const items = focusables();
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [open]);

  if (!open) return null;
  const next = encodeURIComponent(destination || "/");
  return <div className="guest-prompt-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
    <section ref={dialogRef} className="guest-prompt-dialog" role="dialog" aria-modal="true" aria-labelledby="guest-prompt-title" aria-describedby="guest-prompt-copy" tabIndex={-1}>
      <button className="guest-prompt-close" type="button" onClick={() => setOpen(false)} aria-label="Continue browsing as a guest"><X size={17} /></button>
      <span className="guest-prompt-icon"><Clock3 size={19} /></span>
      <p className="eyebrow">KEEP YOUR MOVIE NIGHT CLOSE</p>
      <h2 id="guest-prompt-title">Make your Movzen account yours.</h2>
      <p id="guest-prompt-copy">Sign in to keep your watchlist, history, and movie ratings together across visits.</p>
      <div className="guest-prompt-actions"><Link className="button button-primary" to={"/signup?next=" + next} onClick={() => setOpen(false)}><UserPlus size={15} />Create account</Link><Link className="button button-glass" to={"/signin?next=" + next} onClick={() => setOpen(false)}><UserRound size={15} />Sign in <ArrowRight size={14} /></Link></div>
      <button className="guest-prompt-later" type="button" onClick={() => setOpen(false)}>Continue as a guest</button>
    </section>
  </div>;
}

function RouteContent() {
  const location = useLocation();
  const { pathname } = location;
  const isAuthPage = pathname === "/signin" || pathname === "/signup";
  return <>
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <ScrollToTop />
    {!isAuthPage && <Navbar />}
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/discover" element={<DiscoverPage />} />
        <Route path="/movies" element={<MoviesPage />} />
        <Route path="/movies/:id" element={<MovieDetailsPage />} />
        <Route path="/series" element={<SeriesPage />} />
        <Route path="/series/:id" element={<SeriesDetailsPage />} />
        <Route path="/genres" element={<LegacyGenresRedirect />} />
        <Route path="/recommendations" element={<RecommendationGate />} />
        <Route path="/watchlist" element={<WatchlistPage />} />
        <Route path="/history" element={<HistoryPage />} />
        <Route path="/payments" element={<PaymentsPage />} />
        <Route path="/admin" element={<AdminGate />} />
        <Route path="/search" element={<Navigate to="/movies" replace />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/personalization" element={<PersonalizationPage />} />
        <Route path="/signin" element={<AuthPage key="signin" mode="signin" />} />
        <Route path="/signup" element={<AuthPage key="signup" mode="signup" />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
    {!isAuthPage && <><Footer /><GuestAccountPrompt enabled destination={pathname + location.search} /></>}
    <FloatingScrollToTop />
  </>;
}

function RouteView() {
  return <BrowserRouter><RouteContent /></BrowserRouter>;
}

export default function App() {
  return <AppProvider><RouteView /></AppProvider>;
}
