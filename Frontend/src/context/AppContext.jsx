import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getAuthSession, getMovieActivity, getWatchlists, saveMovieActivity, saveWatchlists, setMovieActivityAccount, signOutFromAccount, updateAccountProfile } from "../api/auth";
import { emptyWatchlists, mergeWatchlists, setListMovie, watchlistMovies } from "../watchlists";

const AppContext = createContext(null);
const read = (key, fallback) => {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
};
const persist = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};
const removeKey = (key) => {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage removal errors.
  }
};
const photoKeyForUser = (userId) => `movezen-profile-photo:${userId}`;
const activityMovie = (movie = {}) => ({
  id: movie.id,
  title: movie.title,
  name: movie.name,
  release_date: movie.release_date,
  first_air_date: movie.first_air_date,
  poster_path: movie.poster_path,
  vote_average: Number.isFinite(Number(movie.vote_average)) ? Number(movie.vote_average) : 0,
  genre_names: (movie.genre_names || movie.genres?.map((genre) => genre.name) || []).filter((name) => typeof name === "string").slice(0, 12),
});

export const FONT_OPTIONS = [
  ["system", "Movzen Sans", '"DM Sans", sans-serif'],
  ["manrope", "Manrope", '"Manrope", sans-serif'],
  ["space", "Space Grotesk", '"Space Grotesk", sans-serif'],
  ["playfair", "Playfair Display", '"Playfair Display", serif'],
  ["inter", "Inter", '"Inter", sans-serif'],
  ["roboto", "Roboto", '"Roboto", sans-serif'],
  ["poppins", "Poppins", '"Poppins", sans-serif'],
  ["open-sans", "Open Sans", '"Open Sans", sans-serif'],
  ["lato", "Lato", '"Lato", sans-serif'],
  ["montserrat", "Montserrat", '"Montserrat", sans-serif'],
  ["noto-sans", "Noto Sans", '"Noto Sans", sans-serif'],
  ["roboto-condensed", "Roboto Condensed", '"Roboto Condensed", sans-serif'],
  ["oswald", "Oswald", '"Oswald", sans-serif'],
  ["nunito", "Nunito Sans", '"Nunito Sans", sans-serif'],
  ["raleway", "Raleway", '"Raleway", sans-serif'],
  ["rubik", "Rubik", '"Rubik", sans-serif'],
  ["merriweather", "Merriweather", '"Merriweather", serif'],
  ["work-sans", "Work Sans", '"Work Sans", sans-serif'],
  ["ubuntu", "Ubuntu", '"Ubuntu", sans-serif'],
  ["source-sans", "Source Sans 3", '"Source Sans 3", sans-serif'],
  ["barlow", "Barlow", '"Barlow", sans-serif'],
];

const GOOGLE_FONT_QUERIES = {
  manrope: "Manrope:wght@400;500;600;700;800",
  space: "Space+Grotesk:wght@400;500;600;700",
  inter: "Inter:wght@400;500;600;700",
  roboto: "Roboto:wght@400;500;700",
  poppins: "Poppins:wght@400;500;600;700",
  "open-sans": "Open+Sans:wght@400;500;600;700",
  lato: "Lato:wght@400;700",
  montserrat: "Montserrat:wght@400;500;600;700",
  "noto-sans": "Noto+Sans:wght@400;500;600;700",
  "roboto-condensed": "Roboto+Condensed:wght@400;500;700",
  oswald: "Oswald:wght@400;500;600;700",
  nunito: "Nunito+Sans:wght@400;600;700",
  raleway: "Raleway:wght@400;500;600;700",
  rubik: "Rubik:wght@400;500;600;700",
  merriweather: "Merriweather:wght@400;700",
  "work-sans": "Work+Sans:wght@400;500;600;700",
  ubuntu: "Ubuntu:wght@400;500;700",
  "source-sans": "Source+Sans+3:wght@400;600;700",
  barlow: "Barlow:wght@400;500;600;700",
};

