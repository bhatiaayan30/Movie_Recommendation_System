import { Link } from "react-router";
import { ShieldCheck } from "lucide-react";
import usePageMeta from "../hooks/usePageMeta";

export default function PrivacyPage() {
  usePageMeta({
    title: "Privacy Policy | Movzen",
    description: "Understand what information Movzen stores on your device and in your account, what third-party services are used, and how to control your data.",
    canonicalPath: "/privacy",
    type: "website",
  });

  return (
    <main id="main-content" className="page-main info-page">
      <section className="page-heading compact-heading">
        <p className="eyebrow"><ShieldCheck size={14} /> PRIVACY POLICY</p>
        <h1>Plain-English<br /><em>privacy practices.</em></h1>
        <p>Last updated: December 2026. Here is exactly what Movzen stores, why it exists, and how you stay in control.</p>
      </section>

      <article className="profile-panel legal-doc">
        <section>
          <h2>1. Browsing as a guest</h2>
          <p>
            You can browse Movzen without an account. In guest mode, your watchlists, watched history, recent searches, streaming region preference, and theme settings are stored locally in your browser&rsquo;s <code>localStorage</code>. They are not uploaded to a Movzen account until you sign in.
          </p>
        </section>

        <section>
          <h2>2. Signed-in accounts</h2>
          <p>
            If you create an account with email and password, Movzen stores your name, email address, optional phone number, a securely hashed password (never plaintext), and your synced watchlists, watch history, and movie ratings. Session authentication uses HTTP cookies with CSRF protection.
          </p>
          <p>
            If you choose <strong>Continue with Google</strong>, Movzen verifies your Google access token server-side and uses only your verified email address, display name, and Google account identifier to sign you in. Movzen never reads your Gmail, contacts, Drive, or other Google account data.
          </p>
          <p>
            In the current release, profile photos selected on the Profile page are resized in your browser and saved only on that device.
          </p>
        </section>

        <section>
          <h2>3. Payments &amp; advertising</h2>
          <p>
            Movzen does not run third-party advertising networks and does not collect, process, or store credit card or payment instrument details. Plan tiers displayed on the Payments page are previews while billing integration is not yet connected.
          </p>
        </section>

        <section>
          <h2>4. External services</h2>
          <p>When you use certain features, your browser communicates with these third-party services:</p>
          <ul>
            <li><strong>TMDB (The Movie Database)</strong> — delivers movie and TV metadata, ratings, cast details, and poster/backdrop imagery.</li>
            <li><strong>Google Identity Services &amp; Google Fonts</strong> — loads sign-in only when you visit the authentication page and web fonts for typography.</li>
            <li><strong>Flag CDN</strong> — loads country flag thumbnails inside the region selector without referrer information.</li>
            <li><strong>YouTube (privacy-enhanced mode)</strong> — loads embedded trailers from <code>youtube-nocookie.com</code> only after you click Watch trailer.</li>
          </ul>
        </section>

        <section>
          <h2>5. Your controls</h2>
          <p>
            You can clear your watch history from the <Link to="/history">History</Link> page, remove saved titles from your <Link to="/watchlist">Watchlist</Link>, clear recent searches inside the search bar, update your details on your <Link to="/profile">Profile</Link>, remove any saved photo, or sign out at any time from the account menu. Clearing your browser&rsquo;s site storage removes all guest-side local data.
          </p>
        </section>

        <section>
          <h2>6. Changes to this policy</h2>
          <p>
            If Movzen connects new services—such as live billing, email recovery, or server-side photo storage—this page will be updated before those features collect additional data. Review our <Link to="/terms">Terms of Use</Link> for usage guidelines.
          </p>
        </section>
      </article>
    </main>
  );
}
