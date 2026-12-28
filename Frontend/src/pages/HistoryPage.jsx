import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ArrowRight, Clock3, Trash2 } from "lucide-react";
import { useApp } from "../context/AppContext";
import MovieGrid, { EmptyState } from "../components/MovieGrid";
import usePageMeta from "../hooks/usePageMeta";

export default function HistoryPage() {
  const { watched, signedIn, clearHistory } = useApp();
  const [confirmClear, setConfirmClear] = useState(false);
  const dialogRef = useRef(null);
  const triggerRef = useRef(null);

  usePageMeta({
    title: "History | Movzen",
    description: "Review and manage the films you have marked as watched on Movzen.",
    noIndex: true,
  });
  useEffect(() => {
    if (!confirmClear) return undefined;
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    const focusables = () => Array.from(dialog?.querySelectorAll('button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])') || []);
    (focusables()[0] || dialog)?.focus();

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setConfirmClear(false);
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
      (previousFocus instanceof HTMLElement ? previousFocus : triggerRef.current)?.focus?.();
    };
  }, [confirmClear]);

  const handleClear = () => {
    clearHistory();
    setConfirmClear(false);
  };

  return <main id="main-content" className="page-main history-page">
    <section className="page-heading compact-heading">
      <p className="eyebrow"><Clock3 size={14} /> YOUR MOVIE HISTORY</p>
      <h1>Every story<br /><em>you’ve spent time in.</em></h1>
      <p>Pick up where you left off and revisit the films you marked watched.</p>
    </section>
    <section className="content-section history-content" aria-label="Watched movie history">
      <div className="history-toolbar">
        <div><p className="eyebrow">RECENTLY WATCHED</p><h2>History <span className="count-badge">{watched.length}</span></h2></div>
        {watched.length > 0 && <button ref={triggerRef} className="quiet-button history-clear-button" type="button" onClick={() => setConfirmClear(true)}><Trash2 size={14} />Clear history</button>}
      </div>
      {watched.length ? <MovieGrid movies={watched} /> : <div className="empty-watchlist"><EmptyState title="Your history is still a blank reel" copy={signedIn ? "Mark a film as watched from its details page and it’ll be saved to your Movzen account." : "Mark a film as watched from its details page and it’ll be saved here on this device."} /><Link className="button button-primary" to="/movies">Browse movies <ArrowRight size={15} /></Link></div>}
    </section>
    {confirmClear && <div className="history-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setConfirmClear(false); }}>
      <section ref={dialogRef} className="history-clear-dialog" role="alertdialog" aria-modal="true" aria-labelledby="clear-history-title" aria-describedby="clear-history-copy" tabIndex={-1}>
        <span className="history-dialog-icon"><Trash2 size={18} /></span>
        <p className="eyebrow">CLEAR WATCH HISTORY</p>
        <h2 id="clear-history-title">Clear this history?</h2>
        <p id="clear-history-copy">{signedIn ? "Your watched movie list will be removed from your Movzen account and this device. Your watchlists and ratings will stay as they are." : "Your watched movie list will be removed from this device. Your watchlists will stay as they are."}</p>
        <div><button className="quiet-button" type="button" onClick={() => setConfirmClear(false)}>Keep history</button><button className="button button-primary" type="button" onClick={handleClear}>Clear history</button></div>
      </section>
    </div>}
  </main>;
}
