import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

async function memberApi(path, options) {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The request could not be completed.");
  return data;
}

const paymentLabels = {
  upi_demo: "Demo UPI",
  card_demo: "Demo card",
  cash_at_gym: "Cash at gym",
};

export default function MemberPortal() {
  const [searchParams] = useSearchParams();
  const queryPlan = searchParams.get("plan") || "";
  const [mode, setMode] = useState("register");
  const [member, setMember] = useState(null);
  const [plans, setPlans] = useState([]);
  const [planId, setPlanId] = useState(queryPlan);
  const [paymentMethod, setPaymentMethod] = useState("upi_demo");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => setPlanId(queryPlan), [queryPlan]);
  useEffect(() => {
    memberApi("/api/membership-plans").then((data) => setPlans(data.plans)).catch((error) => setStatus(error.message));
    memberApi("/api/auth/me").then((data) => setMember(data.member)).catch(() => {});
  }, []);

  async function submitRegistration(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setStatus("");
    try {
      const values = Object.fromEntries(new FormData(form));
      const data = await memberApi("/api/auth/register", { method: "POST", body: JSON.stringify(values) });
      setMember(data.member);
      if (data.member.membership.paymentStatus === "pending") {
        setStatus("Account created. Payment is due at the gym; confirmation messages will be sent after payment is completed.");
      } else {
        const label = (channel) => ({ accepted: "accepted by provider", not_configured: "needs setup", failed: "failed", invalid_phone: "needs an international phone number" }[channel?.status] || "not sent");
        setStatus(`Account created. Demo payment recorded (no money charged). Email: ${label(data.confirmation?.email)}. SMS: ${label(data.confirmation?.sms)}.`);
      }
      form.reset();
    } catch (error) {
      setStatus(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitLogin(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setStatus("");
    try {
      const values = Object.fromEntries(new FormData(form));
      const data = await memberApi("/api/auth/login", { method: "POST", body: JSON.stringify(values) });
      setMember(data.member);
      setStatus("");
      form.reset();
    } catch (error) {
      setStatus(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function updateMembership(event) {
    event.preventDefault();
    setBusy(true);
    setStatus("");
    try {
      const data = await memberApi("/api/auth/membership", {
        method: "POST",
        body: JSON.stringify({ planId, paymentMethod }),
      });
      setMember(data.member);
      setStatus(data.member.membership.paymentStatus === "pending" ? "Plan saved. Payment is due at the gym." : "Demo payment recorded. No money was charged.");
    } catch (error) {
      setStatus(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    try {
      await memberApi("/api/auth/logout", { method: "POST" });
      setMember(null);
      setMode("login");
      setStatus("");
    } catch (error) {
      setStatus(error.message);
    }
  }

  function planFields() {
    return <>
      <label htmlFor="membership-plan">Membership plan</label>
      <select id="membership-plan" name="planId" value={planId} onChange={(event) => setPlanId(event.target.value)} required>
        <option value="">Choose a plan</option>
        {plans.map((plan) => <option value={plan.id} key={plan.id}>{plan.name} — ₹{plan.priceInRupees}/month</option>)}
      </select>
      <label htmlFor="payment-method">Payment method</label>
      <select id="payment-method" name="paymentMethod" value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)} required>
        <option value="upi_demo">UPI (demo)</option>
        <option value="card_demo">Card (demo)</option>
        <option value="cash_at_gym">Cash at gym (payment pending)</option>
      </select>
      <small className="demo-payment-note">Demo checkout only. UPI and card selections record a simulated payment; no money is charged.</small>
    </>;
  }

  return <main className="member-shell">
    <Link className="member-brand" to="/">BODY<span>CARE</span> GYM</Link>
    <Link className="member-back" to="/">Back to gym website</Link>
    <section className="member-card">
      {member ? <>
        <p className="premium-text">MEMBER DASHBOARD</p>
        <h1>WELCOME, <span>{member.fullName}</span></h1>
        <p className="member-intro">Your member account is separate from the gym owner dashboard.</p>
        <dl className="member-details">
          <div><dt>Email</dt><dd>{member.email}</dd></div>
          <div><dt>Phone</dt><dd>{member.phone}</dd></div>
          <div><dt>Member since</dt><dd>{new Date(member.createdAt).toLocaleDateString()}</dd></div>
          <div><dt>Account status</dt><dd>Registered</dd></div>
          <div><dt>Membership</dt><dd>{member.membership ? `${member.membership.planName} · ₹${member.membership.amountInRupees}/month` : "No plan selected"}</dd></div>
          <div><dt>Payment</dt><dd>{member.membership ? `${paymentLabels[member.membership.paymentMethod] || member.membership.paymentMethod} · ${member.membership.paymentStatus === "demo_paid" ? "Demo paid" : "Pending"}` : "Not started"}</dd></div>
        </dl>
        <form className="member-form member-plan-form" onSubmit={updateMembership}>
          <h2>{member.membership ? "Change or renew your plan" : "Choose a membership plan"}</h2>
          {planFields()}
          <button className="member-submit" disabled={busy}>{busy ? "SAVING..." : "SAVE DEMO MEMBERSHIP"}</button>
        </form>
        <p className="member-status" role="status">{status}</p>
        <button className="member-submit" onClick={logout}>SIGN OUT</button>
      </> : <>
        <p className="premium-text">BODY CARE GYM</p>
        <h1>MEMBER <span>PORTAL</span></h1>
        <p className="member-intro">Create your account with a membership plan, or sign in to your existing account.</p>
        <div className="auth-tabs">
          <button className={mode === "register" ? "auth-tab active" : "auth-tab"} onClick={() => { setMode("register"); setStatus(""); }}>Register</button>
          <button className={mode === "login" ? "auth-tab active" : "auth-tab"} onClick={() => { setMode("login"); setStatus(""); }}>Sign in</button>
        </div>
        {mode === "register" ? <form className="member-form" onSubmit={submitRegistration}>
          <label htmlFor="register-name">Full name</label><input id="register-name" name="fullName" autoComplete="name" minLength="2" maxLength="100" required />
          <label htmlFor="register-phone">Phone number</label><input id="register-phone" name="phone" type="tel" autoComplete="tel" placeholder="+91 9014112690" minLength="7" maxLength="30" required /><small>Include your country code (for example, +91) to receive SMS.</small>
          <label htmlFor="register-email">Email address</label><input id="register-email" name="email" type="email" autoComplete="email" maxLength="254" required />
          <label htmlFor="register-password">Password</label><input id="register-password" name="password" type="password" autoComplete="new-password" minLength="10" maxLength="128" required />
          <small>Use at least 10 characters.</small>
          {planFields()}
          <button className="member-submit" disabled={busy}>{busy ? "CREATING ACCOUNT..." : "CREATE ACCOUNT & DEMO MEMBERSHIP"}</button>
        </form> : <form className="member-form" onSubmit={submitLogin}>
          <label htmlFor="login-email">Email address</label><input id="login-email" name="email" type="email" autoComplete="email" maxLength="254" required />
          <label htmlFor="login-password">Password</label><input id="login-password" name="password" type="password" autoComplete="current-password" maxLength="128" required />
          <button className="member-submit" disabled={busy}>{busy ? "SIGNING IN..." : "SIGN IN"}</button>
        </form>}
        <p className="member-status" role="status" aria-live="polite">{status}</p>
      </>}
    </section>
  </main>;
}
