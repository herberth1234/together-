
"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  House,
  Users,
  ShieldCheck,
  ShoppingBasket,
  Check,
} from "lucide-react";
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
    setBusy(true);
    setMessage("");

    try {
      const supabase = createClient();

      if (isSignup) {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
        });

        if (error) throw error;

        if (data.session) {
          router.push("/spaces");
          router.refresh();
        } else {
          setMessage(
            "Check your email for the confirmation link, then sign in."
          );
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (error) throw error;

        router.push("/spaces");
        router.refresh();
      }
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setBusy(false);
    }
  }

<<<<<<< HEAD
  return <main className="flex min-h-screen items-center justify-center px-5 py-12">
    <div className="w-full max-w-md">
      <Link href="/" className="mb-8 inline-flex items-center gap-2 text-sm text-muted hover:text-primary"><ArrowLeft size={16}/> Back home</Link>
      <div className="rounded-[2rem] border border-line bg-card p-7 shadow-[0_20px_70px_-45px_rgba(42,78,52,.3)] sm:p-9">
        <div className="mb-7 flex h-12 w-12 items-center justify-center rounded-2xl bg-sage text-primary"><Users size={24}/></div>
        <h1 className="text-3xl font-bold tracking-tight">{isSignup ? "Make room for everyone." : "Welcome back."}</h1>
        <p className="mt-2 text-sm leading-6 text-muted">{isSignup ? "Create your account and start organizing shared life." : "Sign in to pick up where your group left off."}</p>
        <form onSubmit={submit} className="mt-8 space-y-5">
          <label className="block"><span className="mb-2 block text-sm font-semibold">Email address</span><input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" className="w-full rounded-xl border border-line-strong bg-field px-4 py-3 outline-none transition focus:border-focus focus:ring-4 focus:ring-halo"/></label>
          <label className="block"><span className="mb-2 block text-sm font-semibold">Password</span><input type="password" required minLength={8} autoComplete={isSignup ? "new-password" : "current-password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters" className="w-full rounded-xl border border-line-strong bg-field px-4 py-3 outline-none transition focus:border-focus focus:ring-4 focus:ring-halo"/></label>
          {message && <p role="status" className="rounded-xl bg-honey px-4 py-3 text-sm text-honey-ink">{message}</p>}
          <button disabled={busy} className="w-full rounded-full bg-primary px-5 py-3.5 font-semibold text-white transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60">{busy ? "Please wait…" : isSignup ? "Create account" : "Sign in"}</button>
        </form>
        <p className="mt-6 text-center text-sm text-muted">{isSignup ? "Already have an account?" : "New to Together?"} <Link className="font-semibold text-primary hover:underline" href={isSignup ? "/login" : "/signup"}>{isSignup ? "Sign in" : "Create an account"}</Link></p>
      </div>
      <p className="mt-5 text-center text-xs text-faint">Your group&apos;s information is private to its members.</p>
    </div>
  </main>;
=======
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#171a18] px-5 py-12 text-white">
      <div className="pointer-events-none absolute -left-40 -top-40 h-[500px] w-[500px] rounded-full bg-[#76b900]/10 blur-[120px]" />
      <div className="pointer-events-none absolute -bottom-40 -right-40 h-[500px] w-[500px] rounded-full bg-[#76b900]/10 blur-[120px]" />

      <div className="relative z-10 grid w-full max-w-6xl items-center gap-12 lg:grid-cols-2 lg:gap-20">
        <div className="hidden lg:block">
          <Link href="/" className="mb-16 inline-flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#76b900] text-[#171a18]">
              <House size={25} />
            </span>
            <span className="text-2xl font-bold tracking-tight">
              Together<span className="text-[#76b900]">.</span>
            </span>
          </Link>

          <div className="max-w-lg">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#76b900]/30 bg-[#76b900]/10 px-4 py-2 text-xs font-semibold tracking-wide text-[#a6e34d]">
              <Users size={14} />
              SHARED LIFE, MADE SIMPLER
            </span>

            <h1 className="mt-7 text-5xl font-bold leading-[1.12] tracking-tight">
              {isSignup ? (
                <>
                  Start sharing
                  <span className="block text-[#8bd20a]">
                    more than a home.
                  </span>
                </>
              ) : (
                <>
                  Good to have
                  <span className="block text-[#8bd20a]">
                    you back.
                  </span>
                </>
              )}
            </h1>

            <p className="mt-6 max-w-md text-lg leading-8 text-[#aab2ac]">
              Keep groceries, household plans, and everyday responsibilities
              organized with the people who matter.
            </p>
          </div>

          <div className="mt-12 space-y-5">
            {[
              "Keep shared shopping lists organized",
              "Bring your household into one Space",
              "Make everyday planning easier",
            ].map((item) => (
              <div key={item} className="flex items-center gap-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#76b900]/15 text-[#8bd20a]">
                  <Check size={15} />
                </span>
                <span className="text-sm text-[#c2cbc3]">{item}</span>
              </div>
            ))}
          </div>

          <div className="mt-16 flex items-center gap-3 border-t border-[#39413a] pt-6 text-xs text-[#89958b]">
            <ShieldCheck size={17} className="text-[#8bd20a]" />
            Your group's information is private to its members.
          </div>
        </div>

        <div className="w-full max-w-md justify-self-center">
          <div className="mb-8 flex items-center justify-between lg:hidden">
            <Link href="/" className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#76b900] text-[#171a18]">
                <House size={21} />
              </span>
              <span className="text-xl font-bold">
                Together<span className="text-[#76b900]">.</span>
              </span>
            </Link>
          </div>

          <Link
            href="/"
            className="mb-7 inline-flex items-center gap-2 text-sm text-[#aab2ac] transition hover:text-white"
          >
            <ArrowLeft size={16} />
            Back home
          </Link>

          <div className="rounded-2xl border border-[#39413a] bg-[#222723] p-7 shadow-2xl sm:p-9">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#76b900]/15 text-[#8bd20a]">
              {isSignup ? <Users size={24} /> : <House size={24} />}
            </div>

            <p className="mt-7 text-xs font-bold tracking-[0.18em] text-[#8bd20a]">
              {isSignup ? "GET STARTED" : "WELCOME BACK"}
            </p>

            <h2 className="mt-3 text-3xl font-bold tracking-tight text-white">
              {isSignup ? "Create your account." : "Sign in to Together."}
            </h2>

            <p className="mt-3 text-sm leading-7 text-[#aab2ac]">
              {isSignup
                ? "Create your account and start organizing shared life."
                : "Sign in to pick up where your group left off."}
            </p>

            <form onSubmit={submit} className="mt-8 space-y-5">
              <label className="block">
                <span className="mb-2 block text-sm font-semibold text-[#e5eae5]">
                  Email address
                </span>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-lg border border-[#485149] bg-[#191e1a] px-4 py-3.5 text-white outline-none transition placeholder:text-[#727e74] focus:border-[#76b900] focus:ring-4 focus:ring-[#76b900]/10"
                />
              </label>

              <label className="block">
                <span className="mb-2 block text-sm font-semibold text-[#e5eae5]">
                  Password
                </span>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete={
                    isSignup ? "new-password" : "current-password"
                  }
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={
                    isSignup ? "At least 8 characters" : "Enter your password"
                  }
                  className="w-full rounded-lg border border-[#485149] bg-[#191e1a] px-4 py-3.5 text-white outline-none transition placeholder:text-[#727e74] focus:border-[#76b900] focus:ring-4 focus:ring-[#76b900]/10"
                />
              </label>

              {message && (
                <p
                  role="status"
                  className="rounded-lg border border-[#8d6a30]/40 bg-[#8d6a30]/15 px-4 py-3 text-sm leading-6 text-[#f0cf91]"
                >
                  {message}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#76b900] px-5 py-4 font-bold text-[#171a18] transition hover:bg-[#8bd20a] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy
                  ? "Please wait..."
                  : isSignup
                    ? "Create account"
                    : "Sign in"}
                {!busy && <ArrowRight size={18} />}
              </button>
            </form>

            <div className="my-7 border-t border-[#39413a]" />

            <p className="text-center text-sm text-[#aab2ac]">
              {isSignup
                ? "Already have an account?"
                : "New to Together?"}{" "}
              <Link
                className="font-bold text-[#8bd20a] transition hover:text-[#a6e34d]"
                href={isSignup ? "/login" : "/signup"}
              >
                {isSignup ? "Sign in" : "Create an account"}
              </Link>
            </p>
          </div>

          <div className="mt-6 flex items-center justify-center gap-2 text-xs text-[#89958b]">
            <ShieldCheck size={15} />
            Your group's information is private to its members.
          </div>
        </div>
      </div>
    </main>
  );
>>>>>>> ac7da89 (Add grocery management and AI recipe scanner)
}
