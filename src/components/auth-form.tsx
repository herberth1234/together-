"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const isSignup = mode === "signup";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setMessage("");
    try {
      const supabase = createClient();
      if (isSignup) {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        if (data.session) router.push("/spaces");
        else setMessage("Check your email for the confirmation link, then sign in.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.push("/spaces");
        router.refresh();
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Something went wrong. Please try again.");
    } finally { setBusy(false); }
  }

  return <main className="flex min-h-screen items-center justify-center px-5 py-12">
    <div className="w-full max-w-md">
      <Link href="/" className="mb-8 inline-flex items-center gap-2 text-sm text-[#748176] hover:text-[#39875a]"><ArrowLeft size={16}/> Back home</Link>
      <div className="rounded-[2rem] border border-[#e8ede7] bg-white p-7 shadow-[0_20px_70px_-45px_rgba(42,78,52,.3)] sm:p-9">
        <div className="mb-7 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#e1f1e5] text-[#39875a]"><Users size={24}/></div>
        <h1 className="text-3xl font-bold tracking-tight">{isSignup ? "Make room for everyone." : "Welcome back."}</h1>
        <p className="mt-2 text-sm leading-6 text-[#748176]">{isSignup ? "Create your account and start organizing shared life." : "Sign in to pick up where your group left off."}</p>
        <form onSubmit={submit} className="mt-8 space-y-5">
          <label className="block"><span className="mb-2 block text-sm font-semibold">Email address</span><input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" className="w-full rounded-xl border border-[#dfe6dd] bg-[#fcfdfb] px-4 py-3 outline-none transition focus:border-[#63a879] focus:ring-4 focus:ring-[#e6f3e9]"/></label>
          <label className="block"><span className="mb-2 block text-sm font-semibold">Password</span><input type="password" required minLength={8} autoComplete={isSignup ? "new-password" : "current-password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters" className="w-full rounded-xl border border-[#dfe6dd] bg-[#fcfdfb] px-4 py-3 outline-none transition focus:border-[#63a879] focus:ring-4 focus:ring-[#e6f3e9]"/></label>
          {message && <p role="status" className="rounded-xl bg-[#fff2dc] px-4 py-3 text-sm text-[#76551e]">{message}</p>}
          <button disabled={busy} className="w-full rounded-full bg-[#39875a] px-5 py-3.5 font-semibold text-white transition hover:bg-[#2f744c] disabled:cursor-not-allowed disabled:opacity-60">{busy ? "Please wait…" : isSignup ? "Create account" : "Sign in"}</button>
        </form>
        <p className="mt-6 text-center text-sm text-[#748176]">{isSignup ? "Already have an account?" : "New to Together?"} <Link className="font-semibold text-[#39875a] hover:underline" href={isSignup ? "/login" : "/signup"}>{isSignup ? "Sign in" : "Create an account"}</Link></p>
      </div>
      <p className="mt-5 text-center text-xs text-[#89958b]">Your group&apos;s information is private to its members.</p>
    </div>
  </main>;
}