function ensureFontLoaded(fontKey) {
  const family = GOOGLE_FONT_QUERIES[fontKey];
  if (!family || typeof document === "undefined") return;
  const id = `movzen-font-${fontKey}`;
  if (document.getElementById(id)) return;
  const link = document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = `https://fonts.googleapis.com/css2?family=${family}&display=swap`;
  document.head.appendChild(link);
}

const DEFAULT_APPEARANCE = {
  theme: "dark",
  accent: "#c7f36b",
  background: "#10120f",
  surface: "#1a1d19",
  font: "system",
};

const DEFAULT_PREFERENCES = {
  region: "IN",
  reduceMotion: false,
};
export const REGION_OPTIONS = [
  ["IN", "India"], ["US", "United States"], ["GB", "United Kingdom"],
  ["CA", "Canada"], ["AU", "Australia"], ["BR", "Brazil"],
  ["MX", "Mexico"], ["FR", "France"], ["DE", "Germany"],
  ["ES", "Spain"], ["IT", "Italy"], ["JP", "Japan"],
  ["KR", "South Korea"], ["NL", "Netherlands"], ["NZ", "New Zealand"],
];
const VALID_REGIONS = REGION_OPTIONS.map(([code]) => code);
const normalizePreferences = (value) => {
  const next = { ...DEFAULT_PREFERENCES, ...(value && typeof value === "object" ? value : {}) };
  return {
    region: VALID_REGIONS.includes(next.region) ? next.region : DEFAULT_PREFERENCES.region,
    reduceMotion: Boolean(next.reduceMotion),
  };
};

const normalizeAppearance = (value) => {
  const next = { ...DEFAULT_APPEARANCE, ...(value && typeof value === "object" ? value : {}) };
  const validColor = (color) => typeof color === "string" && /^#[\da-f]{6}$/i.test(color);
  return {
    theme: ["dark", "light"].includes(next.theme) ? next.theme : DEFAULT_APPEARANCE.theme,
    accent: validColor(next.accent) ? next.accent : DEFAULT_APPEARANCE.accent,
    background: validColor(next.background) ? next.background : DEFAULT_APPEARANCE.background,
    surface: validColor(next.surface) ? next.surface : DEFAULT_APPEARANCE.surface,
    font: FONT_OPTIONS.some(([font]) => font === next.font) ? next.font : DEFAULT_APPEARANCE.font,
  };
};

const readGuestWatched = () => {
  const scoped = read("movezen-watched-guest", null);
  if (Array.isArray(scoped)) return scoped;
  const legacy = read("movezen-watched", []);
  return Array.isArray(legacy) ? legacy : [];
};

