"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, Users, Home, LogOut, Copy, Check, KeyRound, Receipt, ShoppingBasket, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Space = { id: string; name: string; description: string | null; created_at: string; role: string };

// Local types for join_space_with_code (migration 0002). No generated DB types yet.
type JoinStatus = "joined" | "already_member";
type JoinRow = { space_id: string; status: JoinStatus };
type JoinResult = { spaceId: string; status: JoinStatus };

const SIGNED_OUT_MESSAGE = "You must be signed in.";
const GENERIC_JOIN_ERROR = "Couldn't join the Space. Please try again.";
const UNCONFIRMED_JOIN_MESSAGE = "We couldn't confirm the result. Check your Spaces list before trying again.";

function isJoinRow(value: unknown): value is JoinRow {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return typeof row.space_id === "string" && (row.status === "joined" || row.status === "already_member");
}

// Local type for create_space_invite (returns the Space's usable invite, migration 0003). No generated DB types yet.
type InviteRow = { invite_code: string; expires_at: string };
type ShownInvite = { code: string; expiresAt: string; copied: boolean };

const GENERIC_INVITE_ERROR = "Couldn't get an invite code. Please try again.";

function isInviteRow(value: unknown): value is InviteRow {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return typeof row.invite_code === "string" && row.invite_code.length > 0 && typeof row.expires_at === "string";
}

