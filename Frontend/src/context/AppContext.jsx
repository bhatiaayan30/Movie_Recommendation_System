import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getAuthSession, getMovieActivity, getWatchlists, saveMovieActivity, saveWatchlists, setMovieActivityAccount, signOutFromAccount, updateAccountProfile } from "../api/auth";
import { createSaveQueue, sortHistory } from "./saveQueue.js";
import { checkCapacity, validLists, rebaseLists, emptyWatchlists, mergeWatchlists, setListMovie, watchlistMovies } from "../watchlists";

import {
  DARK_APPEARANCE,
  DEFAULT_APPEARANCE,
  computeSurfaceTokens,
  isValidHexColor,
  migrateLegacyAccentHistory,
  migrateLegacyAppearance,
} from "../utils/appearance";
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
  const migrated = migrateLegacyAppearance(value);
  const next = { ...DEFAULT_APPEARANCE, ...migrated };
  return {
    theme: ["dark", "light"].includes(next.theme) ? next.theme : DEFAULT_APPEARANCE.theme,
    accent: isValidHexColor(next.accent) ? next.accent : DEFAULT_APPEARANCE.accent,
    background: isValidHexColor(next.background) ? next.background : DEFAULT_APPEARANCE.background,
    surface: isValidHexColor(next.surface) ? next.surface : DEFAULT_APPEARANCE.surface,
    font: FONT_OPTIONS.some(([font]) => font === next.font) ? next.font : DEFAULT_APPEARANCE.font,
  };
};

const readGuestWatched = () => {
  const scoped = read("movezen-watched-guest", null);
  const items = Array.isArray(scoped) ? scoped : read("movezen-watched", []);
  if (!Array.isArray(items)) return [];
  const valid = items.filter(movie => movie?.id && Number.isSafeInteger(Number(movie.id)));
  if (valid.length !== items.length) persist("movezen-watched-recovery", items);
  return sortHistory(valid);
};

function guestLists() {
  try {
    const raw = localStorage.getItem("movezen-watchlists-guest");
    if (raw !== null) {
      try {
        const parsed = JSON.parse(raw);
        if (validLists(parsed)) return parsed;
      } catch { /* Preserve the original bytes for recovery below. */ }
      localStorage.setItem("movezen-watchlists-recovery", raw);
      return emptyWatchlists();
    }
  } catch { return emptyWatchlists(); }
  const stored = {
    ...emptyWatchlists(), lists: [{ id: "default", name: "My watchlist", movies: read("movezen-watchlist", []) }],
  };
  if (validLists(stored)) return stored;
  persist("movezen-watchlists-recovery", stored);
  return emptyWatchlists();
}

