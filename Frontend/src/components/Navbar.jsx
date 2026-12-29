import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router";
import { Clapperboard, Compass, CreditCard, Film, Globe2, Heart, History, LogOut, Menu, Palette, Search, Settings2, ShieldCheck, Sparkles, Tv, UserRound, X } from "lucide-react";
import MovzenLogo from "./MovzenLogo";
import { REGION_OPTIONS, useApp } from "../context/AppContext";
import { getJson, imageUrl } from "../api/tmdb";
import { getUserInitial } from "../utils/user";

const links = [
  { to: "/", label: "Home", icon: Clapperboard, end: true },
  { to: "/discover", label: "Discover", icon: Compass },
  { to: "/movies", label: "Movies", icon: Film },
  { to: "/series", label: "Series", icon: Tv },
  { to: "/recommendations", label: "For you", icon: Sparkles },
  { to: "/watchlist", label: "Watchlist", icon: Heart },
  { to: "/history", label: "History", icon: History },
  { to: "/payments", label: "Payments", icon: CreditCard },
];

export default function Navbar() {
  const { profile, signedIn, authUser, signOut, preferences, updatePreferences } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [regionOpen, setRegionOpen] = useState(false);
  const [regionQuery, setRegionQuery] = useState("");
  const [searchValue, setSearchValue] = useState("");
  const [searchError, setSearchError] = useState("");
  const [suggestions, setSuggestions] = useState({ query: "", movies: [] });
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [searchHistory, setSearchHistory] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("movezen-search-history") || "[]");
      return Array.isArray(stored) ? stored.filter((term) => typeof term === "string").slice(0, 8) : [];
    } catch {
      return [];
    }
  });
  const searchRef = useRef(null);
  const searchInputRef = useRef(null);
  const accountRef = useRef(null);
  const regionRef = useRef(null);
  const accountButtonRef = useRef(null);
  const regionButtonRef = useRef(null);
  const mobileToggleRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();
  const closeMenus = () => {
    setMobileOpen(false);
    setSearchOpen(false);
    setAccountOpen(false);
    setRegionOpen(false);
    setSearchError("");
  };

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  const suggestionQuery = searchValue.trim();
  const matchingMovies = searchOpen && suggestions.query === suggestionQuery ? suggestions.movies : [];
  useEffect(() => {
    if (!searchOpen || suggestionQuery.length < 2) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      getJson("/movies/search/?query=" + encodeURIComponent(suggestionQuery), controller.signal)
        .then((data) => {
          if (!controller.signal.aborted) setSuggestions({ query: suggestionQuery, movies: (data.results || []).slice(0, 6) });
        }).catch(() => {});
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [searchOpen, suggestionQuery]);

  useEffect(() => {
    try { localStorage.setItem("movezen-search-history", JSON.stringify(searchHistory)); } catch { /* Search still works when storage is unavailable. */ }
  }, [searchHistory]);

  useEffect(() => {
    const closeOnOutside = (event) => {
      if (!searchRef.current?.contains(event.target)) {
        setSearchOpen(false);
        setSearchError("");
      }
      if (!accountRef.current?.contains(event.target)) setAccountOpen(false);
      if (!regionRef.current?.contains(event.target)) setRegionOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key !== "Escape") return;
      setSearchOpen(false);
      setSearchError("");
      if (mobileOpen) {
        setMobileOpen(false);
        mobileToggleRef.current?.focus();
      }
      if (regionOpen) {
        setRegionOpen(false);
        regionButtonRef.current?.focus();
      }
      if (accountOpen) {
        setAccountOpen(false);
        accountButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [accountOpen, regionOpen, mobileOpen]);

  const runSearch = (rawQuery) => {
    const query = rawQuery.trim();
    if (query.length < 2) {
      if (query) setSearchError("Enter at least two characters.");
      return;
    }
    setSearchHistory((current) => [query, ...current.filter((item) => item.toLowerCase() !== query.toLowerCase())].slice(0, 8));
    navigate("/movies?query=" + encodeURIComponent(query));
    setSearchValue("");
    setSearchError("");
    setSearchOpen(false);
  };

  const openSuggestion = (movie) => {
    const title = movie.title || movie.name;
    if (title) setSearchHistory((current) => [title, ...current.filter((item) => item.toLowerCase() !== title.toLowerCase())].slice(0, 8));
    navigate("/movies/" + movie.id);
    setSearchValue(""); setSearchOpen(false); setSearchError(""); setActiveSuggestion(-1);
  };

  const handleSearchKeys = (event) => {
    if (!matchingMovies.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActiveSuggestion((index) => event.key === "ArrowDown" ? (index + 1) % matchingMovies.length : (index <= 0 ? matchingMovies.length - 1 : index - 1));
    } else if (event.key === "Enter" && activeSuggestion >= 0 && matchingMovies[activeSuggestion]) {
      event.preventDefault();
      openSuggestion(matchingMovies[activeSuggestion]);
    }
  };

  const submitSearch = (event) => {
    event.preventDefault();
    if (!searchOpen) {
      setSearchOpen(true);
      return;
    }
    const query = searchValue.trim();
    if (!query) {
      setSearchOpen(false);
      return;
    }
    runSearch(query);
  };

  const handleSignOut = () => {
    signOut();
    setAccountOpen(false);
  };
  const userInitial = signedIn ? getUserInitial(profile?.name || authUser?.name, profile?.email || authUser?.email) : "";
  const showUserInitial = signedIn && !profile?.photo && Boolean(userInitial);
  const selectedRegion = REGION_OPTIONS.find(([code]) => code === preferences.region)?.[1] || preferences.region;
  const filteredRegions = REGION_OPTIONS.filter(([, name]) => name.toLowerCase().includes(regionQuery.trim().toLowerCase()));
  const [routeAnnouncement, setRouteAnnouncement] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setRouteAnnouncement(document.title || "Movzen");
    }, 50);
    return () => window.clearTimeout(timer);
  }, [location.pathname, location.search]);

  return (
    <header className="app-header">
      <div className="header-inner">
        <Link className="brand" to="/" onClick={closeMenus} aria-label="Movzen home">
          <MovzenLogo />
          <span>movzen<span className="brand-period">.</span></span>
        </Link>
        <nav className="desktop-nav" aria-label="Main navigation">
          {links.map(({ to, label, end }) => (
            <NavLink key={to} to={to} end={end} onClick={closeMenus} className={({ isActive }) => isActive ? "nav-link active" : "nav-link"}>
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="header-tools">
          <div className="region-picker" ref={regionRef}>
            <button ref={regionButtonRef} className={regionOpen ? "region-trigger active" : "region-trigger"} type="button" onClick={() => setRegionOpen((open) => !open)} aria-label={"Choose streaming region, currently " + selectedRegion} aria-expanded={regionOpen} aria-controls="header-region-popover" title={"Streaming region: " + selectedRegion}>
              <img className="region-flag" width="20" height="14" src={`https://flagcdn.com/w40/${preferences.region.toLowerCase()}.png`} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = "none"; }} /><span>{preferences.region}</span>
            </button>
            {regionOpen && <div id="header-region-popover" className="region-popover">
              <p className="eyebrow">YOUR REGION</p>
              <label htmlFor="header-region-search">Movies and streaming availability</label>
              <input id="header-region-search" className="region-search" placeholder="Find a country…" value={regionQuery} onChange={(event) => setRegionQuery(event.target.value)} />
              <div className="region-options">{filteredRegions.length ? filteredRegions.map(([code, name]) => <button type="button" className={preferences.region === code ? "region-option selected" : "region-option"} key={code} onClick={() => { updatePreferences({ region: code }); setRegionOpen(false); setRegionQuery(""); }}><img width="20" height="14" src={`https://flagcdn.com/w40/${code.toLowerCase()}.png`} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = "none"; }} /><span>{name}</span><small>{code}</small></button>) : <p className="region-empty" role="status">No countries match “{regionQuery.trim()}”.</p>}</div>
              <small>Used for regional movie discovery and streaming listings.</small>
            </div>}
          </div>
          <form ref={searchRef} className={searchOpen ? "header-search expanded" : "header-search"} role="search" onSubmit={submitSearch}>
            <input ref={searchInputRef} type="text" value={searchValue} onChange={(event) => { setSearchValue(event.target.value); setSearchError(""); setActiveSuggestion(-1); }} onKeyDown={handleSearchKeys} placeholder="Search movies…" aria-label="Search movies" role="combobox" aria-autocomplete="list" aria-expanded={matchingMovies.length > 0} aria-controls={matchingMovies.length ? "movie-search-suggestions" : undefined} aria-activedescendant={activeSuggestion >= 0 && matchingMovies[activeSuggestion] ? `movie-suggestion-${matchingMovies[activeSuggestion].id}` : undefined} aria-hidden={!searchOpen} tabIndex={searchOpen ? 0 : -1} maxLength={100} autoComplete="off" />
            {searchOpen && searchValue && <button className="header-search-clear" type="button" onClick={() => { setSearchValue(""); setSearchError(""); searchInputRef.current?.focus(); }} aria-label="Clear search text" title="Clear search"><X size={15} /></button>}
            <button className="header-search-button" type="submit" aria-label={searchOpen ? "Submit movie search" : "Open movie search"} aria-expanded={searchOpen} title={searchOpen ? "Search movies" : "Open movie search"}><Search size={18} /></button>
            {searchError && <span className="header-search-error" role="status">{searchError}</span>}
            {matchingMovies.length > 0 && <div id="movie-search-suggestions" className="search-history-popover search-suggestions" role="listbox" aria-label="Matching movies">
              {matchingMovies.map((movie, index) => <button id={`movie-suggestion-${movie.id}`} key={movie.id} type="button" role="option" aria-selected={index === activeSuggestion} className="search-suggestion" onMouseDown={(event) => event.preventDefault()} onClick={() => openSuggestion(movie)}>
                {movie.poster_path ? <img src={imageUrl(movie.poster_path, "w92")} alt="" /> : <span className="suggestion-placeholder"><Film size={17} /></span>}
                <span><strong>{movie.title || movie.name}</strong><small>{movie.release_date?.slice(0, 4) || "Movie"}</small></span>
              </button>)}
            </div>}
            {searchOpen && suggestionQuery.length < 2 && !searchError && searchHistory.length > 0 && <div className="search-history-popover" aria-label="Recent searches">
              <div className="search-history-heading"><span><History size={14} /> Recent searches</span><button type="button" onClick={() => setSearchHistory([])}>Clear history</button></div>
              <div className="search-history-list">{searchHistory.map((term) => <div className="search-history-row" key={term}>
                <button className="search-history-query" type="button" onClick={() => runSearch(term)}><Search size={14} /><span>{term}</span></button>
                <button className="search-history-remove" type="button" onClick={() => setSearchHistory((current) => current.filter((item) => item !== term))} aria-label={`Remove ${term} from search history`} title="Remove"><X size={13} /></button>
              </div>)}</div>
            </div>}
          </form>
          <div className="account-menu-wrap" ref={accountRef} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setAccountOpen(false); }}>
            <button ref={accountButtonRef} className={["account-trigger", accountOpen && "active", showUserInitial && "is-initial"].filter(Boolean).join(" ")} type="button" onClick={() => setAccountOpen((open) => !open)} aria-label={signedIn ? "Open account menu" : "Sign in or open account menu"} aria-expanded={accountOpen} aria-controls="account-navigation" title={signedIn ? profile?.name || "Your account" : "Sign in"}>
              {signedIn && profile?.photo ? <img src={profile.photo} alt="" decoding="async" /> : showUserInitial ? <span className="account-initial" aria-hidden="true">{userInitial}</span> : <UserRound size={18} />}
            </button>
            {accountOpen && <nav id="account-navigation" className="account-popover" aria-label="Account navigation">
              <div className="account-popover-heading">
                <span className={showUserInitial ? "account-avatar-small is-initial" : "account-avatar-small"}>{signedIn && profile?.photo ? <img src={profile.photo} alt="" decoding="async" /> : showUserInitial ? <span className="account-initial" aria-hidden="true">{userInitial}</span> : <UserRound size={17} />}</span>
                <span><strong>{signedIn ? profile?.name || "Your account" : "Welcome to Movzen"}</strong><small>{signedIn ? (authUser?.isAdmin ? "Admin · Read & tiers" : profile?.email || "Your movie night, your way") : "Guest account"}</small></span>
              </div>
              <div className="account-popover-links">
                {!signedIn && <Link to="/signin" onClick={closeMenus}><UserRound size={15} />Sign in / create profile</Link>}
                {authUser?.isAdmin && <Link to="/admin" onClick={closeMenus}><ShieldCheck size={15} />Admin console</Link>}
                <Link to="/settings" onClick={closeMenus}><Settings2 size={15} />Settings</Link>
                <Link to="/personalization" onClick={closeMenus}><Palette size={15} />Personalization</Link>
                <Link to="/profile" onClick={closeMenus}><UserRound size={15} />Edit profile</Link>
                <Link to="/watchlist" onClick={closeMenus}><Heart size={15} />My watchlist</Link>
              </div>
              {signedIn && <button className="account-logout" type="button" onClick={handleSignOut}><LogOut size={15} />Log out</button>}
            </nav>}
          </div>
          <button ref={mobileToggleRef} className="mobile-menu-toggle" type="button" onClick={() => setMobileOpen((open) => !open)} aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"} aria-expanded={mobileOpen} aria-controls="mobile-navigation">
            {mobileOpen ? <X size={21} /> : <Menu size={21} />}
          </button>
        </div>
      </div>
      {mobileOpen && (
        <nav id="mobile-navigation" className="mobile-nav" aria-label="Mobile navigation">
          <div className="mobile-nav-top">
            <span>Explore Movzen</span>
            <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X size={18} /></button>
          </div>
          {links.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} onClick={closeMenus} className={({ isActive }) => isActive ? "mobile-nav-link active" : "mobile-nav-link"}>
              <Icon size={17} />{label}<span>→</span>
            </NavLink>
          ))}
        </nav>
      )}
      <span className="sr-only" aria-live="polite">{routeAnnouncement}</span>
    </header>
  );
}
