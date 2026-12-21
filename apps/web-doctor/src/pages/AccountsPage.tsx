import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChamberDayCloseControl } from "../accounts/ChamberDayCloseControl";
import {
  collectFee,
  getAccountsSettings,
  getDesk,
  getIncome,
  listDayCloses,
  listReceipts,
  saveAccountsSettings,
  voidReceipt,
  type AccountsManager,
  type DeskQueueRow,
  type DeskSnapshot,
  type IncomeSnapshot,
  type VisitFeeReceipt,
} from "../accounts/api";
import { printVisitFeeReceipt } from "../accounts/printReceipt";
import { useAuth } from "../lib/auth";
import { useDialog } from "../lib/dialog";
import { useToast } from "../lib/toast";
import "../accounts/accounts.css";

type Tab = "collect" | "income" | "invoices" | "day" | "settings";

function money(n: number) {
  return `৳${Number(n || 0).toLocaleString("en-BD")}`;
}

function todayIso() {
  return new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const PERIODS = [
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "year", label: "Year" },
] as const;

export function AccountsPage() {
  const { session } = useAuth();
  const { toast } = useToast();
  const dialog = useDialog();
  const chamberId = session?.activeChamberId || session?.chambers[0]?.id || "";
  const chamberName = session?.chambers.find((c) => c.id === chamberId)?.name || "this chamber";
  const [tab, setTab] = useState<Tab>("collect");
  const [manager, setManager] = useState<AccountsManager>("DOCTOR");
  const [desk, setDesk] = useState<DeskSnapshot | null>(null);
  const [picked, setPicked] = useState<DeskQueueRow | null>(null);
  const [fee, setFee] = useState("0");
  const [tendered, setTendered] = useState("");
  const [busy, setBusy] = useState("");
  const [period, setPeriod] = useState<IncomeSnapshot["period"]>("day");
  const [on, setOn] = useState(todayIso);
  const [income, setIncome] = useState<IncomeSnapshot | null>(null);
  const [invoices, setInvoices] = useState<VisitFeeReceipt[]>([]);
  const [closes, setCloses] = useState<Array<{ id: string; chamberName: string; visitDate: string; receiptCount: number; feeTotalBdt: number }>>([]);
  const [from, setFrom] = useState(todayIso);
  const [to, setTo] = useState(todayIso);
  const deskGen = useRef(0);
  const listGen = useRef(0);

  const change = useMemo(() => {
    const f = Number(fee);
    const t = Number(tendered);
    if (!Number.isFinite(f) || !Number.isFinite(t)) return null;
    return t - f;
  }, [fee, tendered]);

  const loadDesk = useCallback(async () => {
    if (!chamberId) return;
    const gen = ++deskGen.current;
    const [settings, next] = await Promise.all([getAccountsSettings(), getDesk(chamberId)]);
    if (gen !== deskGen.current) return;
    setManager(settings.manager);
    setDesk(next);
    setPicked((cur) => next.queue.find((q) => q.queueItemId === cur?.queueItemId) || next.queue.find((q) => !q.paid) || next.queue[0] || null);
  }, [chamberId]);

  useEffect(() => {
    setDesk(null);
    setPicked(null);
    setIncome(null);
    setInvoices([]);
    setCloses([]);
  }, [chamberId]);

  useEffect(() => {
    void loadDesk().catch((err) => toast(err instanceof Error ? err.message : "Could not load accounts", "err"));
  }, [loadDesk, toast]);

  useEffect(() => {
    if (!picked) return;
    setFee(String(picked.feeBdt || 0));
    setTendered(picked.paid ? "" : String(picked.feeBdt || 0));
  }, [picked]);

  const loadIncome = useCallback(async () => {
    const gen = ++listGen.current;
    const next = await getIncome(period, on, chamberId || undefined);
    if (gen !== listGen.current) return;
    setIncome(next);
  }, [period, on, chamberId]);

  const loadInvoices = useCallback(async () => {
    const gen = ++listGen.current;
    const data = await listReceipts(from, to, chamberId || undefined);
    if (gen !== listGen.current) return;
    setInvoices(data.items);
    if (data.truncated) toast("Showing the first 2000 invoices. Narrow the dates to see the rest.", "err");
  }, [from, to, chamberId, toast]);

  const loadCloses = useCallback(async () => {
    const gen = ++listGen.current;
    const year = todayIso().slice(0, 4);
    const data = await listDayCloses(`${year}-01-01`, todayIso(), chamberId || undefined);
    if (gen !== listGen.current) return;
    setCloses(data.items);
  }, [chamberId]);

  useEffect(() => {
    if (tab === "income") void loadIncome().catch((err) => toast(err instanceof Error ? err.message : "Income failed", "err"));
    if (tab === "invoices") void loadInvoices().catch((err) => toast(err instanceof Error ? err.message : "Invoices failed", "err"));
    if (tab === "day") void loadCloses().catch((err) => toast(err instanceof Error ? err.message : "Day close list failed", "err"));
  }, [tab, loadIncome, loadInvoices, loadCloses, toast]);

  const collect = async () => {
    if (!desk || !picked || !chamberId) return;
    const feeBdt = Number(fee);
    const tenderedBdt = Number(tendered);
    if (!Number.isInteger(feeBdt) || !Number.isInteger(tenderedBdt)) {
      toast("Enter whole taka amounts", "err");
      return;
    }
    if (tenderedBdt < feeBdt) {
      toast("Cash received is less than the visit fee", "err");
      return;
    }
    setBusy("collect");
    try {
      const receipt = await collectFee({ chamberId, queueItemId: picked.queueItemId, feeBdt, tenderedBdt });
      toast(`Invoice ${receipt.invoiceNo} · change ${money(receipt.changeBdt)}`, "ok");
      try {
        await printVisitFeeReceipt(receipt);
      } catch (printErr) {
        toast(printErr instanceof Error ? `Invoice saved. Print failed: ${printErr.message}` : "Invoice saved. Print failed", "err");
      }
      try {
        await loadDesk();
      } catch (reloadErr) {
        toast(reloadErr instanceof Error ? `Invoice saved. Till refresh failed: ${reloadErr.message}` : "Invoice saved. Till refresh failed", "err");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not collect fee", "err");
      try {
        await loadDesk();
      } catch {
        /* keep the collect error */
      }
    } finally {
      setBusy("");
    }
  };

  const onManager = async (next: AccountsManager) => {
    try {
      const saved = await saveAccountsSettings(next);
      setManager(saved.manager);
      toast(saved.manager === "DOCTOR" ? "You will collect visit fees" : "Assistant will collect visit fees", "ok");
      await loadDesk();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save", "err");
    }
  };

  if (!chamberId) return <p className="muted">No chamber on session.</p>;

  return (
    <div className="accounts-page">
      <div className="accounts-head">
        <div>
          <p className="accounts-kicker">Visit-fee accounts</p>
          <h1>Accounts</h1>
          <p className="muted">Visit-fee till, invoices, and income for {chamberName}.</p>
        </div>
        <div className="accounts-tabs">
          {(["collect", "income", "invoices", "day", "settings"] as Tab[]).map((id) => (
            <button key={id} type="button" className={tab === id ? "is-on" : ""} onClick={() => setTab(id)}>
              {id === "collect" ? "Collect" : id === "income" ? "Income" : id === "invoices" ? "Invoices" : id === "day" ? "Day close" : "Who collects"}
            </button>
          ))}
        </div>
      </div>

      {tab === "collect" && desk ? (
        <>
          {desk.dayClosed ? (
            <p className="accounts-banner ok">Chamber day closed · {money(desk.dayClose?.feeTotalBdt || 0)} stored.</p>
          ) : manager === "ASSISTANT" ? (
            <p className="accounts-banner">Assistant collects visit fees. You can still watch today’s till and invoices here.</p>
          ) : null}
          <div className="accounts-kpis">
            <div className="accounts-kpi"><span>Today receipts</span><strong>{desk.totals.receiptCount}</strong></div>
            <div className="accounts-kpi"><span>Visit fees</span><strong>{money(desk.totals.feeTotalBdt)}</strong></div>
            <div className="accounts-kpi"><span>Cash in</span><strong>{money(desk.totals.tenderedTotalBdt)}</strong></div>
            <div className="accounts-kpi"><span>Change out</span><strong>{money(desk.totals.changeTotalBdt)}</strong></div>
          </div>
          <div className="accounts-grid">
            <section className="accounts-card">
              <h2>Today’s patients</h2>
              <ul className="accounts-queue">
                {desk.queue.map((row) => (
                  <li key={row.queueItemId}>
                    <button type="button" className={picked?.queueItemId === row.queueItemId ? "is-on" : ""} onClick={() => setPicked(row)}>
                      #{row.serial} · {row.patient.name}
                      <div className="muted">{row.patient.phone || "no phone"} · fee {money(row.feeBdt)}</div>
                      {row.paid ? <div className="paid">Paid · {row.invoiceNo}</div> : <div className="muted">Unpaid</div>}
                    </button>
                  </li>
                ))}
              </ul>
              {!desk.queue.length ? <p className="muted">No patients in today’s queue.</p> : null}
            </section>
            <section className="accounts-card">
              <h2>Receive payment</h2>
              {picked ? (
                <div className="accounts-form">
                  <p><strong>{picked.patient.name}</strong> · serial #{picked.serial}</p>
                  <label>Visit fee (BDT)<input type="number" min={0} step={1} value={fee} onChange={(e) => setFee(e.target.value)} disabled={!desk.canCollect || picked.paid} /></label>
                  <label>Cash received (BDT)<input type="number" min={0} step={1} value={tendered} onChange={(e) => setTendered(e.target.value)} disabled={!desk.canCollect || picked.paid} /></label>
                  <div>
                    <div className="muted">Change to patient</div>
                    <div className="accounts-change">{change == null || change < 0 ? "—" : money(change)}</div>
                  </div>
                  {picked.paid ? (
                    <button type="button" onClick={() => {
                      const rec = desk.receipts.find((r) => r.id === picked.receiptId);
                      if (rec) void printVisitFeeReceipt(rec);
                    }}>Print invoice</button>
                  ) : (
                    <button type="button" disabled={!desk.canCollect || !!busy || picked.status === "skipped"} onClick={() => void collect()}>
                      {busy === "collect" ? "Saving…" : picked.status === "skipped" ? "Skipped visit" : "Collect and print invoice"}
                    </button>
                  )}
                </div>
              ) : (
                <p className="muted">Pick a patient from today’s queue.</p>
              )}
            </section>
          </div>
        </>
      ) : null}

      {tab === "income" ? (
        <section className="accounts-card">
          <h2>Income</h2>
          <p className="accounts-card-lead">See visit-fee income for a day, week, month, or year.</p>
          <div className="accounts-toolbar">
            <div className="accounts-seg" role="tablist" aria-label="Income period">
              {PERIODS.map((p) => (
                <button key={p.id} type="button" className={period === p.id ? "is-on" : ""} onClick={() => setPeriod(p.id)}>
                  {p.label}
                </button>
              ))}
            </div>
            <label className="accounts-date">
              <span>On</span>
              <input type="date" value={on} onChange={(e) => setOn(e.target.value)} />
            </label>
          </div>
          {income ? (
            <>
              <div className="accounts-kpis">
                <div className="accounts-kpi"><span>{income.from} → {income.to}</span><strong>{money(income.feeTotalBdt)}</strong></div>
                <div className="accounts-kpi"><span>Receipts</span><strong>{income.receiptCount}</strong></div>
                <div className="accounts-kpi"><span>Closed days</span><strong>{income.closedDays}</strong></div>
              </div>
              <table className="accounts-table">
                <thead><tr><th>Chamber</th><th>Receipts</th><th>Income</th></tr></thead>
                <tbody>
                  {income.byChamber.map((c) => (
                    <tr key={c.chamberId}><td>{c.chamberName}</td><td>{c.receiptCount}</td><td>{money(c.feeTotalBdt)}</td></tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : <p className="muted">Loading income…</p>}
        </section>
      ) : null}

      {tab === "invoices" ? (
        <section className="accounts-card">
          <h2>Invoice records</h2>
          <p className="accounts-card-lead">Load issued and voided visit-fee invoices for a date range.</p>
          <div className="accounts-toolbar">
            <div className="accounts-range">
              <label className="accounts-date">
                <span>From</span>
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <span className="accounts-range-sep">to</span>
              <label className="accounts-date">
                <span>To</span>
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </label>
            </div>
            <button
              type="button"
              className="accounts-load"
              onClick={() =>
                void loadInvoices().catch((err) => toast(err instanceof Error ? err.message : "Invoices failed", "err"))
              }
            >
              Load invoices
            </button>
          </div>
          <table className="accounts-table">
            <thead><tr><th>Invoice</th><th>Patient</th><th>Fee</th><th>Received</th><th>Change</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {invoices.map((row) => (
                <tr key={row.id}>
                  <td>{row.invoiceNo}</td>
                  <td>{row.patient.name}</td>
                  <td>{money(row.feeBdt)}</td>
                  <td>{money(row.tenderedBdt)}</td>
                  <td>{money(row.changeBdt)}</td>
                  <td>{row.status}</td>
                  <td>
                    <button type="button" onClick={() => void printVisitFeeReceipt(row)}>Print</button>{" "}
                    {row.status === "ISSUED" ? (
                      <button type="button" onClick={() => void (async () => {
                        const reason = await dialog.prompt("Reason for voiding this invoice?", { title: "Void invoice" });
                        if (reason == null) return;
                        try {
                          await voidReceipt(row.id, reason);
                          toast("Invoice voided", "ok");
                          await loadInvoices();
                        } catch (err) {
                          toast(err instanceof Error ? err.message : "Void failed", "err");
                        }
                      })()}>Void</button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!invoices.length ? <p className="muted">No invoices in this range.</p> : null}
        </section>
      ) : null}

      {tab === "day" ? (
        <section className="accounts-card">
          <h2>Chamber day close</h2>
          <p className="accounts-card-lead">At the end of the chamber day, store today’s visit-fee total in Accounts.</p>
          <p className="accounts-day-total">Today: {desk ? `${desk.totals.receiptCount} receipt${desk.totals.receiptCount === 1 ? "" : "s"} · ${money(desk.totals.feeTotalBdt)}` : "—"}</p>
          <ChamberDayCloseControl
            chamberId={chamberId}
            desk={desk}
            onChanged={async () => {
              await loadDesk();
              await loadCloses();
            }}
          />
          <table className="accounts-table" style={{ marginTop: 18 }}>
            <thead><tr><th>Date</th><th>Chamber</th><th>Receipts</th><th>Total</th></tr></thead>
            <tbody>
              {closes.map((c) => (
                <tr key={c.id}><td>{c.visitDate}</td><td>{c.chamberName}</td><td>{c.receiptCount}</td><td>{money(c.feeTotalBdt)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {tab === "settings" ? (
        <section className="accounts-card">
          <h2>Who manages accounts</h2>
          <p className="accounts-card-lead">Whoever collects receives cash from the patient, enters the amount, and the system works out change after the visit fee.</p>
          <div className="accounts-choice-grid">
            <button type="button" className={`accounts-choice${manager === "DOCTOR" ? " is-on" : ""}`} onClick={() => void onManager("DOCTOR")}>
              <span className="accounts-choice-kicker">Doctor desk</span>
              <strong>Doctor collects</strong>
              <span>You take cash at the prescription desk, enter the amount received, and print the visit-fee invoice.</span>
            </button>
            <button type="button" className={`accounts-choice${manager === "ASSISTANT" ? " is-on" : ""}`} onClick={() => void onManager("ASSISTANT")}>
              <span className="accounts-choice-kicker">Front desk</span>
              <strong>Assistant collects</strong>
              <span>The assistant till takes cash, calculates change, and prints the invoice. You still review income here.</span>
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
