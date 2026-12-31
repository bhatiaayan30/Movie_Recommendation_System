import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Search, ShieldCheck, Users } from "lucide-react";
import { getAdminOverview, getAdminUsers, updateAdminUserTier } from "../api/auth";
import { useApp } from "../context/AppContext";
import usePageMeta from "../hooks/usePageMeta";

const TIER_LABELS = {
  free: "Free",
  plus: "Movzen Plus",
  gold: "Movzen Gold",
  premiere: "Movzen Premiere",
};

export default function AdminPage() {
  const { authUser } = useApp();
  const canManageTier = Boolean(authUser?.permissions?.includes("admin.users.manage_tier"));
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [tierFilter, setTierFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  usePageMeta({
    title: "Admin Console | Movzen",
    description: "Restricted Movzen administration console for authorized account and tier management.",
    noIndex: true,
  });

  const loadData = useCallback(async (search = query, role = roleFilter, tier = tierFilter, targetPage = page) => {
    setLoading(true);
    setError("");
    try {
      const [overviewPayload, usersPayload] = await Promise.all([
        overview ?? getAdminOverview(),
        getAdminUsers({ query: search, role, tier, page: targetPage, limit: 50 }),
      ]);
      setOverview(overviewPayload);
      setUsers(usersPayload.results || []);
      setTotalCount(Number(usersPayload.totalCount ?? usersPayload.count ?? 0));
      setHasMore(Boolean(usersPayload.hasMore));
      setPage(targetPage);
    } catch (err) {
      setError(err.message || "Could not load admin console data.");
    } finally {
      setLoading(false);
    }
  }, [query, roleFilter, tierFilter, page, overview]);

  useEffect(() => {
    loadData("", "", "", 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSearch = (event) => {
    event.preventDefault();
    loadData(query, roleFilter, tierFilter, 1);
  };

  const handleTierChange = async (userId, nextTier) => {
    setSavingId(userId);
    setMessage("");
    setError("");
    let updatedUser = null;
    try {
      const payload = await updateAdminUserTier(userId, nextTier);
      updatedUser = payload.user;
      setUsers((current) => current.map((user) => (user.id === userId ? updatedUser : user)));
      setMessage(`Updated ${updatedUser.email} to ${TIER_LABELS[nextTier] || nextTier}.`);
    } catch (err) {
      setError(err.message || "Could not update user tier.");
      setSavingId("");
      return;
    }
    try {
      setOverview(await getAdminOverview());
    } catch {
      setError("Tier saved, but summary statistics could not be refreshed.");
    } finally {
      setSavingId("");
    }
  };

  const stats = overview?.stats;
  const assignableTiers = overview?.assignableTiers || [];

  return (
    <main id="main-content" className="page-main admin-page">
      <section className="page-heading compact-heading">
        <p className="eyebrow"><ShieldCheck size={14} /> ADMIN AUTHORIZATION</p>
        <h1>Admin console.<br /><em>Read &amp; manage tiers.</em></h1>
        <p>Signed in as <strong>{authUser?.name || authUser?.email}</strong> with scoped permissions: read users and manage member tiers.</p>
      </section>

      {error && <p className="auth-message admin-error-banner" role="alert">{error}</p>}
      {message && <p className="form-message" role="status">{message}</p>}

      <section className="admin-stats-grid" aria-label="Account summary">
        <article className="profile-panel admin-stat-card">
          <p className="eyebrow"><Users size={13} /> TOTAL ACCOUNTS</p>
          <strong>{stats ? stats.totalUsers : "—"}</strong>
          <small>Stored in MongoDB</small>
        </article>
        <article className="profile-panel admin-stat-card">
          <p className="eyebrow"><ShieldCheck size={13} /> ADMINS</p>
          <strong>{stats ? stats.activeAdminRecords : "—"}</strong>
          <small>{stats ? `${stats.pendingAdminEmails?.length || 0} pending signup` : "Read & manage tier"}</small>
        </article>
        <article className="profile-panel admin-stat-card">
          <p className="eyebrow">MEMBERS</p>
          <strong>{stats ? stats.members : "—"}</strong>
          <small>Free &amp; paid tiers</small>
        </article>
        <article className="profile-panel admin-stat-card">
          <p className="eyebrow">ACTIVITY RECORDS</p>
          <strong>{stats ? stats.totalActivities : "—"}</strong>
          <small>{stats ? `${stats.totalWatchlists} watchlist collections` : "Synced activity"}</small>
        </article>
      </section>

      <section className="profile-panel admin-users-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">ACCOUNT DIRECTORY</p>
            <h2>Users &amp; tiers <span className="count-badge">{totalCount}</span></h2>
          </div>
          <button className="quiet-button" type="button" onClick={() => loadData(query, roleFilter, tierFilter, page)} disabled={loading}>
            <RefreshCw size={14} />{loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>

        <form className="admin-filters" onSubmit={handleSearch}>
          <label className="admin-search-input">
            <Search size={14} />
            <input
              type="search"
              aria-label="Search accounts by name, email, or phone"
              placeholder="Search name, email, or phone…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <select aria-label="Filter by role" value={roleFilter} onChange={(event) => { const next = event.target.value; setRoleFilter(next); loadData(query, next, tierFilter, 1); }}>
            <option value="">All roles</option>
            <option value="admin">Admin</option>
            <option value="member">Member</option>
          </select>
          <select aria-label="Filter by tier" value={tierFilter} onChange={(event) => { const next = event.target.value; setTierFilter(next); loadData(query, roleFilter, next, 1); }}>
            <option value="">All tiers</option>
            <option value="free">Free</option>
            <option value="plus">Movzen Plus</option>
            <option value="gold">Movzen Gold</option>
            <option value="premiere">Movzen Premiere</option>
          </select>
          <button className="button button-primary" type="submit" disabled={loading}>Filter</button>
        </form>

        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col">Role</th>
                <th scope="col">Tier</th>
                <th scope="col">Activity</th>
              </tr>
            </thead>
            <tbody>
              {!loading && users.length === 0 && (
                <tr>
                  <td colSpan={4} className="admin-empty">No accounts match your filter.</td>
                </tr>
              )}
              {users.map((user) => (
                <tr key={user.id}>
                  <td>
                    <strong>{user.name}</strong>
                    <small>{user.email}{user.phone ? ` · ${user.phone}` : ""}</small>
                  </td>
                  <td>
                    <span className={user.isAdmin ? "account-state admin-role-owner" : "profile-status"}>
                      {user.isAdmin ? "ADMIN" : "MEMBER"}
                    </span>
                  </td>
                  <td>
                    <select
                      aria-label={`Tier for ${user.email}`}
                      aria-busy={savingId === user.id}
                      value={user.tier}
                      disabled={!canManageTier || savingId === user.id}
                      onChange={(event) => handleTierChange(user.id, event.target.value)}
                    >
                      {assignableTiers.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </td>
                  <td>{user.activityCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(page > 1 || hasMore) && (
          <div className="admin-pagination">
            <button className="quiet-button" type="button" disabled={loading || page <= 1} onClick={() => loadData(query, roleFilter, tierFilter, page - 1)}>Previous</button>
            <span>Page {page}</span>
            <button className="quiet-button" type="button" disabled={loading || !hasMore} onClick={() => loadData(query, roleFilter, tierFilter, page + 1)}>Next</button>
          </div>
        )}
        {stats?.pendingAdminEmails?.length > 0 && (
          <p className="privacy-note">
            Pre-authorized admins awaiting account link: {stats.pendingAdminEmails.join(", ")}.
          </p>
        )}
        <p className="privacy-note">
          Admin permissions are strictly limited to <code>admin.users.read</code> and <code>admin.users.manage_tier</code> and managed via <code>manage.py create_owner</code>.
        </p>
      </section>
    </main>
  );
}
