import { Link } from "react-router";
import { FileText } from "lucide-react";
import usePageMeta from "../hooks/usePageMeta";

export default function TermsPage() {
  usePageMeta({
    title: "Terms of Use | Movzen",
    description: "Read the straightforward terms governing your use of Movzen for movie discovery, watchlists, and personal ratings.",
    canonicalPath: "/terms",
    type: "website",
  });

  return (
    <main id="main-content" className="page-main info-page">
      <section className="page-heading compact-heading">
        <p className="eyebrow"><FileText size={14} /> TERMS OF USE</p>
        <h1>Clear terms for<br /><em>using Movzen.</em></h1>
        <p>Last updated: December 2026. Straightforward rules to keep Movzen reliable, respectful, and transparent.</p>
      </section>

      <article className="profile-panel legal-doc">
        <section>
          <h2>1. What Movzen provides</h2>
          <p>
            Movzen is a movie and TV series discovery platform, watchlist organizer, and recommendation guide. Movzen does <strong>not</strong> host, sell, rent, or stream full-length films or television episodes. Streaming provider listings link or refer to third-party services whose availability varies by region.
          </p>
        </section>

        <section>
          <h2>2. Accounts &amp; security</h2>
          <p>
            You are responsible for keeping your sign-in credentials secure and providing accurate account details. Please notify the site owner if you suspect unauthorized access to your account. Admin tools are restricted strictly to authorized accounts.
          </p>
        </section>

        <section>
          <h2>3. Acceptable use</h2>
          <p>When using Movzen, you agree not to:</p>
          <ul>
            <li>Attempt to bypass authentication, authorization, CSRF protections, or rate limits.</li>
            <li>Abuse, scrape, or overload the Movzen API or upstream metadata providers.</li>
            <li>Upload unlawful, malicious, or misleading content into profile or watchlist fields.</li>
          </ul>
        </section>

        <section>
          <h2>4. Third-party data &amp; trademarks</h2>
          <p>
            Movie and series metadata, posters, backdrops, cast credits, and viewer scores are provided through The Movie Database (TMDB) API. All third-party titles, trademarks, logos, and trailer embeds remain the property of their respective owners. This product uses the TMDB API but is not endorsed or certified by TMDB.
          </p>
        </section>

        <section>
          <h2>5. Plan previews &amp; availability</h2>
          <p>
            Monthly plan tiers shown on the <Link to="/payments">Payments</Link> page are previews only and do not create a billing obligation. Movzen is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis without warranties of uninterrupted access or absolute completeness of catalog data.
          </p>
        </section>

        <section>
          <h2>6. Privacy &amp; updates</h2>
          <p>
            Your use of Movzen is also covered by our <Link to="/privacy">Privacy Policy</Link>. We may update these terms as new features launch; continued use of Movzen after updates indicates acceptance of the revised terms.
          </p>
        </section>
      </article>
    </main>
  );
}
