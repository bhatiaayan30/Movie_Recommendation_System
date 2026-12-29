import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { ArrowLeft, ArrowRight, Clapperboard, Eye, EyeOff, LockKeyhole, Mail, Sparkles } from "lucide-react";
import { signInWithEmail, signInWithGoogleAccessToken, signUpWithEmail } from "../api/auth";
import MovzenLogo from "../components/MovzenLogo";
import { useApp } from "../context/AppContext";
import usePageMeta from "../hooks/usePageMeta";
import {
  getGoogleClientState,
  googleTokenRequester,
  loadGoogleOAuthScript,
  normalizeGoogleClientId,
} from "../utils/googleAuth";

const RAW_GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";
const GOOGLE_CLIENT_STATE = getGoogleClientState(RAW_GOOGLE_CLIENT_ID);
const GOOGLE_CLIENT_ID = normalizeGoogleClientId(RAW_GOOGLE_CLIENT_ID);
const SPECIAL_CHARACTER_PATTERN = /[^\p{L}\p{N}\s]/u;

function PasswordField({ id, label, value, onChange, visible, onToggle, autoComplete, placeholder, showVisibility = true }) {
  return <label htmlFor={id}>{label}<span className="auth-input-wrap"><LockKeyhole size={15} /><input id={id} name={id === "auth-confirm-password" ? "confirmPassword" : "password"} type={visible ? "text" : "password"} autoComplete={autoComplete} placeholder={placeholder} value={value} onChange={onChange} required minLength={8} maxLength={128} />{showVisibility && <button className="password-visibility" type="button" onClick={onToggle} aria-label={visible ? "Hide " + label.toLowerCase() : "Show " + label.toLowerCase()} aria-pressed={visible} aria-controls={id}>{visible ? <EyeOff size={15} /> : <Eye size={15} />}</button>}</span></label>;
}

function GoogleMark() {
  return <svg className="google-mark" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="#4285F4" d="M23.49 12.27c0-.78-.07-1.53-.2-2.27H12v4.51h6.44c-.28 1.45-1.12 2.68-2.39 3.51v2.93h3.87c2.27-2.09 3.57-5.17 3.57-8.68z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.93l-3.87-2.93c-1.08.72-2.46 1.15-4.06 1.15-3.12 0-5.76-2.1-6.7-4.92H1.31v3.02C3.27 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.3 14.37a7.2 7.2 0 0 1 0-4.74V6.61H1.31a12 12 0 0 0 0 10.78l3.99-3.02z"/><path fill="#EA4335" d="M12 4.77c1.77 0 3.36.61 4.61 1.81l3.45-3.45C17.95 1.17 15.24 0 12 0 7.31 0 3.27 2.7 1.31 6.61L5.3 9.63c.94-2.82 3.58-4.86 6.7-4.86z"/></svg>;
}

