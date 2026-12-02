import Link from "next/link";
import { ArrowRight, ShoppingBasket, Wallet, ChefHat, Users, Check, Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/server";

type Space = { id: string; name: string; description: string | null; created_at: string };
// space_members.space_id -> spaces is many-to-one, so PostgREST returns an object (or null);
// the untyped client infers an array, so accept both shapes.
type MembershipRow = { spaces: Space | Space[] | null };

export default async function HomePage() {
  let user: { email?: string } | null = null;
  let spaces: Space[] = [];
  const configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

  if (configured) {
    try {
      const supabase = await createClient();
      const { data } = await supabase.auth.getUser();
      user = data.user ? { email: data.user.email } : null;
      if (user) {
        const { data: memberships } = await supabase
          .from("space_members")
          .select("spaces(id,name,description,created_at)")
          .order("created_at", { ascending: false });
        spaces = (memberships ?? []).flatMap((m: MembershipRow) => {
          const space = Array.isArray(m.spaces) ? m.spaces[0] : m.spaces;
          return space ? [space] : [];
        });
      }
    } catch { /* The setup screen below explains missing configuration. */ }
  }

  return (
    <main className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5 text-xl font-bold tracking-tight">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sage text-primary"><Users size={21}/></span>
          Together
        </Link>
        <div className="flex items-center gap-3">
          {user ? <span className="hidden text-sm text-muted sm:inline">{user.email}</span> : null}
          <Link href={user ? "/spaces" : "/login"} className="rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-primary-dark">
            {user ? "Open app" : "Sign in"}
          </Link>
        </div>
      </header>

      <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-16 pt-10 sm:px-8 lg:grid-cols-[1.1fr_.9fr] lg:pb-24 lg:pt-20">
        <div>
          <div className="mb-5 inline-flex items-center gap-2 rounded-full bg-sage px-3.5 py-2 text-xs font-semibold text-primary"><Sparkles size={14}/> A little more organized, together</div>
          <h1 className="max-w-xl text-5xl font-bold leading-[1.08] tracking-[-.045em] sm:text-6xl">Shared life.<br/><span className="text-primary">Less spending.</span></h1>
          <p className="mt-6 max-w-lg text-lg leading-8 text-muted">Keep the groceries, household expenses, and everyday plans in one simple place. Made for roommates, families, and friends.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/signup" className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3.5 font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-primary-dark">Get started <ArrowRight size={17}/></Link>
            <Link href="/login" className="rounded-full border border-line-strong bg-card px-6 py-3.5 font-semibold text-ink transition hover:bg-mist">I have an account</Link>
          </div>
          <div className="mt-9 flex items-center gap-2 text-sm text-muted"><Check size={16} className="text-primary"/> Free to get started · Invite your people</div>
        </div>

        <div className="rounded-[2rem] border border-line bg-card p-5 shadow-[0_20px_70px_-45px_rgba(42,78,52,.3)] sm:p-7">
          <p className="mb-5 rounded-xl bg-honey px-4 py-2.5 text-center text-sm font-semibold text-honey-ink">Example only. This is not your data.</p>
          <div className="flex items-center justify-between">
            <div><p className="text-sm text-muted">Example home</p><h2 className="mt-1 text-xl font-bold">Apartment 4B</h2></div>
            <span className="rounded-full bg-sage px-3 py-1.5 text-xs font-semibold text-primary">4 members</span>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-sky p-4"><Wallet className="text-sky-ink"/><p className="mt-4 text-xs text-muted">Example balance</p><p className="mt-1 text-2xl font-bold text-sky-ink">$42.50</p><p className="mt-1 text-xs text-muted">You&apos;re owed</p></div>
            <div className="rounded-2xl bg-sage p-4"><ShoppingBasket className="text-primary"/><p className="mt-4 text-xs text-muted">Example list</p><p className="mt-1 text-2xl font-bold text-primary-dark">7 items</p><p className="mt-1 text-xs text-muted">3 already bought</p></div>
          </div>
          <div className="mt-4 rounded-2xl border border-line p-4">
            <div className="flex items-center justify-between"><h3 className="font-semibold">Example items</h3><span className="text-xs text-muted">3 of 5 done</span></div>
            {["Milk · 1 gallon","Eggs · 12 count","Chicken breast · 2 lb","Rice · 5 lb","Paper towels"].map((item, i) => <div key={item} className="flex items-center gap-3 border-b border-line py-3 last:border-0"><span className={`flex h-5 w-5 items-center justify-center rounded-full border ${i < 2 ? "border-primary bg-primary text-white" : "border-line-strong"}`}>{i < 2 ? <Check size={12}/> : null}</span><span className={`text-sm ${i < 2 ? "text-faint line-through" : "text-ink"}`}>{item}</span></div>)}
          </div>
          <div className="mt-4 flex items-center gap-3 rounded-2xl bg-mist p-4"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-lavender text-lavender-ink"><ChefHat size={20}/></span><div><p className="text-sm font-semibold">What&apos;s in the fridge?</p><p className="text-xs text-muted">Find something good to cook.</p></div><ArrowRight size={17} className="ml-auto text-muted"/></div>
        </div>
      </section>

      <section className="border-y border-line bg-card">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-10 sm:grid-cols-3 sm:px-8">
          {[{icon:ShoppingBasket,tint:"bg-sage text-primary",title:"Keep lists together",desc:"Everyone can add what the house needs."},{icon:Wallet,tint:"bg-sky text-sky-ink",title:"Split costs fairly",desc:"Know who paid and who owes what."},{icon:ChefHat,tint:"bg-lavender text-lavender-ink",title:"Make more with less",desc:"Turn the ingredients you have into meals."}].map((feature) => <div key={feature.title} className="flex gap-4"><span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${feature.tint}`}><feature.icon size={21}/></span><div><h3 className="font-semibold">{feature.title}</h3><p className="mt-1 text-sm leading-6 text-muted">{feature.desc}</p></div></div>)}
        </div>
      </section>
      <footer className="mx-auto max-w-6xl px-5 py-8 text-xs text-faint sm:px-8">Together · Shared life, less spending.</footer>
    </main>
  );
}
