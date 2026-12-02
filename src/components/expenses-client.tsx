"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Receipt, HandCoins, Pencil, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cancelExpense, cancelSettlement, fetchExpenses, recordExpense, recordSettlement, setMyName, type ExpenseData } from "@/lib/expenses";
import { formatCents, parseCents, previewShares, simplifyDebts, type Debt } from "@/lib/money";

const POLL_MS = 3000;
const LOAD_ERROR = "Couldn't update. Trying again…";
const SAVE_ERROR = "That wasn't saved. Please try again.";
const inputClass = "mt-1.5 w-full rounded-xl border border-[#dfe6dd] bg-[#fcfdfb] px-4 py-3 font-normal outline-none focus:border-[#63a879] focus:ring-4 focus:ring-[#e6f3e9]";
const primaryClass = "inline-flex items-center gap-2 rounded-full bg-[#39875a] px-5 py-2.5 font-semibold text-white hover:bg-[#2f744c] disabled:opacity-60";
const secondaryClass = "rounded-full border border-[#dfe6dd] px-5 py-2.5 font-semibold disabled:opacity-60";

type Client = ReturnType<typeof createClient>;
type SaveResult = { error: { code?: string; message: string } | null };

// crypto.randomUUID() only exists on https and localhost; this also works over plain http on a local network.
function newId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export default function ExpensesClient({ spaceId, spaceName, userId, initial }: { spaceId: string; spaceName: string; userId: string; initial: ExpenseData | null }) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [loadError, setLoadError] = useState(initial ? "" : LOAD_ERROR);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [payer, setPayer] = useState(userId);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [paying, setPaying] = useState<{ debt: Debt; amount: string } | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  // Each load and each save takes a new version, so an older response can never overwrite newer data.
  const version = useRef(0);
  const saving = useRef(false);
  // The same content keeps the same record id, so a retry can't save twice.
  const request = useRef({ content: "", id: "" });

  const load = useCallback(async () => {
    const current = ++version.current;
    try {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session || session.user.id !== userId) { router.push("/login"); return; }
      const next = await fetchExpenses(supabase, spaceId);
      if (current === version.current) { setData(next); setLoadError(""); }
    } catch { if (current === version.current) setLoadError(LOAD_ERROR); }
  }, [router, spaceId, userId]);

  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    const tick = async () => {
      if (!document.hidden && !saving.current) await load();
      if (!stopped) timer = window.setTimeout(tick, POLL_MS);
    };
    const onVisible = () => { if (!document.hidden && !saving.current) void load(); };
    timer = window.setTimeout(tick, POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => { stopped = true; window.clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [load]);

  // Runs one save at a time, then reloads. Returns true when the save succeeded.
  async function save(action: (supabase: Client) => PromiseLike<SaveResult>, success: string) {
    if (saving.current) return false;
    saving.current = true; version.current++; setBusy(true); setError(""); setNotice("");
    let ok = false;
    try {
      const { error: failed } = await action(createClient());
      if (failed) setError(failed.code === "P0001" ? failed.message : SAVE_ERROR);
      else { ok = true; setNotice(success); }
    } catch { setError(SAVE_ERROR); }
    try { await load(); }
    finally { saving.current = false; setBusy(false); }
    return ok;
  }

  function requestId(content: string) {
    if (request.current.content !== content) request.current = { content, id: newId() };
    return request.current.id;
  }

  const members = data?.members ?? [];
  const me = members.find(member => member.user_id === userId);
  const nameOf = (id: string) => id === userId ? "You" : members.find(member => member.user_id === id)?.label ?? "Former member";
  const inSentence = (id: string) => id === userId ? "you" : nameOf(id);
  const people = members.map(member => member.user_id).filter(id => !excluded.includes(id));
  const cents = parseCents(amount);
  const shares = cents && people.length ? previewShares(cents, people) : null;
  const payerId = members.some(member => member.user_id === payer) ? payer : userId;
  const onlyPayer = people.length === 1 && people[0] === payerId;

  const debts = simplifyDebts(data?.balances ?? []);
  const shownBalances = (data?.balances ?? []).filter(b => b.balance_cents !== 0 || members.some(m => m.user_id === b.user_id))
    .sort((a, b) => Number(b.user_id === userId) - Number(a.user_id === userId) || b.balance_cents - a.balance_cents);
  const lastPayment = Math.max(0, ...(data?.settlements ?? []).filter(s => !s.canceled_at).map(s => s.seq));
  const history = [
    ...(data?.expenses ?? []).map(e => ({ kind: "expense" as const, ...e })),
    ...(data?.settlements ?? []).map(s => ({ kind: "payment" as const, ...s })),
  ].sort((a, b) => b.seq - a.seq);

  async function addExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = description.trim();
    if (!text) { setError("Enter a description."); return; }
    if (!cents) { setError("Enter an amount like 30 or 30.50."); return; }
    if (!people.length || onlyPayer) { setError("Choose someone other than the payer to share this expense."); return; }
    const expense = { description: text, cents, payer: payerId, people };
    const id = requestId(JSON.stringify(expense));
    if (await save(supabase => recordExpense(supabase, id, spaceId, expense), `Added ${text}, ${formatCents(cents)}.`)) {
      request.current = { content: "", id: "" };
      setDescription(""); setAmount(""); setPayer(userId); setExcluded([]);
    }
  }

  async function payDebt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!paying) return;
    const paid = parseCents(paying.amount);
    if (!paid) { setError("Enter an amount like 10 or 10.50."); return; }
    const payment = { from: paying.debt.from, to: paying.debt.to, cents: paid };
    const id = requestId(JSON.stringify(payment));
    if (await save(supabase => recordSettlement(supabase, id, spaceId, payment), `Recorded a ${formatCents(paid)} payment.`)) {
      request.current = { content: "", id: "" };
      setPaying(null);
    }
  }

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (naming === null) return;
    if (await save(supabase => setMyName(supabase, spaceId, naming), "Name saved.")) setNaming(null);
  }

  function cancel(kind: "expense" | "payment", id: string, text: string) {
    if (!window.confirm(`Cancel ${text}? It stays in the history, crossed out.`)) return;
    void save(supabase => kind === "expense" ? cancelExpense(supabase, id) : cancelSettlement(supabase, id), "Canceled.");
  }

  return <main className="mx-auto min-h-screen max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
    <Link href="/spaces" className="inline-flex items-center gap-2 text-sm text-[#748176] hover:text-[#39875a]"><ArrowLeft size={15}/> Your Spaces</Link>
    <p className="mt-6 text-sm font-semibold text-[#39875a]">{spaceName}</p>
    <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
      <h1 className="text-4xl font-bold tracking-tight">Expenses</h1>
      <Link href={`/spaces/${spaceId}`} className="rounded-full bg-[#e9f4eb] px-4 py-2 text-sm font-semibold text-[#2f744c] hover:bg-[#dcefe0]">Grocery list</Link>
    </div>
    <p className="mt-2 text-sm text-[#748176]">This only tracks balances. It does not move money.</p>

    <div aria-live="polite">
      {error && <p role="alert" className="mt-5 rounded-xl bg-[#fff0e8] px-4 py-3 text-sm text-[#99502e]">{error}</p>}
      {notice && <p className="mt-5 rounded-xl border border-[#cfe5d5] bg-[#eef7f0] px-4 py-3 text-sm text-[#2f744c]">{notice}</p>}
      {loadError && <p className="mt-5 rounded-xl bg-[#fff2dc] px-4 py-3 text-sm text-[#76551e]">{loadError}</p>}
    </div>

    {!data ? <p className="mt-8 text-[#748176]">Loading…</p> : <>
      {me && (naming !== null ? <form onSubmit={saveName} className="mt-6 flex flex-wrap items-end gap-3 rounded-2xl border border-[#dfe8dd] bg-white p-5">
          <label className="min-w-40 flex-1 text-sm font-semibold">Your name in this Space<input autoFocus required maxLength={30} value={naming} onChange={e=>setNaming(e.target.value)} className={inputClass}/></label>
          <button disabled={busy} className={primaryClass}>Save name</button>
          <button type="button" onClick={()=>setNaming(null)} className={secondaryClass}>Cancel</button>
        </form>
        : <p className="mt-6 flex flex-wrap items-center gap-2 text-sm text-[#748176]">{me.has_chosen_name ? <>Others see you as <strong className="text-[#34483a]">{me.label}</strong></> : <>Others see you as {me.label}. Pick a name so they know who you are.</>}
          <button type="button" onClick={()=>setNaming(me.has_chosen_name ? me.label : "")} className="inline-flex items-center gap-1 font-semibold text-[#39875a] hover:underline"><Pencil size={14}/> {me.has_chosen_name ? "Change" : "Pick a name"}</button></p>)}

      <section className="mt-6 rounded-2xl border border-[#e8ede7] bg-white p-5">
        <h2 className="text-xl font-bold">Balances</h2>
        <ul className="mt-3 grid gap-3 sm:grid-cols-3">{shownBalances.map(b => <li key={b.user_id} className={`rounded-2xl p-4 ${b.balance_cents > 0 ? "bg-[#e9f4eb]" : b.balance_cents < 0 ? "bg-[#fff2dc]" : "bg-[#f7f9f5]"}`}>
          <p className="truncate text-sm font-semibold">{nameOf(b.user_id)}</p>
          <p className="mt-1 text-2xl font-bold">{formatCents(Math.abs(b.balance_cents))}</p>
          <p className="text-xs text-[#748176]">{b.balance_cents > 0 ? `${b.user_id === userId ? "you are" : "is"} owed` : b.balance_cents < 0 ? `${b.user_id === userId ? "you owe" : "owes"}` : "settled"}</p>
        </li>)}</ul>

        <h3 className="mt-6 font-semibold">Who owes whom</h3>
        {debts.length === 0 ? <p className="mt-2 text-sm text-[#748176]">Everyone is settled.</p> :
          <ul className="mt-2 divide-y divide-[#edf0eb]">{debts.map(debt => {
            const open = paying?.debt.from === debt.from && paying.debt.to === debt.to;
            const mine = debt.from === userId || debt.to === userId;
            return <li key={debt.from + debt.to} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="flex flex-wrap items-center gap-2"><span className="font-semibold">{nameOf(debt.from)}</span> {debt.from === userId ? "owe" : "owes"} <span className="font-semibold">{inSentence(debt.to)}</span> <ArrowRight size={14} className="text-[#748176]" aria-hidden="true"/> <span className="font-bold">{formatCents(debt.cents)}</span></p>
                {mine && !open && <button type="button" disabled={busy} onClick={()=>{ setError(""); setPaying({ debt, amount: (debt.cents / 100).toFixed(2) }); }} className="rounded-full bg-[#e9f4eb] px-4 py-2 text-sm font-semibold text-[#2f744c] hover:bg-[#dcefe0] disabled:opacity-60">Record payment</button>}
              </div>
              {open && <form onSubmit={payDebt} className="mt-3 flex flex-wrap items-end gap-3">
                <label className="min-w-32 flex-1 text-sm font-semibold">Amount paid (up to {formatCents(debt.cents)})<input autoFocus required inputMode="decimal" value={paying.amount} onChange={e=>setPaying({ debt, amount: e.target.value })} className={inputClass}/></label>
                <button disabled={busy} className={primaryClass}>{busy ? "Saving…" : "Save payment"}</button>
                <button type="button" onClick={()=>setPaying(null)} className={secondaryClass}>Close</button>
              </form>}
            </li>;
          })}</ul>}
      </section>

      <section className="mt-6 rounded-2xl border border-[#dfe8dd] bg-white p-5 shadow-sm">
        <h2 className="text-xl font-bold">Add an expense</h2>
        {members.length < 2 ? <p className="mt-2 text-sm text-[#748176]">Invite someone to this Space first, so there is someone to split with.</p> :
        <form onSubmit={addExpense} className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-semibold">What was it?<input required maxLength={120} value={description} onChange={e=>setDescription(e.target.value)} placeholder="e.g. Dinner" className={inputClass}/></label>
          <label className="text-sm font-semibold">Amount (USD)<input required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="30.00" className={inputClass}/></label>
          <label className="text-sm font-semibold sm:col-span-2">Who paid?<select value={payerId} onChange={e=>setPayer(e.target.value)} className={inputClass}>{members.map(member=><option key={member.user_id} value={member.user_id}>{nameOf(member.user_id)}</option>)}</select></label>
          <fieldset className="sm:col-span-2">
            <legend className="text-sm font-semibold">Split equally between</legend>
            <div className="mt-2 divide-y divide-[#edf0eb]">{members.map(member => <label key={member.user_id} className="flex cursor-pointer items-center gap-3 py-2.5">
              <input type="checkbox" checked={!excluded.includes(member.user_id)} onChange={e=>setExcluded(e.target.checked ? excluded.filter(id => id !== member.user_id) : [...excluded, member.user_id])} className="h-5 w-5 accent-[#39875a]"/>
              <span className="flex-1">{nameOf(member.user_id)}</span>
              <span className="text-sm text-[#748176]">{shares?.has(member.user_id) ? formatCents(shares.get(member.user_id)!) : ""}</span>
            </label>)}</div>
          </fieldset>
          <button disabled={busy} className={`${primaryClass} justify-self-start`}><Plus size={17}/> {busy ? "Saving…" : "Add expense"}</button>
        </form>}
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-bold">History</h2>
        {history.length === 0 ? <p className="mt-2 text-sm text-[#748176]">No expenses or payments yet.</p> :
          <ul className="mt-3 divide-y divide-[#edf0eb] rounded-2xl border border-[#e8ede7] bg-white">{history.map(record => {
            const canceled = record.canceled_at !== null;
            const title = record.kind === "expense" ? `${record.description}, ${formatCents(record.amount_cents)}` : `${nameOf(record.from_user)} paid ${inSentence(record.to_user)} ${formatCents(record.amount_cents)}`;
            // The database enforces this too: later payments must be canceled first.
            const canCancel = !canceled && record.recorded_by === userId && record.seq >= lastPayment;
            return <li key={record.id} className="flex items-start gap-3 p-4">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#e9f4eb] text-[#39875a]">{record.kind === "expense" ? <Receipt size={18}/> : <HandCoins size={18}/>}</span>
              <div className="min-w-0 flex-1 break-words">
                <p className={canceled ? "text-[#89958b] line-through" : "font-semibold"}>{title}</p>
                {record.kind === "expense" && <p className="text-sm text-[#748176]">Paid by {inSentence(record.paid_by)} · split: {[...record.expense_splits].sort((a, b) => a.user_id < b.user_id ? -1 : 1).map(s => `${inSentence(s.user_id)} ${formatCents(s.share_cents)}`).join(", ")}</p>}
                <p className="mt-0.5 text-xs text-[#748176]">Recorded by {inSentence(record.recorded_by)} · <time dateTime={record.created_at} suppressHydrationWarning>{new Date(record.created_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>{canceled && record.canceled_by ? ` · Canceled by ${inSentence(record.canceled_by)}` : ""}</p>
              </div>
              {canCancel && <button type="button" disabled={busy} onClick={()=>cancel(record.kind, record.id, title)} className="shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold text-[#99502e] hover:bg-[#fff0e8] disabled:opacity-60">Cancel</button>}
            </li>;
          })}</ul>}
      </section>
    </>}
  </main>;
}
