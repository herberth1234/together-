
import Link from "next/link";
import {
  ArrowRight,
  ShoppingBasket,
  Wallet,
  ChefHat,
  Users,
  Check,
  Sparkles,
  ShieldCheck,
  House,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";

type Space = {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
};

type MembershipRow = {
  spaces: Space | Space[] | null;
};

export default async function HomePage() {
  let user: { email?: string } | null = null;
  let spaces: Space[] = [];

  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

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
          const space = Array.isArray(m.spaces)
            ? m.spaces[0]
            : m.spaces;

          return space ? [space] : [];
        });
      }
    } catch {
      // Keep the landing page available if Supabase is unavailable.
    }
  }

  return (
<<<<<<< HEAD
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
=======
    <main className="min-h-screen bg-[#f6f7f5] text-[#191d19]">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#171a18] text-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 sm:px-8">
          <Link href="/" className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#76b900] text-[#171a18]">
              <House size={21} />
            </span>
            <span className="text-xl font-bold tracking-tight">
              Together<span className="text-[#76b900]">.</span>
            </span>
>>>>>>> ac7da89 (Add grocery management and AI recipe scanner)
          </Link>

          <nav className="hidden items-center gap-8 text-sm text-[#c5cbc6] md:flex">
            <a href="#features" className="transition hover:text-white">
              Features
            </a>
            <a href="#how-it-works" className="transition hover:text-white">
              How it works
            </a>
          </nav>

          <div className="flex items-center gap-3">
            {user && (
              <span className="hidden max-w-48 truncate text-sm text-[#aab2ac] lg:block">
                {user.email}
              </span>
            )}

            <Link
              href={user ? "/spaces" : "/login"}
              className="inline-flex items-center gap-2 rounded-lg bg-[#76b900] px-5 py-2.5 text-sm font-bold text-[#171a18] transition hover:bg-[#8bd20a]"
            >
              {user ? "Open app" : "Sign in"}
              <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </header>

<<<<<<< HEAD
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
=======
      <section className="relative overflow-hidden bg-[#171a18] text-white">
        <div className="pointer-events-none absolute -right-40 -top-40 h-[600px] w-[600px] rounded-full bg-[#76b900]/10 blur-[120px]" />
        <div className="pointer-events-none absolute -bottom-64 left-1/3 h-[450px] w-[450px] rounded-full bg-[#76b900]/5 blur-[100px]" />

        <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-5 py-20 sm:px-8 sm:py-28 lg:grid-cols-2 lg:gap-20">
          <div>
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-[#76b900]/30 bg-[#76b900]/10 px-4 py-2 text-xs font-semibold tracking-wide text-[#a6e34d]">
              <Sparkles size={14} />
              A BETTER WAY TO LIVE TOGETHER
            </div>

            <h1 className="max-w-2xl text-5xl font-bold leading-[1.08] tracking-[-0.055em] sm:text-6xl lg:text-7xl">
              Why do it alone when you can
              <span className="block text-[#8bd20a]">
                share your worries?
              </span>
            </h1>

            <p className="mt-7 max-w-xl text-base leading-8 text-[#b2bbb4] sm:text-lg">
              Groceries, household expenses, and everyday planning — bring
              everything together in one place. Less confusion, fewer
              forgotten things, and more control over shared living.
            </p>

            <div className="mt-9 flex flex-wrap gap-3">
              <Link
                href={user ? "/spaces" : "/signup"}
                className="inline-flex items-center gap-3 rounded-lg bg-[#76b900] px-7 py-4 font-bold text-[#171a18] transition hover:-translate-y-0.5 hover:bg-[#8bd20a]"
              >
                {user ? "Go to your Spaces" : "Get started for free"}
                <ArrowRight size={18} />
              </Link>

              <Link
                href={user ? "/spaces" : "/login"}
                className="inline-flex items-center rounded-lg border border-[#505750] px-7 py-4 font-semibold text-white transition hover:border-white hover:bg-white/5"
              >
                {user ? "View your dashboard" : "I have an account"}
              </Link>
            </div>

            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-[#aab2ac]">
              <span className="flex items-center gap-2">
                <Check size={16} className="text-[#8bd20a]" />
                Shared household spaces
              </span>
              <span className="flex items-center gap-2">
                <Check size={16} className="text-[#8bd20a]" />
                Invite your people
              </span>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-xl">
            <div className="absolute -inset-5 rounded-3xl bg-[#76b900]/10 blur-2xl" />

            <div className="relative overflow-hidden rounded-2xl border border-[#39413a] bg-[#222723] shadow-2xl">
              <div className="flex items-center justify-between border-b border-[#39413a] px-6 py-5">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#76b900] text-[#171a18]">
                    <House size={20} />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-white">
                      Apartment 4B
                    </p>
                    <p className="text-xs text-[#9da89f]">
                      Shared household
                    </p>
                  </div>
                </div>
                <span className="rounded-full border border-[#76b900]/30 bg-[#76b900]/10 px-3 py-1.5 text-xs font-semibold text-[#a6e34d]">
                  Demo preview
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 p-5">
                <div className="rounded-xl border border-[#3b463d] bg-[#29332b] p-4">
                  <div className="flex items-center justify-between">
                    <Wallet size={20} className="text-[#8bd20a]" />
                    <span className="text-xs text-[#aab2ac]">Expenses</span>
                  </div>
                  <p className="mt-6 text-2xl font-bold text-white">
                    $240.50
                  </p>
                  <p className="mt-1 text-xs text-[#aab2ac]">
                    Shared household spending
                  </p>
                </div>

                <div className="rounded-xl border border-[#3b463d] bg-[#29332b] p-4">
                  <div className="flex items-center justify-between">
                    <ShoppingBasket size={20} className="text-[#8bd20a]" />
                    <span className="text-xs text-[#aab2ac]">Groceries</span>
                  </div>
                  <p className="mt-6 text-2xl font-bold text-white">
                    7 items
                  </p>
                  <p className="mt-1 text-xs text-[#aab2ac]">
                    On your shopping list
                  </p>
                </div>
              </div>

              <div className="mx-5 mb-5 rounded-xl border border-[#3b463d] bg-[#1d221e] p-5">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-bold text-white">
                      Shopping list
                    </p>
                    <p className="mt-1 text-xs text-[#aab2ac]">
                      A shared list for everyone
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[#8bd20a]">
                    2 of 5 done
                  </span>
                </div>

                {[
                  "Milk",
                  "Eggs",
                  "Chicken breast",
                  "Rice",
                  "Paper towels",
                ].map((item, index) => (
                  <div
                    key={item}
                    className="flex items-center gap-3 border-b border-[#343b35] py-3 last:border-0"
                  >
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                        index < 2
                          ? "border-[#76b900] bg-[#76b900] text-[#171a18]"
                          : "border-[#59645b]"
                      }`}
                    >
                      {index < 2 && <Check size={12} />}
                    </span>
                    <span
                      className={`text-sm ${
                        index < 2
                          ? "text-[#78847a] line-through"
                          : "text-[#e3e8e3]"
                      }`}
                    >
                      {item}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between border-t border-[#39413a] px-6 py-4">
                <span className="flex items-center gap-2 text-xs text-[#aab2ac]">
                  <Users size={15} />
                  Made for shared living
                </span>
                <span className="text-xs font-semibold text-[#8bd20a]">
                  Together.
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="border-b border-[#e5e9e3] bg-white">
        <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8">
          <div className="max-w-2xl">
            <p className="text-xs font-bold tracking-[0.18em] text-[#659f00]">
              EVERYTHING IN ONE PLACE
            </p>
            <h2 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
              A simpler way to manage a shared home.
            </h2>
            <p className="mt-4 leading-7 text-[#6d786f]">
              Stop switching between messages, notes, and spreadsheets.
              Keep the everyday essentials organized with your group.
            </p>
          </div>

          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {[
              {
                icon: ShoppingBasket,
                number: "01",
                title: "Groceries that stay organized",
                description:
                  "Build shared shopping lists, add quantities, and keep track of what has already been purchased.",
              },
              {
                icon: Wallet,
                number: "02",
                title: "Household expenses",
                description:
                  "Keep shared costs organized and make it easier to understand household spending.",
              },
              {
                icon: ChefHat,
                number: "03",
                title: "Make more with what you have",
                description:
                  "Explore ways to turn available ingredients into meals and plan what to buy next.",
              },
            ].map((feature) => (
              <div
                key={feature.number}
                className="group rounded-xl border border-[#e4e9e2] bg-[#fafbf9] p-7 transition hover:-translate-y-1 hover:border-[#a9ce72] hover:bg-white hover:shadow-lg"
              >
                <div className="flex items-center justify-between">
                  <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#eaf3df] text-[#659f00] transition group-hover:bg-[#76b900] group-hover:text-[#171a18]">
                    <feature.icon size={23} />
                  </span>
                  <span className="text-xs font-bold tracking-widest text-[#a4ada3]">
                    {feature.number}
                  </span>
                </div>
                <h3 className="mt-7 text-lg font-bold">
                  {feature.title}
                </h3>
                <p className="mt-3 text-sm leading-7 text-[#6d786f]">
                  {feature.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="how-it-works" className="bg-[#f6f7f5]">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 sm:px-8 lg:grid-cols-2">
          <div>
            <p className="text-xs font-bold tracking-[0.18em] text-[#659f00]">
              GET YOUR GROUP STARTED
            </p>
            <h2 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
              Better organized starts with one shared Space.
            </h2>
            <p className="mt-4 max-w-lg leading-7 text-[#6d786f]">
              Create a Space for your home, invite the people you live with,
              and start organizing the things you share.
            </p>
            <Link
              href={user ? "/spaces" : "/signup"}
              className="mt-8 inline-flex items-center gap-2 rounded-lg bg-[#76b900] px-6 py-3.5 font-bold text-[#171a18] transition hover:bg-[#8bd20a]"
            >
              {user ? "Open your Spaces" : "Create your account"}
              <ArrowRight size={17} />
            </Link>
          </div>

          <div className="space-y-4">
            {[
              {
                number: "01",
                title: "Create your Space",
                text: "Set up a shared home or group in just a few steps.",
              },
              {
                number: "02",
                title: "Invite your people",
                text: "Bring roommates, friends, or family into the Space.",
              },
              {
                number: "03",
                title: "Start organizing",
                text: "Manage shared groceries and household essentials together.",
              },
            ].map((step) => (
              <div
                key={step.number}
                className="flex gap-5 rounded-xl border border-[#e2e8df] bg-white p-5"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#eaf3df] text-sm font-bold text-[#659f00]">
                  {step.number}
                </span>
                <div>
                  <h3 className="font-bold">{step.title}</h3>
                  <p className="mt-1 text-sm leading-6 text-[#6d786f]">
                    {step.text}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-[#171a18] px-5 py-16 text-center text-white sm:px-8">
        <ShieldCheck size={30} className="mx-auto text-[#8bd20a]" />
        <h2 className="mt-5 text-3xl font-bold tracking-tight">
          Make shared living feel easier.
        </h2>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-7 text-[#aab2ac]">
          One place for the things you manage together. Start building a more
          organized household with Together.
        </p>
        <Link
          href={user ? "/spaces" : "/signup"}
          className="mt-7 inline-flex items-center gap-2 rounded-lg bg-[#76b900] px-7 py-3.5 font-bold text-[#171a18] transition hover:bg-[#8bd20a]"
        >
          {user ? "Open Together" : "Get started"}
          <ArrowRight size={17} />
        </Link>
      </section>

      <footer className="border-t border-[#303730] bg-[#171a18] text-[#aab2ac]">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-4 px-5 py-7 text-sm sm:flex-row sm:items-center sm:px-8">
          <Link href="/" className="font-bold text-white">
            Together<span className="text-[#76b900]">.</span>
          </Link>
          <span className="text-xs">
            Why do it alone? © 2026 Together.
          </span>
          <Link
            href={user ? "/spaces" : "/login"}
            className="transition hover:text-white"
          >
            {user ? "Your Spaces" : "Sign in"}
          </Link>
        </div>
      </footer>
>>>>>>> ac7da89 (Add grocery management and AI recipe scanner)
    </main>
  );
}
