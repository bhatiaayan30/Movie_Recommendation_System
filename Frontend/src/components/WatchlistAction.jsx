import { useEffect, useId, useRef, useState } from "react";
import { BookmarkPlus, Check, ChevronDown, Heart, Plus } from "lucide-react";
import { useApp } from "../context/AppContext";

export default function WatchlistAction({ movie, compact = false, onRemove }) {
  const { watchlists, setWatchlistMovie, chooseWatchlist, createWatchlist, authReady, signedIn, activityReady } = useApp();
  const listInputId = useId();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const root = useRef(null);
  const input = useRef(null);
  const last = watchlists.lists.find((list) => list.id === watchlists.lastListId) || watchlists.lists[0];
  const contains = (list) => list.movies.some((item) => String(item.id) === String(movie.id));
  const saved = contains(last);
  const disabled = !authReady || (signedIn && !activityReady);
  const title = movie.title || movie.name || "this film";

  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => { if (!root.current?.contains(event.target)) setOpen(false); };
    const escape = (event) => { if (event.key === "Escape") { setOpen(false); root.current?.querySelector("button")?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  useEffect(() => { if (creating && open) input.current?.focus(); }, [creating, open]);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const primary = () => {
    if (onRemove) { onRemove(movie); return; }
    if (saved) { setOpen(true); setCreating(false); return; }
    setWatchlistMovie(movie, last.id, true);
    setNotice(`Added to ${last.name}`);
  };
  const selectList = (list) => {
    if (contains(list)) {
      chooseWatchlist(list.id);
      setNotice(`Selected ${list.name}`);
    } else {
      setWatchlistMovie(movie, list.id, true);
      setNotice(`Added to ${list.name}`);
    }
    setOpen(false);
  };
  const create = (event) => {
    event.preventDefault();
    if (!createWatchlist(name, movie)) { setError("Enter a unique name of up to 60 characters. You can have up to 50 lists."); return; }
    setNotice(`Added to ${name.trim()}`);
    setName(""); setError(""); setCreating(false); setOpen(false);
  };

  return <div ref={root} className={compact ? "watchlist-action compact-action" : "watchlist-action"}>
    <div className="watchlist-action-buttons">
      <button type="button" className={compact ? (saved ? "quick-save saved" : "quick-save") : "button button-primary"} onClick={primary} disabled={disabled}
        aria-label={compact ? (onRemove ? `Remove ${title} from this watchlist` : saved ? `Manage ${title} in ${last.name}` : `Add ${title} to ${last.name}`) : undefined}
        title={onRemove ? "Remove from watchlist" : saved ? `In ${last.name}` : `Add to ${last.name}`}>
        {compact ? <Heart size={17} fill={saved || onRemove ? "currentColor" : "none"} /> : <>{saved ? <Check size={16} /> : <BookmarkPlus size={16} />}{saved ? "In " + last.name : "Add to watchlist"}</>}
      </button>
      {!onRemove && <button type="button" className={compact ? "watchlist-options-trigger" : "button button-glass watchlist-options-trigger"} disabled={disabled} onClick={() => { setOpen(!open); setCreating(false); setError(""); }} aria-label="Choose or create a watchlist" aria-expanded={open} title="Choose or create a watchlist"><ChevronDown size={16} />{!compact && "Lists"}</button>}
    </div>
    {notice && <span className="watchlist-notice" role="status">{notice}</span>}
    {open && <div className="watchlist-menu" aria-label="Choose a watchlist">
      <p>Save to watchlist</p>
      {watchlists.lists.map((list) => <button type="button" className="watchlist-menu-item" key={list.id} onClick={() => selectList(list)}><span>{list.name}</span>{contains(list) && <Check size={15} />}</button>)}
      {creating ? <form className="watchlist-create" onSubmit={create}>
        <label htmlFor={listInputId}>New watchlist name</label>
        <input ref={input} id={listInputId} value={name} onChange={(event) => { setName(event.target.value); setError(""); }} maxLength={60} required />
        {error && <small role="alert">{error}</small>}
        <button type="submit" className="button button-primary">Create and add</button>
      </form> : <button type="button" className="watchlist-menu-item create-list-trigger" onClick={() => setCreating(true)}><Plus size={15} /> Create watchlist</button>}
    </div>}
  </div>;
}
