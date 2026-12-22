import { useEffect, useState } from "react";
import { request } from "../api/client";
import { useT } from "../lib/i18n";
import { useToast } from "../lib/toast";
import "./billing.css";

type Plan = {
  id: string;
  name: string;
  nameBn?: string | null;
  priceBdt: number;
  intervalMonths: number;
  description?: string | null;
  badge?: string | null;
  maxDoctors?: number | null;
  maxAssistants?: number | null;
  features?: Record<string, boolean>;
  trialDays?: number;
};

type Snapshot = {
  clinic: { name: string; inviteCode: string };
  canPay: boolean;
  gateway: { sandbox: boolean; enabled: boolean; provider: string };
  subscription: {
    id: string;
    status: string;
    currentPeriodStart?: string | null;
    currentPeriodEnd?: string | null;
    cancelAtPeriodEnd?: boolean;
    plan: Plan;
  } | null;
  plans: Plan[];
  payments: Array<{
    id: string;
    tranId: string;
    status: string;
    amountBdt: number;
    createdAt: string;
    cardType?: string | null;
    plan?: { name: string };
  }>;
  invoices: Array<{
    id: string;
    number: string;
    planName: string;
    amountBdt: number;
    status: string;
    issuedAt: string;
    periodEnd?: string | null;
  }>;
};

function money(n: number) {
  return `৳${Number(n || 0).toLocaleString("en-BD")}`;
}

function day(v?: string | null) {
  return v ? new Date(v).toLocaleDateString() : "—";
}

async function openCheckout(url: string) {
  const desktop = window.clinicalOSDesktop;
  if (desktop?.openExternal) {
    await desktop.openExternal(url);
    return;
  }
  window.location.href = url;
}

export function BillingPage() {
  const tr = useT();
  const { toast } = useToast();
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const payResult = new URLSearchParams(window.location.hash.split("?")[1] || "");

  const load = async () => {
    try {
      setData(await request<Snapshot>("/billing/me"));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load billing");
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const pay = async (planId: string) => {
    setBusy(planId);
    try {
      const session = await request<{ gatewayPageUrl: string }>("/billing/checkout", {
        method: "POST",
        body: JSON.stringify({ planId, returnTo: "doctor" }),
      });
      await openCheckout(session.gatewayPageUrl);
      toast("SSLCommerz checkout opened. Return here after payment.", "ok");
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Checkout failed", "err");
    } finally {
      setBusy("");
    }
  };

  const cancel = async () => {
    setBusy("cancel");
    try {
      await request("/billing/me/cancel", {
        method: "POST",
        body: JSON.stringify({ when: "period_end" }),
      });
      toast("Plan will end when the current period finishes.", "ok");
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not cancel", "err");
    } finally {
      setBusy("");
    }
  };

  if (error) return <p className="form-msg err">{error}</p>;
  if (!data) return <p className="muted">Loading clinic plan…</p>;

  const sub = data.subscription;
  const result = payResult.get("pay");

  return (
    <div className="billing-page">
      <header className="billing-hero">
        <div>
          <p className="eyebrow">{tr("clinicPlan")}</p>
          <h1>{data.clinic.name}</h1>
          <p className="muted">
            Invite {data.clinic.inviteCode}. One plan covers every doctor and assistant in this clinic.
          </p>
        </div>
        <div className={`billing-status is-${(sub?.status || "none").toLowerCase()}`}>
          <span>Status</span>
          <strong>{sub?.status || "None"}</strong>
          <small>
            {sub?.plan?.name || "No plan"} · {day(sub?.currentPeriodStart)} → {day(sub?.currentPeriodEnd)}
          </small>
          {sub?.cancelAtPeriodEnd ? <small>Cancels at period end</small> : null}
        </div>
      </header>

      {result === "success" ? (
        <p className="billing-banner ok">Payment confirmed. Your clinic plan is active.</p>
      ) : null}
      {result === "review" ? (
        <p className="billing-banner">Payment received and held for a risk review. Super Admin will confirm it before the plan changes.</p>
      ) : null}
      {result === "fail" || result === "cancel" ? (
        <p className="billing-banner bad">Payment was not completed. You can try again.</p>
      ) : null}

      <section>
        <div className="billing-section-head">
          <h2>Plans</h2>
          <p className="muted">
            {data.gateway.sandbox ? "SSLCommerz sandbox" : "SSLCommerz"} · cards, mobile banking, and internet banking.
            Prices are in BDT.
          </p>
        </div>
        <div className="billing-plans">
          {data.plans.map((plan) => (
            <article key={plan.id} className={`billing-plan ${plan.badge ? "is-featured" : ""}`}>
              {plan.badge ? <span className="billing-badge">{plan.badge}</span> : null}
              <h3>
                {plan.name}
                {plan.nameBn ? ` · ${plan.nameBn}` : ""}
              </h3>
              <p className="billing-price">
                {money(plan.priceBdt)}
                <span>/ {plan.intervalMonths || 1} mo</span>
              </p>
              <p className="muted">{plan.description || "Clinic subscription"}</p>
              <p className="muted small">
                {plan.maxDoctors ? `${plan.maxDoctors} doctors` : "Unlimited doctors"} ·{" "}
                {plan.maxAssistants ? `${plan.maxAssistants} assistants` : "Unlimited assistants"}
                {plan.trialDays ? ` · ${plan.trialDays}-day trial` : ""}
              </p>
              {data.canPay ? (
                <button type="button" className="billing-pay" disabled={!!busy || !data.gateway.enabled} onClick={() => void pay(plan.id)}>
                  {busy === plan.id
                    ? "Starting…"
                    : sub?.plan?.id === plan.id && sub.status === "ACTIVE"
                      ? "Renew with SSLCommerz"
                      : sub?.status === "ACTIVE" && (plan.priceBdt || 0) > (sub.plan?.priceBdt || 0)
                        ? "Upgrade with SSLCommerz"
                        : sub?.status === "ACTIVE"
                          ? "Switch with SSLCommerz"
                          : "Pay with SSLCommerz"}
                </button>
              ) : (
                <p className="muted small">Ask the clinic owner to pay.</p>
              )}
            </article>
          ))}
        </div>
      </section>

      {data.canPay && sub?.status === "ACTIVE" && !sub.cancelAtPeriodEnd ? (
        <p>
          <button type="button" className="billing-cancel" disabled={!!busy} onClick={() => void cancel()}>
            Cancel at period end
          </button>
        </p>
      ) : null}

      <section className="billing-tables">
        <div>
          <h2>Invoices</h2>
          {data.invoices.length ? (
            <table>
              <thead>
                <tr>
                  <th>Number</th>
                  <th>Plan</th>
                  <th>Amount</th>
                  <th>Paid</th>
                </tr>
              </thead>
              <tbody>
                {data.invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td>{inv.number}</td>
                    <td>{inv.planName}</td>
                    <td>{money(inv.amountBdt)}</td>
                    <td>{day(inv.issuedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">No invoices yet.</p>
          )}
        </div>
        <div>
          <h2>Payments</h2>
          {data.payments.length ? (
            <table>
              <thead>
                <tr>
                  <th>Transaction</th>
                  <th>Status</th>
                  <th>Amount</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {data.payments.map((p) => (
                  <tr key={p.id}>
                    <td>{p.tranId}</td>
                    <td>{p.status}</td>
                    <td>{money(p.amountBdt)}</td>
                    <td>{day(p.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">No gateway payments yet.</p>
          )}
        </div>
      </section>
    </div>
  );
}