export function AppProvider({ children }) {
  const [watchlists, setWatchlists] = useState(() => read("movezen-watchlists-guest", {
    ...emptyWatchlists(), lists: [{ id: "default", name: "My watchlist", movies: read("movezen-watchlist", []) }],
  }));
  const watchlist = useMemo(() => watchlistMovies(watchlists.lists), [watchlists]);
  const [watched, setWatched] = useState(readGuestWatched);
  const [ratings, setRatings] = useState({});
  const [profile, setProfile] = useState(() => read("movezen-profile-guest", null));
  const [signedIn, setSignedIn] = useState(false);
  const [authUser, setAuthUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [activityReady, setActivityReady] = useState(false);
  const [activityError, setActivityError] = useState("");
  const [activityRetry, setActivityRetry] = useState(0);
  const [appearance, setAppearance] = useState(() => normalizeAppearance(read("movezen-appearance", {})));
  const [accentHistory, setAccentHistory] = useState(() => {
    const stored = read("movezen-accent-history", [DEFAULT_APPEARANCE.accent]);
    return Array.isArray(stored) ? [...new Set(stored.filter((color) => typeof color === "string" && /^#[\da-f]{6}$/i.test(color)))].slice(0, 5) : [DEFAULT_APPEARANCE.accent];
  });
  const [preferences, setPreferences] = useState(() => normalizePreferences(read("movezen-preferences", {})));
  const skipNextWatchlistSaveRef = useRef(false);
  const skipNextActivitySaveRef = useRef(false);

  useEffect(() => {
    if (authReady && !signedIn) persist("movezen-watchlists-guest", watchlists);
  }, [authReady, signedIn, watchlists]);
  useEffect(() => {
    if (authReady && !signedIn) {
      persist("movezen-watched-guest", watched);
      removeKey("movezen-watched");
    }
  }, [authReady, signedIn, watched]);
  useEffect(() => {
    if (authReady && !signedIn) {
      if (profile) persist("movezen-profile-guest", profile);
      else removeKey("movezen-profile-guest");
      removeKey("movezen-profile");
    }
  }, [authReady, signedIn, profile]);
  useEffect(() => { persist("movezen-appearance", appearance); }, [appearance]);
  useEffect(() => { persist("movezen-accent-history", accentHistory); }, [accentHistory]);
  useEffect(() => { persist("movezen-preferences", preferences); }, [preferences]);

  useEffect(() => {
    let active = true;
    getAuthSession().then((session) => {
      if (!active) return;
      setSignedIn(Boolean(session.authenticated));
      setAuthUser(session.user || null);
      if (session.user) {
        removeKey("movezen-profile");
        setProfile({
          name: session.user.name,
          email: session.user.email,
          phone: session.user.phone || "",
          photo: read(photoKeyForUser(session.user.id), ""),
        });
      }
    }).catch(() => {
      if (active) {
        setSignedIn(false);
        setAuthUser(null);
      }
    }).finally(() => { if (active) setAuthReady(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!authReady) return undefined;
    if (!signedIn) {
      setMovieActivityAccount(null);
      setActivityReady(true);
      return undefined;
    }
    setMovieActivityAccount(authUser?.id);
    if (authUser?.id == null) return undefined;
    let active = true;
    setActivityReady(false);
    setActivityError("");

    const guestWatchedStored = readGuestWatched();
    const guestItems = new Map();
    for (const movie of guestWatchedStored) {
      const key = String(movie.id);
      guestItems.set(key, {
        ...(guestItems.get(key) || {}),
        id: movie.id,
        movie: activityMovie(movie),
        watchlist: guestItems.get(key)?.watchlist || false,
        watched: true,
        watchedAt: movie.watchedAt || null,
        rating: null,
      });
    }

    let hydrated = false;
    (async () => {
      try {
        let lists = await getWatchlists();
        const guestLists = read("movezen-watchlists-guest", null);
        if (guestLists && (watchlistMovies(guestLists.lists).length || guestLists.lists.length > 1)) {
          lists = await saveWatchlists(mergeWatchlists(lists, guestLists), authUser.id);
          if (lists) persist("movezen-watchlists-guest", emptyWatchlists());
        }
        if (!active || !lists) return;
        let result = await getMovieActivity();
        if (guestItems.size) {
          result = await saveMovieActivity([...guestItems.values()], false, authUser.id);
          removeKey("movezen-watched-guest");
          removeKey("movezen-watched");
        }
        if (!active) return;
        const rows = result.results || [];
        skipNextWatchlistSaveRef.current = true;
        skipNextActivitySaveRef.current = true;
        setWatchlists(lists);
        setWatched(rows.filter((row) => row.watched).map((row) => ({ ...row.movie, watchedAt: row.watchedAt })));
        setRatings(Object.fromEntries(rows.filter((row) => row.rating !== null && row.rating !== undefined).map((row) => [String(row.id), { movie: row.movie, rating: row.rating, updatedAt: row.updatedAt }])));
        hydrated = true;
      } catch (error) {
        if (active) setActivityError(error.message || "Your movie activity could not be loaded.");
      } finally {
        if (active) setActivityReady(hydrated);
      }
    })();
    return () => { active = false; };
  }, [authReady, signedIn, authUser?.id, activityRetry]);

  useEffect(() => {
    if (!authReady || !signedIn || !activityReady) return undefined;
    if (skipNextWatchlistSaveRef.current) {
      skipNextWatchlistSaveRef.current = false;
      return undefined;
    }
    const timer = window.setTimeout(() => saveWatchlists(watchlists).catch((error) => setActivityError(error.message || "Your watchlists could not be saved.")), 250);
    return () => window.clearTimeout(timer);
  }, [authReady, signedIn, activityReady, watchlists]);

  useEffect(() => {
    if (!authReady || !signedIn || !activityReady) return undefined;
    if (skipNextActivitySaveRef.current) {
      skipNextActivitySaveRef.current = false;
      return undefined;
    }
    const byId = new Map();
    for (const movie of watchlist) byId.set(String(movie.id), { id: movie.id, movie: activityMovie(movie), watchlist: true, watched: false, rating: null });
    for (const movie of watched) {
      const key = String(movie.id);
      const previous = byId.get(key) || { id: movie.id, movie: activityMovie(movie), watchlist: false, rating: null };
      byId.set(key, { ...previous, movie: activityMovie(movie), watched: true, watchedAt: movie.watchedAt || null });
    }
    for (const [id, value] of Object.entries(ratings)) {
      const previous = byId.get(id) || { id, movie: activityMovie(value.movie || { id }), watchlist: false, watched: false };
      byId.set(id, { ...previous, movie: activityMovie(value.movie || previous.movie), rating: value.rating });
    }
    const timer = window.setTimeout(() => saveMovieActivity([...byId.values()], true).then(() => setActivityError("")).catch((error) => setActivityError(error.message || "Your movie activity could not be saved.")), 250);
    return () => window.clearTimeout(timer);
  }, [authReady, signedIn, activityReady, watchlist, watched, ratings]);

  useEffect(() => {
    document.documentElement.dataset.reduceMotion = String(preferences.reduceMotion);
  }, [preferences.reduceMotion]);

  useEffect(() => {
    ensureFontLoaded(appearance.font);
    const root = document.documentElement;
    root.dataset.theme = appearance.theme;
    root.style.setProperty("--accent", appearance.accent);
    root.style.setProperty("--page-bg", appearance.background);
    root.style.setProperty("--panel-bg", appearance.surface);
    root.style.setProperty("--font-ui", FONT_OPTIONS.find((font) => font[0] === appearance.font)?.[2] || FONT_OPTIONS[0][2]);
    const lightCanvas = appearance.theme === "light";
    root.style.setProperty("--ink", lightCanvas ? "#20231c" : "#f4f2ed");
    root.style.setProperty("--muted", lightCanvas ? "#53584e" : "#9b9d92");
    root.style.setProperty("--line", lightCanvas ? "rgba(22,26,18,.14)" : "rgba(239,243,230,.1)");
    const raised = lightCanvas ? "#efeee9" : "#232720";
    root.style.setProperty("--raised", raised);
    const accentRgb = (appearance.accent.match(/[a-f0-9]{2}/gi) || ["c7", "f3", "6b"]).map((part) => parseInt(part, 16));
    const accentLightness = accentRgb[0] * 0.299 + accentRgb[1] * 0.587 + accentRgb[2] * 0.114;
    root.style.setProperty("--accent-ink", accentLightness > 155 ? "#161b0c" : "#ffffff");
    root.style.colorScheme = appearance.theme;
  }, [appearance]);

  const setWatchlistMovie = (movie, listId, present) => setWatchlists((current) => setListMovie(current, listId || current.lastListId, movie, present));
  const chooseWatchlist = (id) => setWatchlists((current) => current.lists.some((list) => list.id === id) ? { ...current, lastListId: id } : current);
  const createWatchlist = (rawName, movie) => {
    const name = rawName.trim();
    if (!name || name.length > 60 || watchlists.lists.length >= 50 || watchlists.lists.some((list) => list.name.toLowerCase() === name.toLowerCase())) return false;
    const id = globalThis.crypto?.randomUUID?.() || `list-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setWatchlists((current) => ({ lists: [...current.lists, { id, name, movies: movie ? [movie] : [] }], lastListId: id }));
    return true;
  };
  const toggleWatched = (movie) => {
    const id = String(movie.id);
    setWatched((current) =>
      current.some((item) => String(item.id) === id)
        ? current.filter((item) => String(item.id) !== id)
        : [{ ...movie, watchedAt: Date.now() }, ...current],
    );
  };
  const clearHistory = useCallback(() => setWatched([]), []);
  const saveRating = (movie, rating) => {
    if (!signedIn || !activityReady) return;
    setRatings((current) => {
      const next = { ...current };
      if (rating) next[String(movie.id)] = { movie, rating, updatedAt: Date.now() };
      else delete next[String(movie.id)];
      return next;
    });
  };
  const updateAppearance = (patch) => {
    if (typeof patch.accent === "string" && /^#[\da-f]{6}$/i.test(patch.accent)) {
      setAccentHistory((current) => [patch.accent.toLowerCase(), ...current.filter((color) => color.toLowerCase() !== patch.accent.toLowerCase())].slice(0, 5));
    }
    setAppearance((current) => normalizeAppearance({ ...current, ...patch }));
  };
  const updatePreferences = (patch) => setPreferences((current) => normalizePreferences({ ...current, ...patch }));
  const retryActivitySync = useCallback(() => {
    setActivityError("");
    setActivityReady(false);
    setActivityRetry((current) => current + 1);
  }, []);
  const acceptAuthSession = useCallback((user) => {
    setMovieActivityAccount(user.id);
    setActivityReady(false);
    setAuthUser(user);
    setSignedIn(true);
    removeKey("movezen-profile");
    setProfile({
      name: user.name,
      email: user.email,
      phone: user.phone || "",
      photo: read(photoKeyForUser(user.id), ""),
    });
  }, []);
  const saveProfile = useCallback(async (nextProfile) => {
    if (!signedIn) {
      if (!persist("movezen-profile-guest", nextProfile)) {
        throw new Error("Your browser storage is full. Use a smaller profile photo and try again.");
      }
      setProfile(nextProfile);
      return nextProfile;
    }
    const result = await updateAccountProfile({ name: nextProfile.name, email: nextProfile.email, phone: nextProfile.phone });
    setAuthUser(result.user);
    let savedPhoto = nextProfile.photo || "";
    let photoQuotaError = false;
    if (authUser?.id != null) {
      if (nextProfile.photo) {
        if (!persist(photoKeyForUser(authUser.id), nextProfile.photo)) {
          savedPhoto = read(photoKeyForUser(authUser.id), "");
          photoQuotaError = true;
        }
      } else {
        removeKey(photoKeyForUser(authUser.id));
      }
    }
    setProfile({
      name: result.user.name,
      email: result.user.email,
      phone: result.user.phone || "",
      photo: savedPhoto,
    });
    if (photoQuotaError) {
      throw new Error("Your account details were saved, but your browser storage is full so the new photo could not be kept.");
    }
    return result.user;
  }, [signedIn, authUser?.id]);
  const signOut = useCallback(async () => {
    setMovieActivityAccount(null);
    try { await signOutFromAccount(); } finally {
      setSignedIn(false);
      setAuthUser(null);
      setActivityReady(false);
      setWatchlists(emptyWatchlists());
      setWatched([]);
      setRatings({});
      setProfile(null);
      removeKey("movezen-profile");
      removeKey("movezen-profile-guest");
      removeKey("movezen-watched");
      removeKey("movezen-watched-guest");
      removeKey("movezen-watchlists-guest");
    }
  }, []);
  const value = useMemo(
    () => ({
      watchlist,
      watchlists,
      watched,
      ratings,
      profile,
      signedIn,
      authUser,
      authReady,
      activityReady,
      activityError,
      retryActivitySync,
      appearance,
      accentHistory,
      preferences,
      setWatchlistMovie,
      chooseWatchlist,
      createWatchlist,
      toggleWatched,
      clearHistory,
      saveRating,
      updateAppearance,
      updatePreferences,
      acceptAuthSession,
      saveProfile,
      signOut,
    }),
    [watchlist, watchlists, watched, ratings, profile, signedIn, authUser, authReady, activityReady, activityError, appearance, accentHistory, preferences, acceptAuthSession, saveProfile, signOut, clearHistory, retryActivitySync],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error("useApp must be used inside AppProvider");
  return context;
}
