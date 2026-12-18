import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

async function ownerApi(path, options) {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The request could not be completed.");
  return data;
}

export default function OwnerDashboard() {
  const [stats, setStats] = useState(null);
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [notification, setNotification] = useState("");
  const stream = useRef(null);

  async function refresh() {
    try {
      const latest = await ownerApi("/api/owner/stats");
      setStats(latest);
      setStatus("");
      return true;
    } catch (error) {
      setStats(null);
      if (error.message !== "Please sign in as the gym owner.") setStatus(error.message);
      return false;
    }
  }

  function connectToMemberUpdates() {
    stream.current?.close();
    stream.current = new EventSource("/api/owner/events");
    const handleMemberUpdate = (event) => {
      const { member } = JSON.parse(event.data);
      setNotification(event.type === "member-joined"
        ? `${member.fullName} registered with the ${member.membership?.planName || "new"} plan.`
        : `${member.fullName} updated their membership to ${member.membership?.planName || "a new plan"}.`);
      refresh();
    };
    stream.current.addEventListener("member-joined", handleMemberUpdate);
    stream.current.addEventListener("membership-updated", handleMemberUpdate);
  }

  useEffect(() => {
    let active = true;
    ownerApi("/api/owner/stats")
      .then((latest) => {
        if (!active) return;
        setStats(latest);
        connectToMemberUpdates();
      })
      .catch((error) => {
        if (active && error.message !== "Please sign in as the gym owner.") setStatus(error.message);
      });
    return () => {
      active = false;
      stream.current?.close();
    };
  }, []);

  async function login(event) {
    event.preventDefault();
    setBusy(true);
    setStatus("");
    try {
      await ownerApi("/api/owner/login", {
        method: "POST",
        body: JSON.stringify({ password }),
      });
      setPassword("");
      if (await refresh()) connectToMemberUpdates();
    } catch (error) {
      setStatus(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    stream.current?.close();
    await ownerApi("/api/owner/logout", { method: "POST" });
    setStats(null);
    setNotification("");
    setStatus("");
  }

  return (
    <main className="owner-shell">
      <header className="owner-header">
        <Link className="logo" to="/">BODY<span>CARE</span><small>GYM · PADERU</small></Link>
        <Link to="/">Back to website</Link>
      </header>
      {!stats ? (
        <section className="owner-login">
          <p className="premium-text">PRIVATE AREA</p>
          <h1>GYM OWNER <span>LOGIN</span></h1>
          <p>Sign in to view membership and inquiry activity.</p>
          <form onSubmit={login}>
            <label htmlFor="owner-password">Owner password</label>
            <input id="owner-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required />
            <button className="member-submit" disabled={busy}>{busy ? "SIGNING IN..." : "SIGN IN"}</button>
          </form>
          <p className="member-status" role="status">{status}</p>
        </section>
      ) : (
        <section className="owner-dashboard">
          <div className="owner-title">
            <div><p className="premium-text">BODY CARE GYM · OWNER</p><h1>GYM <span>OVERVIEW</span></h1></div>
            <div><button className="owner-refresh" onClick={refresh}>REFRESH</button><button className="owner-refresh" onClick={logout}>SIGN OUT</button></div>
          </div>
          <p className="owner-live-caption">Live member alerts are enabled while this dashboard is open.</p>
          {notification && <div className="owner-live-alert" role="status"><strong>New member joined</strong><span>{notification}</span><button onClick={() => setNotification("")} aria-label="Dismiss notification">×</button></div>}
          {!stats.databaseConnected && <p className="owner-notice">MongoDB is not connected, so member totals are unavailable. Contact inquiries are still counted.</p>}
          <div className="owner-stat-grid">
            <article><span>Total members</span><strong>{stats.members}</strong></article>
            <article><span>Joined this month</span><strong>{stats.newMembersThisMonth}</strong></article>
            <article><span>Demo payments</span><strong>{stats.demoPayments}</strong></article>
            <article><span>Demo revenue</span><strong>₹{stats.demoRevenueInRupees}</strong></article>
            <article><span>Total inquiries</span><strong>{stats.inquiries}</strong></article>
            <article><span>Inquiries this month</span><strong>{stats.newInquiriesThisMonth}</strong></article>
          </div>
          <div className="owner-list">
            <h2>Recent member signups</h2>
            {stats.latestMembers.length ? <div className="owner-table">
              <div className="owner-table-row owner-table-head"><span>Name</span><span>Email</span><span>Plan</span><span>Payment</span><span>Joined</span></div>
              {stats.latestMembers.map((member, index) => <div className="owner-table-row owner-member-row" key={`${member.email}-${index}`}><span>{member.fullName}</span><span>{member.email}</span><span>{member.membership ? `${member.membership.planName} · ₹${member.membership.amountInRupees}` : "No plan"}</span><span>{member.membership ? `${member.membership.paymentMethod.replaceAll("_", " ")} · ${member.membership.paymentStatus === "demo_paid" ? "demo paid" : "pending"}` : "—"}</span><span>{new Date(member.createdAt).toLocaleDateString()}</span></div>)}
            </div> : <p>No member signups to show yet.</p>}
            <small>Updated {new Date(stats.updatedAt).toLocaleString()}</small>
          </div>
          <div className="owner-list">
            <h2>Recent contact messages</h2>
            {stats.latestInquiries.length ? <div className="owner-inquiry-list">
              {stats.latestInquiries.map((entry, index) => <article className="owner-inquiry" key={`${entry.submittedAt}-${index}`}>
                <div className="owner-inquiry-meta"><strong>{entry.name}</strong><span>{entry.email} · {entry.phone}</span><time>{new Date(entry.submittedAt).toLocaleString()}</time></div>
                <p>{entry.message}</p>
              </article>)}
            </div> : <p>No contact messages yet.</p>}
          </div>
        </section>
      )}
    </main>
  );
}