function formatExpiry(expiresAt: string): string {
  const date = new Date(expiresAt);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const spaceCardId = (spaceId: string) => `space-${spaceId}`;

export default function SpacesClient({ email, initialSpaces }: { email: string; initialSpaces: Space[] }) {
  // F1: the list is derived from props, so router.refresh() always shows the server's current list.
  const spaces = initialSpaces;
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [inviting, setInviting] = useState<Record<string, boolean>>({});
  const [invites, setInvites] = useState<Record<string, ShownInvite>>({});
  const invitesInFlight = useRef<Set<string>>(new Set());
  const [showJoin, setShowJoin] = useState(false);
  const [code, setCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState("");
  const [joinResult, setJoinResult] = useState<JoinResult | null>(null);
  const scrolledFor = useRef<string | null>(null);
  const joinToggleRef = useRef<HTMLButtonElement>(null);
  const router = useRouter();

  const joinedSpace = joinResult ? spaces.find(space => space.id === joinResult.spaceId) : undefined;
  const highlightId = joinedSpace?.id ?? "";

  // Amendment 4: router.refresh() can't be awaited, so wait for the card to arrive in the refreshed props.
  useEffect(() => {
    if (!joinResult || scrolledFor.current === joinResult.spaceId) return;
    if (!spaces.some(space => space.id === joinResult.spaceId)) return;
    scrolledFor.current = joinResult.spaceId;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const card = document.getElementById(spaceCardId(joinResult.spaceId));
    card?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
    card?.focus({ preventScroll: true });
  }, [spaces, joinResult]);

  async function createSpace(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const supabase = createClient();
      const { error: createError } = await supabase.rpc("create_space", { space_name: name.trim(), space_description: description.trim() || null });
      if (createError) throw createError;
      setName(""); setDescription(""); setShowCreate(false); router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't create the Space."); }
    finally { setBusy(false); }
  }

  async function joinSpace(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) { setJoinError("Enter an invite code."); return; }
    setJoining(true); setJoinError(""); setJoinResult(null); scrolledFor.current = null;
    try {
      const supabase = createClient();
      const { data, error: rpcError, status } = await supabase.rpc("join_space_with_code", { code: trimmed });
      if (rpcError || status === 401) {
        if (status === 401 || rpcError?.code === "42501" || rpcError?.message === SIGNED_OUT_MESSAGE) { router.push("/login"); return; }
        setJoinError(rpcError?.code === "P0001" && rpcError.message ? rpcError.message : GENERIC_JOIN_ERROR);
        return;
      }
      const row: unknown = Array.isArray(data) ? data[0] : data;
      // M2: no error but an unexpected shape (e.g. pre-0002 function returning a bare uuid) means the join may have happened.
      // Refresh so the list reflects it, and don't invite a blind retry that could burn another invite use.
      if (!isJoinRow(row)) { setJoinError(UNCONFIRMED_JOIN_MESSAGE); router.refresh(); return; }
      setJoinResult({ spaceId: row.space_id, status: row.status });
      setCode(""); setShowJoin(false);
      // L1: the form unmounts, so park focus on the toggle until the effect moves it to the joined card.
      joinToggleRef.current?.focus();
      router.refresh();
    } catch { setJoinError(GENERIC_JOIN_ERROR); }
    finally { setJoining(false); }
  }

  function toggleJoin() {
    setShowJoin(v => !v); setJoinError("");
  }

  async function signOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/"); router.refresh();
  }

  async function copyInvite(spaceId: string) {
    // The disabled button covers re-renders; the ref also blocks a second click landing before React re-renders.
    if (invitesInFlight.current.has(spaceId)) return;
    invitesInFlight.current.add(spaceId);
    setInviting(prev => ({ ...prev, [spaceId]: true })); setError("");
    try {
      const supabase = createClient();
      const { data, error: rpcError, status } = await supabase.rpc("create_space_invite", { target_space_id: spaceId });
      if (rpcError || status === 401) {
        if (status === 401 || rpcError?.code === "42501" || rpcError?.message === SIGNED_OUT_MESSAGE) { router.push("/login"); return; }
        setError(rpcError?.message || GENERIC_INVITE_ERROR);
        return;
      }
      const row: unknown = Array.isArray(data) ? data[0] : data;
      if (!isInviteRow(row)) { setError("Invite was created, but no code was returned."); return; }
      // The invite exists at this point; a clipboard failure (insecure context, denied permission) is not an error.
      let didCopy = false;
      try { await navigator.clipboard.writeText(row.invite_code); didCopy = true; } catch { didCopy = false; }
      setInvites(prev => ({ ...prev, [spaceId]: { code: row.invite_code, expiresAt: row.expires_at, copied: didCopy } }));
      if (didCopy) { setCopied(spaceId); window.setTimeout(() => setCopied(current => current === spaceId ? "" : current), 2200); }
    } catch { setError(GENERIC_INVITE_ERROR); }
    finally {
      invitesInFlight.current.delete(spaceId);
      setInviting(prev => { const next = { ...prev }; delete next[spaceId]; return next; });
    }
  }

  let notice = "";
  if (joinResult) {
    if (joinResult.status === "joined") notice = joinedSpace ? `You joined ${joinedSpace.name}.` : "You joined the Space.";
    else notice = joinedSpace ? `You're already a member of ${joinedSpace.name}.` : "You're already a member of this Space.";
  }

  return <main className="min-h-screen">
    <header className="border-b border-line bg-card"><div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4 sm:px-8"><Link href="/" className="flex items-center gap-2 font-bold"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sage text-primary"><Users size={19}/></span>Together</Link><div className="flex items-center gap-4"><span className="hidden text-sm text-muted sm:inline">{email}</span><button onClick={signOut} className="inline-flex items-center gap-2 text-sm text-muted hover:text-primary"><LogOut size={16}/> Sign out</button></div></div></header>
    <div className="mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
      <Link href="/" className="mb-6 inline-flex items-center gap-2 text-sm text-muted hover:text-primary"><ArrowLeft size={15}/> Home</Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-sm font-semibold text-primary">YOUR GROUPS</p><h1 className="mt-2 text-4xl font-bold tracking-tight">Your Spaces</h1><p className="mt-2 text-muted">Keep the people and plans that matter in one place.</p></div>
        <div className="flex flex-wrap gap-3">
          <button ref={joinToggleRef} onClick={toggleJoin} aria-expanded={showJoin} aria-controls="join-space-form" className="inline-flex items-center gap-2 rounded-full border border-line-strong bg-card px-5 py-3 font-semibold text-primary-dark transition hover:border-focus focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-halo"><KeyRound size={18}/> Join a Space</button>
          <button onClick={()=>setShowCreate(v=>!v)} className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 font-semibold text-white transition hover:bg-primary-dark"><Plus size={18}/> Create a Space</button>
        </div>
      </div>

      {error && <p role="alert" className="mt-6 rounded-xl bg-coral px-4 py-3 text-sm text-coral-ink">{error}</p>}
      <div aria-live="polite" aria-atomic="true">
        {notice && <div className="mt-6 flex items-start justify-between gap-3 rounded-xl border border-sage-dark bg-sage px-4 py-3 text-sm text-primary-dark"><p className="flex items-center gap-2 font-medium"><Check size={16} className="shrink-0"/> {notice}</p><button type="button" onClick={()=>setJoinResult(null)} aria-label="Dismiss notice" className="rounded-full p-1 text-primary hover:bg-sage focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><X size={16}/></button></div>}
      </div>

      {showJoin && <form id="join-space-form" onSubmit={joinSpace} noValidate className="mt-7 max-w-xl rounded-2xl border border-line-strong bg-card p-5 shadow-sm sm:p-6">
        <h2 className="text-lg font-bold">Join a Space</h2>
        <p className="mt-1 text-sm text-muted">Ask someone in the Space to send you an invite code.</p>
        <label htmlFor="invite-code" className="mt-5 block text-sm font-semibold">Invite code</label>
        <input id="invite-code" name="code" value={code} onChange={e=>{ setCode(e.target.value); if (joinError) setJoinError(""); }} maxLength={32} autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} placeholder="e.g. 7K3QX9MZ" aria-invalid={joinError ? true : undefined} aria-describedby={joinError ? "join-error" : undefined} className="mt-2 w-full rounded-xl border border-line-strong bg-field px-4 py-3 font-mono tracking-wider uppercase outline-none placeholder:font-sans placeholder:normal-case placeholder:tracking-normal focus:border-focus focus:ring-4 focus:ring-halo"/>
        {joinError && <p id="join-error" role="alert" className="mt-3 rounded-xl bg-coral px-4 py-3 text-sm text-coral-ink">{joinError}</p>}
        <div className="mt-5 flex gap-3"><button disabled={joining || !code.trim()} className="rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sage-dark disabled:opacity-60">{joining ? "Joining…" : "Join Space"}</button><button type="button" onClick={toggleJoin} className="rounded-full border border-line-strong px-5 py-2.5 text-sm font-semibold">Cancel</button></div>
      </form>}

      {showCreate && <form onSubmit={createSpace} className="mt-7 max-w-xl rounded-2xl border border-line-strong bg-card p-5 shadow-sm sm:p-6"><h2 className="text-lg font-bold">Create a new Space</h2><label className="mt-5 block text-sm font-semibold">Space name<input required maxLength={60} value={name} onChange={e=>setName(e.target.value)} placeholder="Apartment 4B, Family, Beach trip…" className="mt-2 w-full rounded-xl border border-line-strong bg-field px-4 py-3 font-normal outline-none focus:border-focus focus:ring-4 focus:ring-halo"/></label><label className="mt-4 block text-sm font-semibold">Description <span className="font-normal text-faint">(optional)</span><input maxLength={180} value={description} onChange={e=>setDescription(e.target.value)} placeholder="A little note about this Space" className="mt-2 w-full rounded-xl border border-line-strong bg-field px-4 py-3 font-normal outline-none focus:border-focus focus:ring-4 focus:ring-halo"/></label><div className="mt-5 flex gap-3"><button disabled={busy} className="rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{busy ? "Creating…" : "Create Space"}</button><button type="button" onClick={()=>setShowCreate(false)} className="rounded-full border border-line-strong px-5 py-2.5 text-sm font-semibold">Cancel</button></div></form>}

      {spaces.length === 0 ? <div className="mt-10 rounded-3xl border border-dashed border-line-strong bg-card px-6 py-14 text-center"><div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-sage text-primary"><Home size={25}/></div><h2 className="mt-5 text-xl font-bold">Your first Space starts here</h2><p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted">Create a Space for your apartment, family, or next trip. Then invite everyone who shares it with you.</p><div className="mt-6 flex flex-wrap justify-center gap-3"><button onClick={()=>setShowCreate(true)} className="rounded-full bg-primary px-5 py-3 text-sm font-semibold text-white hover:bg-primary-dark"><Plus size={16} className="mr-1 inline"/> Create your first Space</button><button onClick={()=>{ setShowJoin(true); setJoinError(""); }} className="rounded-full border border-line-strong px-5 py-3 text-sm font-semibold text-primary-dark hover:border-focus"><KeyRound size={16} className="mr-1 inline"/> I have an invite code</button></div></div> :
        <div className="mt-8 grid gap-4 sm:grid-cols-2">{spaces.map(space=><article key={space.id} id={spaceCardId(space.id)} aria-current={highlightId===space.id ? "true" : undefined} tabIndex={-1} className={`scroll-mt-24 focus:outline-2 focus:outline-offset-2 focus:outline-primary rounded-2xl border bg-card p-5 transition hover:shadow-[0_12px_35px_-28px_rgba(42,78,52,.4)] ${highlightId===space.id ? "border-primary ring-4 ring-primary/25" : "border-line hover:border-focus"}`}><div className="flex items-start justify-between"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-sage text-primary"><Home size={21}/></span><span className="rounded-full bg-mist px-3 py-1 text-xs font-medium capitalize text-muted">{space.role}</span></div><h2 className="mt-5 text-xl font-bold"><Link href={`/spaces/${space.id}`} className="hover:text-primary hover:underline">{space.name}</Link></h2><p className="mt-1 min-h-5 text-sm text-muted">{space.description || "A shared Space for your group."}</p><div className="mt-4 flex flex-wrap gap-2"><Link href={`/spaces/${space.id}`} className="inline-flex items-center gap-2 rounded-full bg-sage px-4 py-2 text-sm font-semibold text-primary-dark hover:bg-sage-dark"><ShoppingBasket size={16}/> Grocery list</Link><Link href={`/spaces/${space.id}/expenses`} className="inline-flex items-center gap-2 rounded-full bg-sky px-4 py-2 text-sm font-semibold text-sky-ink hover:bg-sky-dark"><Receipt size={16}/> Expenses</Link></div><div className="mt-5 flex items-center justify-between border-t border-line pt-4"><span className="text-xs text-faint">Created {new Date(space.created_at).toLocaleDateString()}</span><button type="button" onClick={()=>copyInvite(space.id)} disabled={inviting[space.id] === true} aria-busy={inviting[space.id] === true ? true : undefined} className="inline-flex items-center gap-1.5 rounded-full text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60 disabled:no-underline">{copied===space.id ? <Check size={15}/> : <Copy size={15}/>} {inviting[space.id] ? "Getting code…" : copied===space.id ? "Copied code" : "Invite people"}</button></div>
          <div aria-live="polite" aria-atomic="true">{invites[space.id] && (() => { const invite = invites[space.id]; const expiry = formatExpiry(invite.expiresAt); return <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm"><span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-mist px-3 py-1 text-primary-dark"><KeyRound size={14} aria-hidden="true" className="shrink-0"/><span className="text-xs text-muted">Code</span> <span className="select-all font-mono font-semibold tracking-wider">{invite.code}</span>{expiry && <span className="text-xs text-muted">· expires {expiry}</span>}</span><span className="text-xs text-muted">{invite.copied ? "Copied to clipboard" : "Copy it manually"}</span></div>; })()}</div>
        </article>)}</div>
      }
      <p className="mt-10 text-center text-xs text-faint">Only members of a Space can see its shared information.</p>
    </div>
  </main>;
}
