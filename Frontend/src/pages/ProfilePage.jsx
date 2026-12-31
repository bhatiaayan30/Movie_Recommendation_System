import { useEffect, useMemo, useState } from "react";
import { Camera, Check, UserRound } from "lucide-react";
import { Link } from "react-router";
import MovieGrid, { EmptyState } from "../components/MovieGrid";
import { useApp } from "../context/AppContext";
import usePageMeta from "../hooks/usePageMeta";
import { getUserInitial } from "../utils/user";

const MAX_AVATAR_PX = 256;

function compressAvatar(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, MAX_AVATAR_PX / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas unavailable");
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/webp", 0.82);
        resolve(dataUrl.startsWith("data:image/webp") ? dataUrl : canvas.toDataURL("image/jpeg", 0.82));
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("That photo couldn’t be opened. Please try another."));
    };
    img.src = objectUrl;
  });
}

export default function ProfilePage() {
  const { profile, signedIn, authReady, authUser, saveProfile, signOut, ratings, watched } = useApp();
  const [form, setForm] = useState({ name: profile?.name || "", phone: profile?.phone || "", email: profile?.email || "" });
  const [photo, setPhoto] = useState(profile?.photo || "");
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState("success");
  const [saving, setSaving] = useState(false);
  usePageMeta({
    title: "Your profile | Movzen",
    description: "Update your Movzen account profile and review your ratings and watch history.",
    noIndex: true,
  });
  useEffect(() => {
    if (!profile) {
      setForm({ name: "", phone: "", email: "" });
      setPhoto("");
      return;
    }
    setForm({ name: profile.name || "", phone: profile.phone || "", email: profile.email || "" });
    setPhoto(profile.photo || "");
  }, [profile?.name, profile?.phone, profile?.email, profile?.photo, profile]);
  const update = (event) => {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
    setMessage("");
  };
  const choosePhoto = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setMessageType("error");
      setMessage("Choose a JPG, PNG, or WebP photo under 2 MB.");
      event.target.value = "";
      return;
    }
    try {
      const compressed = await compressAvatar(file);
      setPhoto(compressed);
      setMessage("");
    } catch {
      setMessageType("error");
      setMessage("That photo couldn’t be opened. Please try another.");
    }
  };
  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    try {
      await saveProfile({ ...form, photo });
      setMessageType("success");
      setMessage(signedIn ? "Your Movzen account profile is saved." : "Your Movzen profile is saved on this device.");
    } catch (error) {
      setMessageType("error");
      setMessage(error.message || "Your profile could not be saved. Please try again.");
    } finally {
      setSaving(false);
    }
  };
  const ratedMovies = useMemo(() => Object.values(ratings).map((item) => item.movie), [ratings]);
  const displayName = profile?.name || "Your profile";
  const userInitial = signedIn ? getUserInitial(profile?.name || authUser?.name, profile?.email || authUser?.email) : "";
  const showUserInitial = signedIn && !photo && Boolean(userInitial);

  return <main id="main-content" className="page-main profile-page">
    <section className="page-heading compact-heading"><p className="eyebrow"><UserRound size={14} /> YOUR ACCOUNT</p><h1>Your profile.<br /><em>Your movie life.</em></h1><p>Update the details attached to your Movzen profile and keep your movie history close.</p></section>
    <div className="profile-layout profile-edit-layout">
      <section className="profile-panel">
        <div className="panel-heading"><div><p className="eyebrow">YOUR ACCOUNT</p><h2>{signedIn ? displayName : "Set up your profile"}</h2></div><div className="profile-account-actions"><span className="profile-status">{signedIn ? (authUser?.isAdmin ? "ADMIN" : "SIGNED IN") : "GUEST"}</span>{signedIn && <button className="quiet-button profile-signout" type="button" onClick={signOut}>Log out</button>}</div></div>
        <form className="account-form" onSubmit={submit}>
          <div className="photo-row">
            <label className="photo-upload" htmlFor="account-photo"><span className={showUserInitial ? "photo-preview is-initial" : "photo-preview"}>{photo ? <img src={photo} alt="Your profile" decoding="async" /> : showUserInitial ? <span className="account-initial" aria-hidden="true">{userInitial}</span> : <UserRound size={22} />}</span><span><strong><Camera size={14} /> {photo ? "Change profile photo" : "Add a profile photo"}</strong><small>JPG, PNG, or WebP · resized locally</small></span><input id="account-photo" type="file" accept="image/png,image/jpeg,image/webp" onChange={choosePhoto} /></label>
            {photo && <button className="quiet-button photo-remove" type="button" onClick={() => { setPhoto(""); setMessage(""); }}>Remove photo</button>}
          </div>
          <label><span>Full name <em aria-hidden="true">*</em></span><input required name="name" autoComplete="name" maxLength={150} value={form.name} onChange={update} /></label>
          <label>Phone number<input name="phone" type="tel" autoComplete="tel" inputMode="tel" pattern="(?=(?:[^0-9]*[0-9]){7})[+0-9\(\) .\-]{7,20}" maxLength={20} title="Enter at least 7 digits, up to 20 characters including formatting." value={form.phone} onChange={update} aria-describedby="phone-help" /><small id="phone-help" aria-live="polite">{form.phone && form.phone.replace(/\D/g, "").length < 7 ? "Enter at least 7 digits." : "Optional · 7 or more digits, up to 20 characters."}</small></label>
          <label><span>Email address <em aria-hidden="true">*</em></span><input required name="email" type="email" autoComplete="email" maxLength={254} value={form.email} onChange={update} /></label>
          <button className="button button-primary" type="submit" disabled={!authReady || saving}><Check size={15} />{saving ? "Saving…" : "Save profile"}</button>
          {message && <p className={messageType === "error" ? "form-message is-error" : "form-message"} role={messageType === "error" ? "alert" : "status"}>{message}</p>}
        </form>
        <p className="privacy-note">{signedIn ? "Your name, email, and phone save to your Movzen account. Profile photos stay on this device in this preview." : "Guest profile details and photos stay on this device. Sign in to sync your profile with your Movzen account."}</p>
      </section>
    </div>
    <div className="profile-page-links">{authUser?.isAdmin && <Link to="/admin">Admin console</Link>}<Link to="/settings">Account settings</Link><Link to="/personalization">Personalization</Link></div>
    <section className="content-section history-section"><div className="section-heading"><div><p className="eyebrow">YOUR RATINGS</p><h2>Rated films <span className="count-badge">{ratedMovies.length}</span></h2></div></div>{ratedMovies.length ? <MovieGrid movies={ratedMovies} compact /> : <EmptyState title="Your rating history starts here" copy={signedIn ? "Open a movie and leave a rating to keep track of your favorites." : <><Link className="inline-legal-link" to="/signin?next=%2Fprofile">Sign in to rate films</Link> and see your ratings here.</>} />}</section>
    <section className="content-section history-section"><div className="section-heading"><div><p className="eyebrow">WATCH HISTORY</p><h2>Recently watched <span className="count-badge">{watched.length}</span></h2></div></div>{watched.length ? <MovieGrid movies={watched} compact /> : <EmptyState title="A fresh start" copy="Mark a film as watched from its details to build your history." />}</section>
  </main>;
}
