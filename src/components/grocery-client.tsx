"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Pencil, Plus, ShoppingBasket, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { fetchGroceries, type GroceryCategory, type GroceryData, type GroceryItem } from "@/lib/groceries";

const POLL_MS = 3000;
const LOAD_ERROR = "Couldn't update the list. Trying again…";
const SAVE_ERROR = "That change wasn't saved. Please try again.";
const inputClass = "w-full rounded-xl border border-[#dfe6dd] bg-[#fcfdfb] px-4 py-3 outline-none focus:border-[#63a879] focus:ring-4 focus:ring-[#e6f3e9]";

type Draft = { name: string; quantity: string; unit: string; categoryId: string; notes: string };
const emptyDraft: Draft = { name: "", quantity: "1", unit: "", categoryId: "", notes: "" };

// Returns the columns to save, or a message explaining what to fix.
function parseDraft(draft: Draft) {
  const name = draft.name.trim();
  const quantity = Math.round(Number(draft.quantity) * 100) / 100;
  if (!name) return { error: "Enter an item name." };
  if (!Number.isFinite(quantity) || quantity < 0.01 || quantity > 99999) return { error: "Enter a quantity above 0." };
  return { values: { name, quantity, unit: draft.unit.trim() || null, category_id: draft.categoryId || null, notes: draft.notes.trim() || null } };
}

function amount(quantity: number, unit: string | null) {
  return unit ? `${Number(quantity)} ${unit}` : `× ${Number(quantity)}`;
}