function getReturnPath(search) {
  const next = new URLSearchParams(search).get("next");
  return next?.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export default function AuthPage({ mode = "signin" }) {
  const isSignup = mode === "signup";
  const { acceptAuthSession } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const mountedRef = useRef(true);
  const busyRef = useRef(false);
  const [showPassword, setShowPassword] = useState(false);
  const [passwordValue, setPasswordValue] = useState("");
  const [confirmPasswordValue, setConfirmPasswordValue] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleState, setGoogleState] = useState(GOOGLE_CLIENT_ID ? "loading" : GOOGLE_CLIENT_STATE);
  const [googleRetry, setGoogleRetry] = useState(0);
  const passwordRules = [
    { label: "At least 8 characters", passed: Array.from(passwordValue).length >= 8 },
    { label: "One uppercase letter", passed: /\p{Lu}/u.test(passwordValue) },
    { label: "One special symbol", passed: SPECIAL_CHARACTER_PATTERN.test(passwordValue) },
  ];

  usePageMeta({
    title: (isSignup ? "Create your account" : "Sign in") + " | Movzen",
    description: isSignup
      ? "Create a Movzen account to save your watchlists, ratings, and viewing history across visits."
      : "Sign in to your Movzen account to access your watchlists, ratings, and personalized movie picks.",
    noIndex: true,
  });

  useEffect(() => {
    setMessage("");
    setPasswordValue("");
    setConfirmPasswordValue("");
    setShowPassword(false);
  }, [mode]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      googleTokenRequester.cancel();
    };
  }, []);

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return undefined;
    let active = true;
    setGoogleState("loading");
    loadGoogleOAuthScript()
      .then((oauth2Api) => {
        if (!active) return;
        googleTokenRequester.prepare(oauth2Api, GOOGLE_CLIENT_ID);
        setGoogleState("ready");
      })
      .catch(() => {
        if (active) setGoogleState("load-error");
      });

    return () => {
      active = false;
    };
  }, [googleRetry]);

  const handleGoogleClick = () => {
    if (!GOOGLE_CLIENT_ID || busyRef.current || googleState !== "ready") return;
    busyRef.current = true;
    setBusy(true);
    setGoogleBusy(true);
    setMessage("");

    googleTokenRequester.request({
      onToken: async (accessToken) => {
        try {
          const result = await signInWithGoogleAccessToken(accessToken);
          if (!mountedRef.current) return;
          acceptAuthSession(result.user);
          navigate(getReturnPath(location.search), { replace: true });
        } catch (error) {
          if (mountedRef.current) setMessage(error.message || "Google sign-in failed. Please try again.");
        } finally {
          busyRef.current = false;
          if (mountedRef.current) {
            setBusy(false);
            setGoogleBusy(false);
          }
        }
      },
      onCancel: () => {
        busyRef.current = false;
        if (mountedRef.current) {
          setBusy(false);
          setGoogleBusy(false);
        }
      },
      onError: (error) => {
        busyRef.current = false;
        if (mountedRef.current) {
          setMessage(error.message || "Google sign-in failed. Please try again.");
          setBusy(false);
          setGoogleBusy(false);
        }
      },
    });
  };

  const submitEmail = async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (isSignup && !passwordRules.every((rule) => rule.passed)) {
      setMessage("Choose a password that meets all the requirements shown below.");
      return;
    }
    if (isSignup && data.get("password") !== data.get("confirmPassword")) {
      setMessage("Those passwords do not match yet.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = isSignup
        ? await signUpWithEmail(data.get("name"), data.get("email"), data.get("password"))
        : await signInWithEmail(data.get("email"), data.get("password"));
      acceptAuthSession(result.user);
      navigate(getReturnPath(location.search), { replace: true });
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  return <main id="main-content" className="auth-page">
    <section className="auth-story-panel">
      <Link className="brand auth-brand" to="/" aria-label="Movzen home"><MovzenLogo /><span>movzen<span className="brand-period">.</span></span></Link>
      <div className="auth-story-copy"><span className="auth-story-icon"><Clapperboard size={20} /></span><p className="eyebrow">GOOD STORIES. YOUR KIND OF NIGHT.</p><p className="auth-story-heading">Pick up right<br /><em>where you left off.</em></p><p>Save the films you love, keep your watchlist close, and make every visit feel like yours.</p></div>
      <div className="auth-film-strip" aria-hidden="true"><span /><span /><span /><span /><span /><span /><span /><span /></div>
      <span className="auth-story-caption"><Sparkles size={13} /> Your next favorite is waiting.</span>
    </section>

    <section className="auth-form-panel">
      <Link className="auth-back-link" to="/"><ArrowLeft size={14} /> Back to Movzen</Link>
      <div className="auth-form-card">
        <div className="auth-mobile-top">
          <div className="auth-mobile-brand"><Link className="brand" to="/"><MovzenLogo /><span>movzen<span className="brand-period">.</span></span></Link></div>
          <Link className="auth-mobile-back" to="/"><ArrowLeft size={14} /> Home</Link>
        </div>
        <p className="eyebrow">{isSignup ? "JOIN THE MOVZEN CLUB" : "GOOD TO SEE YOU AGAIN"}</p>
        <h1>{isSignup ? "Create your account." : "Welcome back."}</h1>
        <p className="auth-intro">{isSignup ? "Your watchlist and favorite stories, all in one place." : "Sign in to get back to your personal movie space."}</p>

        <button className="google-auth-btn" type="button" onClick={handleGoogleClick} disabled={!GOOGLE_CLIENT_ID || busy || googleState !== "ready"}>
          <GoogleMark />
          <span>{googleBusy ? "Connecting to Google…" : "Continue with Google"}</span>
        </button>
        {!GOOGLE_CLIENT_ID && (GOOGLE_CLIENT_STATE === "placeholder" || GOOGLE_CLIENT_STATE === "invalid") && <p className="auth-message" role="status">Google sign-in is not configured with a valid Web OAuth Client ID yet.</p>}
        {GOOGLE_CLIENT_ID && googleState === "load-error" && <p className="auth-message" role="status">Google’s sign-in service did not load. Check your connection or browser shields/ad blocker, then <button className="auth-text-button" type="button" onClick={() => setGoogleRetry((count) => count + 1)}>try again</button>.</p>}
        <div className="auth-divider"><span>or continue with email</span></div>

        <form className="auth-form" onSubmit={submitEmail}>
          {isSignup && <label htmlFor="auth-name">Your name<input id="auth-name" name="name" type="text" autoComplete="name" placeholder="How should we call you?" required maxLength={150} /></label>}
          <label htmlFor="auth-email">Email address<span className="auth-input-wrap"><Mail size={15} /><input id="auth-email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required maxLength={254} /></span></label>
          <PasswordField id="auth-password" label="Password" value={passwordValue} onChange={(event) => setPasswordValue(event.target.value)} visible={showPassword} onToggle={() => setShowPassword((visible) => !visible)} autoComplete={isSignup ? "new-password" : "current-password"} placeholder={isSignup ? "Create a strong password" : "Enter your password"} />
          {isSignup && <>
            <ul className="password-requirements" aria-label="Password requirements" aria-live="polite">{passwordRules.map((rule) => <li className={rule.passed ? "password-rule is-met" : "password-rule"} key={rule.label}><span aria-hidden="true">{rule.passed ? "✓" : "○"}</span>{rule.label}</li>)}</ul>
            <PasswordField id="auth-confirm-password" label="Confirm password" value={confirmPasswordValue} onChange={(event) => setConfirmPasswordValue(event.target.value)} visible={false} autoComplete="new-password" placeholder="Enter the same password again" showVisibility={false} />
            {confirmPasswordValue && <p className={confirmPasswordValue === passwordValue ? "password-match is-matched" : "password-match"} role="status">{confirmPasswordValue === passwordValue ? "Passwords match." : "Passwords do not match yet."}</p>}
          </>}
          {!isSignup && <div className="auth-form-meta"><button className="auth-text-button" type="button" onClick={() => setMessage("Password recovery is not set up yet. Contact the site owner for help.")}>Forgot password?</button></div>}
          <button className="button button-primary auth-submit" type="submit" disabled={busy}>{busy && !googleBusy ? "Please wait…" : isSignup ? "Create account" : "Sign in with email"}<ArrowRight size={15} /></button>
        </form>
        {message && <p className="auth-message" role="alert">{message}</p>}
        <p className="auth-switch">{isSignup ? "Already have an account?" : "New to Movzen?"} <Link to={(isSignup ? "/signin" : "/signup") + location.search}>{isSignup ? "Sign in" : "Create account"}</Link></p>
        <p className="auth-integration-note">
          Your password is sent securely to Movzen and stored only as a Django password hash. By continuing, you agree to our <Link className="inline-legal-link" to="/terms">Terms of Use</Link> and <Link className="inline-legal-link" to="/privacy">Privacy Policy</Link>.
        </p>
      </div>
    </section>
  </main>;
}