export function AppProvider({ children }) {
  const [watchlists, setWatchlists] = useState(guestLists);
  const watchlist = useMemo(() => watchlistMovies(watchlists.lists), [watchlists]);
  const [watched, setWatched] = useState(readGuestWatched);
  const [ratings, setRatings] = useState({});
  const [profile, setProfile] = useState(() => read("movezen-profile-guest", null));
  const [signedIn, setSignedIn] = useState(false);
  const [authUser, setAuthUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [activityReady, setActivityReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [listStatus, setListStatus] = useState("");
  const [activityStatus, setActivityStatus] = useState("");
  const [sessionError, setSessionError] = useState("");
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const combineGuest = useRef(false);
  const [guestDeferred, setGuestDeferred] = useState(false);
  const [importNotice, setImportNotice] = useState("");
  const [logoutError, setLogoutError] = useState("");
  const [closing, setClosing] = useState(false);
  const activityError = [loadError, listStatus, activityStatus].filter(value => value && value !== "saving").join(" ");
  const [activityRetry, setActivityRetry] = useState(0);
  const [appearance, setAppearance] = useState(() => normalizeAppearance(read("movezen-appearance", {})));
  const [accentHistory, setAccentHistory] = useState(() => migrateLegacyAccentHistory(read("movezen-accent-history", [DARK_APPEARANCE.accent])));
  const [preferences, setPreferences] = useState(() => normalizePreferences(read("movezen-preferences", {})));
  const writer = useRef(null);
  const closingRef = useRef(false);
  const watchedRef = useRef(watched);
  const ratingsRef = useRef(ratings);
  const watchlistsRef = useRef(watchlists);
  watchlistsRef.current = watchlists;
  watchedRef.current = watched;
  ratingsRef.current = ratings;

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
    if (authReady) return;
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
      setSessionError("");
      setAuthReady(true);
    }).catch(() => {
      if (active) setSessionError("We couldn’t check your account. Your saved activity is unchanged.");
    });
    return () => { active = false; };
  }, [sessionAttempt, authReady]);

  useEffect(() => {
    if (!authReady) return;
    setMovieActivityAccount(authUser?.id);
    if (!signedIn) {
      setActivityReady(true);
      return;
    }
    let active = true;
    const account = authUser.id;
    const sync = {
      lists: createSaveQueue(setListStatus),
      activity: createSaveQueue(setActivityStatus),
      saved: null,
    };
    writer.current = sync;
    setActivityReady(false);
    setListStatus("");
    setActivityStatus("");
    setLoadError("");
    setImportNotice("");
    setGuestDeferred(false);
    (async () => {
      try {
        let [lists, result] = await Promise.all([getWatchlists(), getMovieActivity()]);
        if (!active) return;
        const guest = guestLists();
        const history = readGuestWatched();
        const notices = [];
        if (watchlistMovies(guest.lists).length || guest.lists.length > 1) {
          try {
            const incoming = combineGuest.current ? emptyWatchlists() : guest;
            if (combineGuest.current) incoming.lists[0].movies = watchlistMovies(guest.lists);
            combineGuest.current = false;
            const merged = checkCapacity(mergeWatchlists(lists, incoming));
            lists = await saveWatchlists({ ...merged, revision: lists.revision }, account);
            if (!active) return;
            persist("movezen-watchlists-guest", emptyWatchlists());
            removeKey("movezen-watchlist");
          } catch (error) {
            if (active) setGuestDeferred(true);
            notices.push("Guest lists kept on this device. " + error.message);
          }
        }
        if (!active) return;
        if (history.length) {
          try {
            for (let i = 0; i < history.length; i += 100) {
              if (!active) return;
              const batch = history.slice(i, i + 100).map(movie => ({
                id: movie.id, movie: activityMovie(movie), watched: true, watchedAt: movie.watchedAt || null,
              }));
              result = await saveMovieActivity(batch, false, account);
            }
            if (!active) return;
            removeKey("movezen-watched-guest");
            removeKey("movezen-watched");
          } catch {
            notices.push("Guest history kept on this device. Sign in again to retry import.");
          }
        }
        if (!active) return;
        setImportNotice(notices.join(" "));
        sync.saved = lists;
        setWatchlists(lists);
        const rows = result.results;
        setWatched(sortHistory(rows.filter(row => row.watched).map(row => ({ ...row.movie, watchedAt: row.watchedAt }))));
        setRatings(Object.fromEntries(rows.filter(row => row.rating != null).map(row =>
          [String(row.id), { movie: row.movie, rating: row.rating, updatedAt: row.updatedAt }])));
        setActivityReady(true);
      } catch (error) {
        if (active) setLoadError(error.message || "Your movie activity could not be loaded.");
      }
    })();
    const warn = event => {
      if (sync.lists.pending() || sync.activity.pending()) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      active = false;
      sync.lists.close();
      sync.activity.close();
      writer.current = null;
      window.removeEventListener("beforeunload", warn);
    };
  }, [authReady, signedIn, authUser?.id, activityRetry]);

  useEffect(() => {
    document.documentElement.dataset.reduceMotion = String(preferences.reduceMotion);
  }, [preferences.reduceMotion]);

  useEffect(() => {
    ensureFontLoaded(appearance.font);
    const root = document.documentElement;
    const tokens = computeSurfaceTokens(appearance);
    root.dataset.theme = appearance.theme;
    root.style.setProperty("--accent", appearance.accent);
    root.style.setProperty("--page-bg", appearance.background);
    root.style.setProperty("--panel-bg", appearance.surface);
    root.style.setProperty("--font-ui", FONT_OPTIONS.find((font) => font[0] === appearance.font)?.[2] || FONT_OPTIONS[0][2]);
    root.style.setProperty("--ink", tokens.ink);
    root.style.setProperty("--panel-ink", tokens.panelInk);
    root.style.setProperty("--panel-muted", tokens.panelMuted);
    root.style.setProperty("--raised-ink", tokens.raisedInk);
    root.style.setProperty("--raised-muted", tokens.raisedMuted);
    root.style.setProperty("--muted", tokens.muted);
    root.style.setProperty("--line", tokens.line);
    root.style.setProperty("--line-strong", tokens.lineStrong);
    root.style.setProperty("--raised", tokens.raised);
    root.style.setProperty("--rating", tokens.rating);
    root.style.setProperty("--accent-ink", tokens.accentInk);
    root.style.colorScheme = tokens.isLightSurface ? "light" : "dark";
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) themeColorMeta.setAttribute("content", appearance.background);
  }, [appearance]);

  const canEdit = authReady && (!signedIn || activityReady);
  const changeLists = useCallback(next => {
    if (!canEdit || closingRef.current || (signedIn && !writer.current)) return false;
    try { checkCapacity(next); } catch (error) { setImportNotice(error.message); return false; }
    const base = watchlistsRef.current;
    watchlistsRef.current = next;
    setWatchlists(next);
    const sync = writer.current;
    if (sync) sync.lists.add(async () => {
      const send = remote => saveWatchlists(rebaseLists(base, next, remote), authUser.id);
      try {
        sync.saved = await send(sync.saved);
      } catch (error) {
        if (error.status !== 409 || sync !== writer.current) throw error;
        const remote = await getWatchlists();
        if (sync !== writer.current) return;
        sync.saved = await send(remote);
      }
      if (sync === writer.current && watchlistsRef.current === next) {
        watchlistsRef.current = sync.saved;
        setWatchlists(sync.saved);
      }
    });
    return true;
  }, [canEdit, signedIn, authUser?.id]);

  const setWatchlistMovie = useCallback((movie, listId, present) => {
    const current = watchlistsRef.current;
    return changeLists(setListMovie(current, listId || current.lastListId, activityMovie(movie), present));
  }, [changeLists]);
  const chooseWatchlist = useCallback(id => {
    const current = watchlistsRef.current;
    if (current.lists.some(list => list.id === id)) changeLists({ ...current, lastListId: id });
  }, [changeLists]);
  const createWatchlist = useCallback((rawName, movie) => {
    const name = rawName.trim();
    const current = watchlistsRef.current;
    if (!name || name.length > 60 || current.lists.length >= 50 || current.lists.some(list => list.name.toLowerCase() === name.toLowerCase())) return false;
    const id = globalThis.crypto?.randomUUID?.() || "list-" + Date.now();
    return changeLists({ lists: [...current.lists, { id, name, movies: movie ? [activityMovie(movie)] : [] }], lastListId: id });
  }, [changeLists]);
  const sendEdits = useCallback(items => {
    const sync = writer.current;
    if (!sync) return;
    for (let i = 0; i < items.length; i += 100) {
      const batch = items.slice(i, i + 100);
      sync.activity.add(() => saveMovieActivity(batch, true, authUser.id));
    }
  }, [authUser?.id]);
  const toggleWatched = useCallback(movie => {
    if (!canEdit || closingRef.current) return;
    const previous = watchedRef.current.find(item => String(item.id) === String(movie.id));
    const watchedAt = previous ? null : Date.now();
    const card = activityMovie(movie);
    watchedRef.current = previous ? watchedRef.current.filter(item => item !== previous)
      : [{ ...card, watchedAt }, ...watchedRef.current];
    setWatched(watchedRef.current);
    sendEdits([{ id: movie.id, movie: card, watched: !previous, watchedAt,
      before: { watched: Boolean(previous), watchedAt: previous?.watchedAt ?? null } }]);
  }, [canEdit, sendEdits]);
  const clearHistory = useCallback(() => {
    if (!canEdit || closingRef.current) return;
    sendEdits(watchedRef.current.map(movie => ({ id: movie.id, watched: false, watchedAt: null,
      before: { watched: true, watchedAt: movie.watchedAt ?? null } })));
    watchedRef.current = [];
    setWatched([]);
  }, [canEdit, sendEdits]);
  const saveRating = useCallback((movie, rating) => {
    if (!signedIn || !canEdit || closingRef.current) return;
    const next = { ...ratingsRef.current };
    const before = { rating: next[movie.id]?.rating ?? null };
    if (rating) next[movie.id] = { movie, rating, updatedAt: Date.now() };
    else delete next[movie.id];
    ratingsRef.current = next;
    setRatings(next);
    sendEdits([{ id: movie.id, movie: activityMovie(movie), rating, before }]);
  }, [signedIn, canEdit, sendEdits]);
  const updateAppearance = useCallback((patch) => {
    if (typeof patch.accent === "string" && isValidHexColor(patch.accent)) {
      setAccentHistory((current) => [patch.accent.toLowerCase(), ...current.filter((color) => color.toLowerCase() !== patch.accent.toLowerCase())].slice(0, 5));
    }
    setAppearance((current) => normalizeAppearance({ ...current, ...patch }));
  }, []);
  const updatePreferences = useCallback((patch) => {
    setPreferences((current) => normalizePreferences({ ...current, ...patch }));
  }, []);
  const combineGuestLists = useCallback(() => {
    if (!writer.current || writer.current.lists.pending() || writer.current.activity.pending()) return;
    combineGuest.current = true;
    setActivityReady(false);
    setActivityRetry(value => value + 1);
  }, []);
  const retryActivitySync = useCallback(() => {
    if (loadError) setActivityRetry(current => current + 1);
    else {
      void writer.current?.lists.flush();
      void writer.current?.activity.flush();
    }
  }, [loadError]);
  const acceptAuthSession = useCallback((user) => {
    setSessionError("");
    setAuthReady(true);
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
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    setLogoutError("");
    const sync = writer.current;
    let timer;
    try {
      if (sync) {
        const saved = await Promise.race([
          Promise.all([sync.lists.flush(), sync.activity.flush()]).then(results => results.every(Boolean)),
          new Promise(resolve => { timer = setTimeout(() => resolve(false), 5000); }),
        ]);
        if (!saved && !window.confirm("Some edits aren’t confirmed. Log out anyway and discard pending edits? Cancel to stay and retry.")) return;
      }
      setMovieActivityAccount(null);
      await signOutFromAccount();
      setSignedIn(false);
      setAuthUser(null);
      setActivityReady(false);
      setGuestDeferred(false);
      combineGuest.current = false;
      setWatchlists(guestLists());
      setWatched(readGuestWatched());
      setRatings({});
      setProfile(null);
      setLoadError("");
      setListStatus("");
      setActivityStatus("");
      setImportNotice("");
      removeKey("movezen-profile");
      removeKey("movezen-profile-guest");
    } catch {
      setMovieActivityAccount(authUser?.id);
      setLogoutError("Logout failed. Please try again.");
    } finally {
      clearTimeout(timer);
      closingRef.current = false;
      setClosing(false);
    }
  }, [authUser?.id]);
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
      activityReady: activityReady && !closing,
      activityStatus, listStatus, sessionError, importNotice, logoutError,
      guestDeferred, combineGuestLists,
      dismissNotice: () => { setGuestDeferred(false); setImportNotice(""); setLogoutError(""); },
      retrySession: () => setSessionAttempt(n => n + 1),
      continueAsGuest: () => { setSessionError(""); setAuthReady(true); },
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
    [guestDeferred, combineGuestLists, activityStatus, listStatus, sessionError, importNotice, logoutError, closing, watchlist, watchlists, watched, ratings, profile, signedIn, authUser, authReady, activityReady, activityError, appearance, accentHistory, preferences, setWatchlistMovie, chooseWatchlist, createWatchlist, toggleWatched, clearHistory, saveRating, updateAppearance, updatePreferences, acceptAuthSession, saveProfile, signOut, retryActivitySync],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error("useApp must be used inside AppProvider");
  return context;
}