function DraftFields({ draft, setDraft, categories }: { draft: Draft; setDraft: (draft: Draft) => void; categories: GroceryCategory[] }) {
  return <div className="grid grid-cols-2 gap-3">
    <label className="col-span-2 text-sm font-semibold">Item<input required maxLength={100} value={draft.name} onChange={e=>setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Milk" className={`mt-1.5 font-normal ${inputClass}`}/></label>
    <label className="text-sm font-semibold">Quantity<input required type="number" inputMode="decimal" min="0.01" max="99999" step="0.01" value={draft.quantity} onChange={e=>setDraft({ ...draft, quantity: e.target.value })} className={`mt-1.5 font-normal ${inputClass}`}/></label>
    <label className="text-sm font-semibold">Unit<input maxLength={20} value={draft.unit} onChange={e=>setDraft({ ...draft, unit: e.target.value })} placeholder="gallon, lb…" className={`mt-1.5 font-normal ${inputClass}`}/></label>
    {categories.length > 0 && <label className="col-span-2 text-sm font-semibold sm:col-span-1">Category<select value={draft.categoryId} onChange={e=>setDraft({ ...draft, categoryId: e.target.value })} className={`mt-1.5 font-normal ${inputClass}`}><option value="">None</option>{categories.map(category=><option key={category.id} value={category.id}>{category.icon ? `${category.icon} ` : ""}{category.name}</option>)}</select></label>}
    <label className="col-span-2 text-sm font-semibold sm:col-span-1">Notes<input maxLength={200} value={draft.notes} onChange={e=>setDraft({ ...draft, notes: e.target.value })} placeholder="Optional" className={`mt-1.5 font-normal ${inputClass}`}/></label>
  </div>;
}

export default function GroceryClient({ spaceId, spaceName, userId, initial }: { spaceId: string; spaceName: string; userId: string; initial: GroceryData | null }) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState(initial ? "" : LOAD_ERROR);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [editing, setEditing] = useState<{ id: string; draft: Draft } | null>(null);
  // Each load and each save takes a new version, so an older response can never overwrite newer data.
  const version = useRef(0);
  const saving = useRef(false);

  const who = (id: string | null) => id === null ? "Someone" : id === userId ? "You" : "Housemate";

  const load = useCallback(async () => {
    const current = ++version.current;
    try {
      const supabase = createClient();
      // Signed-out reads return empty rows instead of an error, so check first.
      const { data: { session } } = await supabase.auth.getSession();
      if (!session || session.user.id !== userId) { router.push("/login"); return; }
      const next = await fetchGroceries(supabase, spaceId);
      if (current === version.current) { setData(next); setLoadError(""); }
    } catch { if (current === version.current) setLoadError(LOAD_ERROR); }
  }, [router, spaceId, userId]);

  // Live updates when Supabase Realtime delivers them. The polling below is the backup.
  useEffect(() => {
    const supabase = createClient();
    const onChange = () => { if (!document.hidden && !saving.current) void load(); };
    const channel = supabase.channel(`groceries-${spaceId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "grocery_items" }, onChange)
      .on("postgres_changes", { event: "*", schema: "public", table: "grocery_lists" }, onChange)
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load, spaceId]);

  // Keep both browsers in step: check every few seconds while the tab is visible.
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
  async function save(action: (supabase: ReturnType<typeof createClient>) => PromiseLike<{ error: unknown; data: unknown[] | null }>, missing = "") {
    if (saving.current) return false;
    saving.current = true; version.current++; setBusy(true); setError("");
    let ok = false;
    try {
      const result = await action(createClient());
      if (result.error) setError(SAVE_ERROR);
      else if (missing && !result.data?.length) setError(missing);
      else ok = true;
    } catch { setError(SAVE_ERROR); }
    try { await load(); }
    finally { saving.current = false; setBusy(false); }
    return ok;
  }

  function startList() {
    return save(supabase => supabase.from("grocery_lists").insert({ space_id: spaceId, name: "Groceries" }).select("id"), SAVE_ERROR);
  }

  async function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const listId = data?.list?.id;
    if (!listId) return;
    const parsed = parseDraft(draft);
    if (!parsed.values) { setError(parsed.error); return; }
    if (await save(supabase => supabase.from("grocery_items").insert({ ...parsed.values, list_id: listId }).select("id"), SAVE_ERROR)) setDraft(current => current === draft ? emptyDraft : current);
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const parsed = parseDraft(editing.draft);
    if (!parsed.values) { setError(parsed.error); return; }
    // The database fills the category name from category_id, but doesn't clear it when there is none.
    const values = parsed.values.category_id ? parsed.values : { ...parsed.values, category: null };
    if (await save(supabase => supabase.from("grocery_items").update(values).eq("id", editing.id).select("id"), "That item was already deleted.")) setEditing(null);
  }

  function toggle(item: GroceryItem) {
    // Only change it if it's still in the state we're showing. The database records who bought it and when.
    return save(supabase => supabase.from("grocery_items").update({ is_purchased: !item.is_purchased }).eq("id", item.id).eq("is_purchased", item.is_purchased).select("id"));
  }

  function remove(item: GroceryItem) {
    if (!window.confirm(`Delete "${item.name}" for everyone?`)) return;
    return save(supabase => supabase.from("grocery_items").delete().eq("id", item.id).select("id"));
  }

  function startEdit(item: GroceryItem) {
    setError("");
    setEditing({ id: item.id, draft: { name: item.name, quantity: String(item.quantity), unit: item.unit ?? "", categoryId: item.category_id ?? "", notes: item.notes ?? "" } });
  }

  const left = data?.items.filter(item => !item.is_purchased).length ?? 0;

  return <main className="mx-auto min-h-screen max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
    <Link href="/spaces" className="inline-flex items-center gap-2 text-sm text-[#748176] hover:text-[#39875a]"><ArrowLeft size={15}/> Your Spaces</Link>
    <p className="mt-6 text-sm font-semibold text-[#39875a]">{spaceName}</p>
    <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
      <h1 className="text-4xl font-bold tracking-tight">Grocery list</h1>
      <Link href={`/spaces/${spaceId}/expenses`} className="rounded-full bg-[#e9f4eb] px-4 py-2 text-sm font-semibold text-[#2f744c] hover:bg-[#dcefe0]">Expenses</Link>
    </div>
    {data?.list && <p className="mt-2 text-[#748176]">{left} to buy · shared with everyone in this Space</p>}

    {error && <p role="alert" className="mt-5 rounded-xl bg-[#fff0e8] px-4 py-3 text-sm text-[#99502e]">{error}</p>}
    {loadError && <p role="status" className="mt-5 rounded-xl bg-[#fff2dc] px-4 py-3 text-sm text-[#76551e]">{loadError}</p>}

    {!data ? <p className="mt-8 text-[#748176]">Loading…</p> : !data.list ?
      <section className="mt-8 rounded-3xl border border-dashed border-[#cfdccc] bg-white px-6 py-12 text-center">
        <ShoppingBasket size={30} className="mx-auto text-[#39875a]"/>
        <h2 className="mt-4 text-xl font-bold">No list yet</h2>
        <p className="mt-2 text-sm text-[#748176]">Start one list that everyone in this Space can use.</p>
        <button type="button" onClick={startList} disabled={busy} className="mt-6 rounded-full bg-[#39875a] px-6 py-3 font-semibold text-white hover:bg-[#2f744c] disabled:opacity-60">{busy ? "Starting…" : "Start list"}</button>
      </section> : <>
      <form onSubmit={addItem} className="mt-7 rounded-2xl border border-[#dfe8dd] bg-white p-5 shadow-sm">
        <DraftFields draft={draft} setDraft={setDraft} categories={data.categories}/>
        <button disabled={busy} className="mt-4 inline-flex items-center gap-2 rounded-full bg-[#39875a] px-5 py-2.5 font-semibold text-white hover:bg-[#2f744c] disabled:opacity-60"><Plus size={17}/> {busy ? "Saving…" : "Add item"}</button>
      </form>

      {data.items.length === 0 ? <p className="mt-8 text-center text-[#748176]">The list is empty. Add the first item above.</p> :
        <ul className="mt-6 divide-y divide-[#edf0eb] rounded-2xl border border-[#e8ede7] bg-white">{data.items.map(item => <li key={item.id} className="p-4">
          {editing?.id === item.id ? <form onSubmit={saveEdit}>
            <DraftFields draft={editing.draft} setDraft={next=>setEditing({ id: item.id, draft: next })} categories={data.categories}/>
            <div className="mt-4 flex gap-3"><button disabled={busy} className="rounded-full bg-[#39875a] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60">Save</button><button type="button" onClick={()=>setEditing(null)} className="rounded-full border border-[#dfe6dd] px-5 py-2.5 text-sm font-semibold">Cancel</button></div>
          </form> : <div className="flex items-start gap-3">
            <button type="button" role="checkbox" aria-checked={item.is_purchased} aria-label={`${item.name} bought`} disabled={busy} onClick={()=>toggle(item)} className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 ${item.is_purchased ? "border-[#39875a] bg-[#39875a] text-white" : "border-[#cbd6c9] hover:border-[#39875a]"}`}>{item.is_purchased && <Check size={16}/>}</button>
            <div className="min-w-0 flex-1 break-words">
              <p className={item.is_purchased ? "text-[#89958b] line-through" : "font-semibold"}>{item.name} <span className="font-normal text-[#748176]">{amount(item.quantity, item.unit)}</span></p>
              {item.notes && <p className="text-sm text-[#748176]">{item.notes}</p>}
              <p className="mt-0.5 text-xs text-[#748176]">{item.category ? `${item.category} · ` : ""}Added by {who(item.added_by)}{item.is_purchased ? ` · Bought by ${who(item.purchased_by)}` : ""}</p>
            </div>
            <button type="button" aria-label={`Edit ${item.name}`} disabled={busy} onClick={()=>startEdit(item)} className="rounded-full p-2 text-[#748176] hover:bg-[#f1f5ef] hover:text-[#39875a]"><Pencil size={17}/></button>
            <button type="button" aria-label={`Delete ${item.name}`} disabled={busy} onClick={()=>remove(item)} className="rounded-full p-2 text-[#748176] hover:bg-[#fff0e8] hover:text-[#99502e]"><Trash2 size={17}/></button>
          </div>}
        </li>)}</ul>}
    </>}

    {data && data.history.length > 0 && <section className="mt-10">
      <h2 className="text-xl font-bold">Bought recently</h2>
      <ul className="mt-3 space-y-2 text-sm text-[#748176]">{data.history.map(record => <li key={record.id} className="break-words"><span className="font-semibold text-[#34483a]">{record.item_name}</span> {amount(record.quantity, record.unit)} · {who(record.purchased_by)} · <time dateTime={record.purchased_at} suppressHydrationWarning>{new Date(record.purchased_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time></li>)}</ul>
    </section>}
  </main>;
}
