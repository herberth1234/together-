"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, Users, Home, LogOut, Copy, Check } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Space = { id: string; name: string; description: string | null; created_at: string; role: string };

export default function SpacesClient({ email, initialSpaces }: { email: string; initialSpaces: Space[] }) {
  const [spaces, setSpaces] = useState(initialSpaces);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const router = useRouter();

  async function createSpace(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const supabase = createClient();
      const { data, error: createError } = await supabase.rpc("create_space", { space_name: name.trim(), space_description: description.trim() || null });
      if (createError) throw createError;
      const created = Array.isArray(data) ? data[0] : data;
      setSpaces(current => [{ id: created.id, name: name.trim(), description: description.trim() || null, created_at: new Date().toISOString(), role: "owner" }, ...current]);
      setName(""); setDescription(""); setShowCreate(false); router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't create the Space."); }
    finally { setBusy(false); }
  }

  async function signOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/"); router.refresh();
  }

  async function copyInvite(spaceId: string) {
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("create_space_invite", { target_space_id: spaceId });
      if (error) throw error;
      const token = Array.isArray(data) ? data[0]?.invite_code : data?.invite_code;
      if (!token) throw new Error("Invite was created, but no code was returned.");
      await navigator.clipboard.writeText(token);
      setCopied(spaceId);
      window.setTimeout(() => setCopied(""), 2200);
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't create an invite."); }
  }

  return <main className="min-h-screen">
    <header className="border-b border-[#e8ede7] bg-white"><div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4 sm:px-8"><Link href="/" className="flex items-center gap-2 font-bold"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e1f1e5] text-[#39875a]"><Users size={19}/></span>Together</Link><div className="flex items-center gap-4"><span className="hidden text-sm text-[#748176] sm:inline">{email}</span><button onClick={signOut} className="inline-flex items-center gap-2 text-sm text-[#748176] hover:text-[#39875a]"><LogOut size={16}/> Sign out</button></div></div></header>
    <div className="mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
      <Link href="/" className="mb-6 inline-flex items-center gap-2 text-sm text-[#748176] hover:text-[#39875a]"><ArrowLeft size={15}/> Home</Link>
      <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-sm font-semibold text-[#39875a]">YOUR GROUPS</p><h1 className="mt-2 text-4xl font-bold tracking-tight">Your Spaces</h1><p className="mt-2 text-[#748176]">Keep the people and plans that matter in one place.</p></div><button onClick={()=>setShowCreate(v=>!v)} className="inline-flex items-center gap-2 rounded-full bg-[#39875a] px-5 py-3 font-semibold text-white transition hover:bg-[#2f744c]"><Plus size={18}/> Create a Space</button></div>

      {error && <p role="alert" className="mt-6 rounded-xl bg-[#fff0e8] px-4 py-3 text-sm text-[#99502e]">{error}</p>}
      {showCreate && <form onSubmit={createSpace} className="mt-7 max-w-xl rounded-2xl border border-[#dfe8dd] bg-white p-5 shadow-sm sm:p-6"><h2 className="text-lg font-bold">Create a new Space</h2><label className="mt-5 block text-sm font-semibold">Space name<input required maxLength={60} value={name} onChange={e=>setName(e.target.value)} placeholder="Apartment 4B, Family, Beach trip…" className="mt-2 w-full rounded-xl border border-[#dfe6dd] bg-[#fcfdfb] px-4 py-3 font-normal outline-none focus:border-[#63a879] focus:ring-4 focus:ring-[#e6f3e9]"/></label><label className="mt-4 block text-sm font-semibold">Description <span className="font-normal text-[#89958b]">(optional)</span><input maxLength={180} value={description} onChange={e=>setDescription(e.target.value)} placeholder="A little note about this Space" className="mt-2 w-full rounded-xl border border-[#dfe6dd] bg-[#fcfdfb] px-4 py-3 font-normal outline-none focus:border-[#63a879] focus:ring-4 focus:ring-[#e6f3e9]"/></label><div className="mt-5 flex gap-3"><button disabled={busy} className="rounded-full bg-[#39875a] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{busy ? "Creating…" : "Create Space"}</button><button type="button" onClick={()=>setShowCreate(false)} className="rounded-full border border-[#dfe6dd] px-5 py-2.5 text-sm font-semibold">Cancel</button></div></form>}

      {spaces.length === 0 ? <div className="mt-10 rounded-3xl border border-dashed border-[#cfdccc] bg-white px-6 py-14 text-center"><div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#e9f4eb] text-[#39875a]"><Home size={25}/></div><h2 className="mt-5 text-xl font-bold">Your first Space starts here</h2><p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-[#748176]">Create a Space for your apartment, family, or next trip. Then invite everyone who shares it with you.</p><button onClick={()=>setShowCreate(true)} className="mt-6 rounded-full bg-[#39875a] px-5 py-3 text-sm font-semibold text-white hover:bg-[#2f744c]"><Plus size={16} className="mr-1 inline"/> Create your first Space</button></div> :
        <div className="mt-8 grid gap-4 sm:grid-cols-2">{spaces.map(space=><article key={space.id} className="rounded-2xl border border-[#e5ebe3] bg-white p-5 transition hover:border-[#c5ddca] hover:shadow-[0_12px_35px_-28px_rgba(42,78,52,.4)]"><div className="flex items-start justify-between"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#e9f4eb] text-[#39875a]"><Home size={21}/></span><span className="rounded-full bg-[#f1f5ef] px-3 py-1 text-xs font-medium capitalize text-[#637468]">{space.role}</span></div><h2 className="mt-5 text-xl font-bold">{space.name}</h2><p className="mt-1 min-h-5 text-sm text-[#748176]">{space.description || "A shared Space for your group."}</p><div className="mt-5 flex items-center justify-between border-t border-[#edf0eb] pt-4"><span className="text-xs text-[#89958b]">Created {new Date(space.created_at).toLocaleDateString()}</span><button onClick={()=>copyInvite(space.id)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#39875a] hover:underline">{copied===space.id ? <Check size={15}/> : <Copy size={15}/>} {copied===space.id ? "Copied code" : "Invite people"}</button></div></article>)}</div>
      }
      <p className="mt-10 text-center text-xs text-[#89958b]">Only members of a Space can see its shared information.</p>
    </div>
  </main>;
}
