
"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Plus,
  Users,
  Home,
  LogOut,
  Copy,
  Check,
  KeyRound,
  X,
  ArrowRight,
  Sparkles,
  Building2,
  ShieldCheck,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Space = {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  role: string;
};

type JoinStatus = "joined" | "already_member";
type JoinRow = { space_id: string; status: JoinStatus };
type JoinResult = { spaceId: string; status: JoinStatus };
type InviteRow = { invite_code: string; expires_at: string };

type ShownInvite = {
  code: string;
  expiresAt: string;
  copied: boolean;
};

const SIGNED_OUT_MESSAGE = "You must be signed in.";
const GENERIC_JOIN_ERROR = "Couldn't join the Space. Please try again.";
const UNCONFIRMED_JOIN_MESSAGE =
  "We couldn't confirm the result. Check your Spaces list before trying again.";
const GENERIC_INVITE_ERROR =
  "Couldn't get an invite code. Please try again.";

function isJoinRow(value: unknown): value is JoinRow {
  if (typeof value !== "object" || value === null) return false;

  const row = value as Record<string, unknown>;

  return (
    typeof row.space_id === "string" &&
    (row.status === "joined" || row.status === "already_member")
  );
}

function isInviteRow(value: unknown): value is InviteRow {
  if (typeof value !== "object" || value === null) return false;

  const row = value as Record<string, unknown>;

  return (
    typeof row.invite_code === "string" &&
    row.invite_code.length > 0 &&
    typeof row.expires_at === "string"
  );
}

function formatExpiry(expiresAt: string): string {
  const date = new Date(expiresAt);

  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      });
}

const spaceCardId = (spaceId: string) => `space-${spaceId}`;

export default function SpacesClient({
  email,
  initialSpaces,
}: {
  email: string;
  initialSpaces: Space[];
}) {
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

  const joinedSpace = joinResult
    ? spaces.find((space) => space.id === joinResult.spaceId)
    : undefined;

  const highlightId = joinedSpace?.id ?? "";

  useEffect(() => {
    if (!joinResult || scrolledFor.current === joinResult.spaceId) return;
    if (!spaces.some((space) => space.id === joinResult.spaceId)) return;

    scrolledFor.current = joinResult.spaceId;

    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    const card = document.getElementById(
      spaceCardId(joinResult.spaceId)
    );

    card?.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "center",
    });

    card?.focus({ preventScroll: true });
  }, [spaces, joinResult]);

  async function createSpace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setBusy(true);
    setError("");

    try {
      const supabase = createClient();

      const { error: createError } = await supabase.rpc("create_space", {
        space_name: name.trim(),
        space_description: description.trim() || null,
      });

      if (createError) throw createError;

      setName("");
      setDescription("");
      setShowCreate(false);

      router.refresh();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Couldn't create the Space."
      );
    } finally {
      setBusy(false);
    }
  }

  async function joinSpace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmed = code.trim();

    if (!trimmed) {
      setJoinError("Enter an invite code.");
      return;
    }

    setJoining(true);
    setJoinError("");
    setJoinResult(null);
    scrolledFor.current = null;

    try {
      const supabase = createClient();

      const { data, error: rpcError, status } = await supabase.rpc(
        "join_space_with_code",
        { code: trimmed }
      );

      if (rpcError || status === 401) {
        if (
          status === 401 ||
          rpcError?.code === "42501" ||
          rpcError?.message === SIGNED_OUT_MESSAGE
        ) {
          router.push("/login");
          return;
        }

        setJoinError(
          rpcError?.code === "P0001" && rpcError.message
            ? rpcError.message
            : GENERIC_JOIN_ERROR
        );

        return;
      }

      const row: unknown = Array.isArray(data) ? data[0] : data;

      if (!isJoinRow(row)) {
        setJoinError(UNCONFIRMED_JOIN_MESSAGE);
        router.refresh();
        return;
      }

      setJoinResult({
        spaceId: row.space_id,
        status: row.status,
      });

      setCode("");
      setShowJoin(false);

      joinToggleRef.current?.focus();

      router.refresh();
    } catch {
      setJoinError(GENERIC_JOIN_ERROR);
    } finally {
      setJoining(false);
    }
  }

  function toggleJoin() {
    setShowJoin((value) => !value);
    setJoinError("");
  }

  async function signOut() {
    const supabase = createClient();

    await supabase.auth.signOut();

    router.push("/");
    router.refresh();
  }

  async function copyInvite(spaceId: string) {
    if (invitesInFlight.current.has(spaceId)) return;

    invitesInFlight.current.add(spaceId);

    setInviting((previous) => ({
      ...previous,
      [spaceId]: true,
    }));

    setError("");

    try {
      const supabase = createClient();

      const { data, error: rpcError, status } = await supabase.rpc(
        "create_space_invite",
        { target_space_id: spaceId }
      );

      if (rpcError || status === 401) {
        if (
          status === 401 ||
          rpcError?.code === "42501" ||
          rpcError?.message === SIGNED_OUT_MESSAGE
        ) {
          router.push("/login");
          return;
        }

        setError(rpcError?.message || GENERIC_INVITE_ERROR);
        return;
      }

      const row: unknown = Array.isArray(data) ? data[0] : data;

      if (!isInviteRow(row)) {
        setError("Invite was created, but no code was returned.");
        return;
      }

      let didCopy = false;

      try {
        await navigator.clipboard.writeText(row.invite_code);
        didCopy = true;
      } catch {
        didCopy = false;
      }

      setInvites((previous) => ({
        ...previous,
        [spaceId]: {
          code: row.invite_code,
          expiresAt: row.expires_at,
          copied: didCopy,
        },
      }));

      if (didCopy) {
        setCopied(spaceId);

        window.setTimeout(() => {
          setCopied((current) =>
            current === spaceId ? "" : current
          );
        }, 2200);
      }
    } catch {
      setError(GENERIC_INVITE_ERROR);
    } finally {
      invitesInFlight.current.delete(spaceId);

      setInviting((previous) => {
        const next = { ...previous };
        delete next[spaceId];
        return next;
      });
    }
  }

  let notice = "";

  if (joinResult) {
    if (joinResult.status === "joined") {
      notice = joinedSpace
        ? `You joined ${joinedSpace.name}.`
        : "You joined the Space.";
    } else {
      notice = joinedSpace
        ? `You're already a member of ${joinedSpace.name}.`
        : "You're already a member of this Space.";
    }
  }

  return (
    <main className="min-h-screen bg-[#f4f6f3] text-[#202820]">
      <header className="border-b border-white/10 bg-[#202820] text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
          <Link href="/" className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#76b900] text-[#202820]">
              <Users size={21} />
            </span>
            <span className="text-xl font-bold tracking-tight">
              Together<span className="text-[#76b900]">.</span>
            </span>
          </Link>

          <div className="flex items-center gap-4">
            <span className="hidden max-w-[220px] truncate text-sm text-white/60 sm:inline">
              {email}
            </span>

            <button
              onClick={signOut}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm font-medium text-white/80 transition hover:border-white/30 hover:bg-white/10 hover:text-white"
            >
              <LogOut size={16} />
              Sign out
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
        <Link
          href="/"
          className="mb-8 inline-flex items-center gap-2 text-sm font-medium text-[#718071] transition hover:text-[#39875a]"
        >
          <ArrowLeft size={16} />
          Back to home
        </Link>

        <section className="relative overflow-hidden rounded-3xl bg-[#202820] px-6 py-8 text-white sm:px-10 sm:py-10">
          <div className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full border-[45px] border-[#76b900]/10" />
          <div className="pointer-events-none absolute -bottom-32 right-40 h-64 w-64 rounded-full bg-[#76b900]/10 blur-3xl" />

          <div className="relative flex flex-col justify-between gap-8 md:flex-row md:items-end">
            <div className="max-w-2xl">
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#76b900]/30 bg-[#76b900]/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-[#a8df4c]">
                <Sparkles size={14} />
                Your shared spaces
              </div>

              <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
                Good to have you
                <span className="text-[#76b900]"> together.</span>
              </h1>

              <p className="mt-4 max-w-xl text-base leading-7 text-white/65">
                Bring your people, plans, and everyday essentials into one
                shared space. Start something new or join a group that's
                already yours.
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap gap-3">
              <button
                ref={joinToggleRef}
                onClick={toggleJoin}
                aria-expanded={showJoin}
                aria-controls="join-space-form"
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
              >
                <KeyRound size={17} />
                Join a Space
              </button>

              <button
                onClick={() => setShowCreate((value) => !value)}
                className="inline-flex items-center gap-2 rounded-xl bg-[#76b900] px-5 py-3 text-sm font-bold text-[#202820] transition hover:bg-[#8bd10b]"
              >
                <Plus size={18} />
                Create a Space
              </button>
            </div>
          </div>

          <div className="relative mt-9 flex flex-wrap items-center gap-x-7 gap-y-3 border-t border-white/10 pt-5 text-sm text-white/55">
            <span className="inline-flex items-center gap-2">
              <Home size={15} className="text-[#76b900]" />
              {spaces.length} {spaces.length === 1 ? "Space" : "Spaces"}
            </span>
            <span className="inline-flex items-center gap-2">
              <ShieldCheck size={15} className="text-[#76b900]" />
              Private to your members
            </span>
          </div>
        </section>

        {error && (
          <p
            role="alert"
            className="mt-6 rounded-xl border border-[#f1d1c2] bg-[#fff0e8] px-4 py-3 text-sm text-[#99502e]"
          >
            {error}
          </p>
        )}

        <div aria-live="polite" aria-atomic="true">
          {notice && (
            <div className="mt-6 flex items-start justify-between gap-3 rounded-xl border border-[#cfe5d5] bg-[#eef7f0] px-4 py-3 text-sm text-[#2f744c]">
              <p className="flex items-center gap-2 font-medium">
                <Check size={16} />
                {notice}
              </p>

              <button
                type="button"
                onClick={() => setJoinResult(null)}
                aria-label="Dismiss notice"
                className="rounded-full p-1 transition hover:bg-[#e1f1e5]"
              >
                <X size={16} />
              </button>
            </div>
          )}
        </div>

        <div className="mt-9 grid gap-5 lg:grid-cols-2">
          {showJoin && (
            <form
              id="join-space-form"
              onSubmit={joinSpace}
              noValidate
              className="rounded-2xl border border-[#e1e7df] bg-white p-6 shadow-sm"
            >
              <div className="flex items-start justify-between">
                <div>
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#edf3e7] text-[#568d24]">
                    <KeyRound size={20} />
                  </span>
                  <h2 className="mt-4 text-xl font-bold">Join a Space</h2>
                  <p className="mt-1 text-sm leading-6 text-[#718071]">
                    Enter the invite code shared with you.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={toggleJoin}
                  aria-label="Close join form"
                  className="rounded-lg p-2 text-[#718071] transition hover:bg-[#f1f4ef]"
                >
                  <X size={18} />
                </button>
              </div>

              <label
                htmlFor="invite-code"
                className="mt-6 block text-sm font-semibold"
              >
                Invite code
              </label>

              <input
                id="invite-code"
                name="code"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  if (joinError) setJoinError("");
                }}
                maxLength={32}
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                placeholder="e.g. 7K3QX9MZ"
                className="mt-2 w-full rounded-xl border border-[#dce4d9] bg-[#f9faf8] px-4 py-3 font-mono uppercase tracking-wider outline-none transition focus:border-[#76b900] focus:ring-4 focus:ring-[#76b900]/10"
              />

              {joinError && (
                <p
                  role="alert"
                  className="mt-3 rounded-lg bg-[#fff0e8] px-3 py-2.5 text-sm text-[#99502e]"
                >
                  {joinError}
                </p>
              )}

              <div className="mt-5 flex flex-wrap gap-3">
                <button
                  disabled={joining || !code.trim()}
                  className="rounded-xl bg-[#202820] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#354235] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {joining ? "Joining..." : "Join Space"}
                </button>

                <button
                  type="button"
                  onClick={toggleJoin}
                  className="rounded-xl border border-[#dce4d9] px-5 py-3 text-sm font-semibold text-[#526052] transition hover:bg-[#f4f6f3]"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {showCreate && (
            <form
              onSubmit={createSpace}
              className="rounded-2xl border border-[#e1e7df] bg-white p-6 shadow-sm"
            >
              <div className="flex items-start justify-between">
                <div>
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#76b900]/10 text-[#568d24]">
                    <Plus size={21} />
                  </span>
                  <h2 className="mt-4 text-xl font-bold">
                    Create a new Space
                  </h2>
                  <p className="mt-1 text-sm leading-6 text-[#718071]">
                    Set up a shared place for your group.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  aria-label="Close create form"
                  className="rounded-lg p-2 text-[#718071] transition hover:bg-[#f1f4ef]"
                >
                  <X size={18} />
                </button>
              </div>

              <label className="mt-6 block text-sm font-semibold">
                Space name
                <input
                  required
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Apartment 4B, Family, Beach trip..."
                  className="mt-2 w-full rounded-xl border border-[#dce4d9] bg-[#f9faf8] px-4 py-3 font-normal outline-none transition focus:border-[#76b900] focus:ring-4 focus:ring-[#76b900]/10"
                />
              </label>

              <label className="mt-4 block text-sm font-semibold">
                Description{" "}
                <span className="font-normal text-[#89958b]">
                  (optional)
                </span>
                <input
                  maxLength={180}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="A little note about this Space"
                  className="mt-2 w-full rounded-xl border border-[#dce4d9] bg-[#f9faf8] px-4 py-3 font-normal outline-none transition focus:border-[#76b900] focus:ring-4 focus:ring-[#76b900]/10"
                />
              </label>

              <div className="mt-5 flex flex-wrap gap-3">
                <button
                  disabled={busy}
                  className="rounded-xl bg-[#76b900] px-5 py-3 text-sm font-bold text-[#202820] transition hover:bg-[#8bd10b] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy ? "Creating..." : "Create Space"}
                </button>

                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-xl border border-[#dce4d9] px-5 py-3 text-sm font-semibold text-[#526052] transition hover:bg-[#f4f6f3]"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>

        <section className="mt-10">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#73914f]">
                Your groups
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight">
                Your Spaces
              </h2>
            </div>
            {spaces.length > 0 && (
              <span className="text-sm text-[#718071]">
                Select a Space to open it
              </span>
            )}
          </div>

          {spaces.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#cbd6c6] bg-white px-6 py-16 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#edf3e7] text-[#568d24]">
                <Building2 size={28} />
              </div>

              <h3 className="mt-5 text-xl font-bold">
                Your first Space starts here
              </h3>

              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#718071]">
                Create a Space for your apartment, family, or next trip.
                Invite everyone who shares it with you and start organizing
                things together.
              </p>

              <div className="mt-7 flex flex-wrap justify-center gap-3">
                <button
                  onClick={() => setShowCreate(true)}
                  className="rounded-xl bg-[#76b900] px-5 py-3 text-sm font-bold text-[#202820] transition hover:bg-[#8bd10b]"
                >
                  <Plus size={17} className="mr-2 inline" />
                  Create your first Space
                </button>

                <button
                  onClick={() => {
                    setShowJoin(true);
                    setJoinError("");
                  }}
                  className="rounded-xl border border-[#dce4d9] px-5 py-3 text-sm font-semibold text-[#526052] transition hover:bg-[#f4f6f3]"
                >
                  <KeyRound size={16} className="mr-2 inline" />
                  I have an invite code
                </button>
              </div>
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {spaces.map((space) => (
                <article
                  key={space.id}
                  id={spaceCardId(space.id)}
                  tabIndex={-1}
                  aria-current={
                    highlightId === space.id ? "true" : undefined
                  }
                  className={`group flex flex-col rounded-2xl border bg-white p-5 transition duration-200 hover:-translate-y-1 hover:shadow-[0_18px_40px_-28px_rgba(32,40,32,.35)] ${
                    highlightId === space.id
                      ? "border-[#76b900] ring-4 ring-[#76b900]/15"
                      : "border-[#e1e7df] hover:border-[#b8ce9e]"
                  }`}
                >
                  <Link
                    href={`/spaces/${space.id}/groceries`}
                    aria-label={`Open ${space.name}`}
                    className="block flex-1 rounded-xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#76b900]/20"
                  >
                    <div className="flex items-start justify-between">
                      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#edf3e7] text-[#568d24] transition group-hover:bg-[#76b900] group-hover:text-[#202820]">
                        <Home size={22} />
                      </span>

                      <span className="rounded-full bg-[#f1f4ef] px-3 py-1.5 text-xs font-semibold capitalize text-[#657365]">
                        {space.role}
                      </span>
                    </div>

                    <h3 className="mt-6 text-xl font-bold tracking-tight text-[#202820] transition group-hover:text-[#568d24]">
                      {space.name}
                    </h3>

                    <p className="mt-2 min-h-10 text-sm leading-6 text-[#718071]">
                      {space.description ||
                        "A shared Space for your group."}
                    </p>

                    <div className="mt-6 flex items-center justify-between border-t border-[#edf0eb] pt-4">
                      <span className="text-xs text-[#89958b]">
                        Created{" "}
                        {new Date(space.created_at).toLocaleDateString()}
                      </span>

                      <span className="inline-flex items-center gap-2 text-sm font-bold text-[#568d24]">
                        Open Space
                        <ArrowRight
                          size={16}
                          className="transition group-hover:translate-x-1"
                        />
                      </span>
                    </div>
                  </Link>

                  <div className="mt-4 flex items-center justify-between border-t border-[#edf0eb] pt-4">
                    <span className="text-xs font-medium text-[#89958b]">
                      Invite members
                    </span>

                    <button
                      type="button"
                      onClick={() => copyInvite(space.id)}
                      disabled={inviting[space.id] === true}
                      aria-busy={
                        inviting[space.id] === true ? true : undefined
                      }
                      className="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-semibold text-[#568d24] transition hover:bg-[#edf3e7] disabled:cursor-wait disabled:opacity-60"
                    >
                      {copied === space.id ? (
                        <Check size={15} />
                      ) : (
                        <Copy size={15} />
                      )}

                      {inviting[space.id]
                        ? "Getting code..."
                        : copied === space.id
                          ? "Copied code"
                          : "Invite people"}
                    </button>
                  </div>

                  <div aria-live="polite" aria-atomic="true">
                    {invites[space.id] &&
                      (() => {
                        const invite = invites[space.id];
                        const expiry = formatExpiry(invite.expiresAt);

                        return (
                          <div className="mt-3 rounded-xl border border-[#dce8d5] bg-[#f4f8ef] p-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <KeyRound
                                size={14}
                                className="text-[#568d24]"
                              />
                              <span className="text-xs font-medium text-[#718071]">
                                Invite code
                              </span>
                              <span className="select-all font-mono text-sm font-bold tracking-wider text-[#202820]">
                                {invite.code}
                              </span>
                            </div>

                            <p className="mt-2 text-xs text-[#718071]">
                              {invite.copied
                                ? "Copied to clipboard"
                                : "Copy the code manually"}
                              {expiry ? ` · Expires ${expiry}` : ""}
                            </p>
                          </div>
                        );
                      })()}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <footer className="mt-12 flex flex-col items-center justify-between gap-3 border-t border-[#e1e7df] pt-6 text-xs text-[#89958b] sm:flex-row">
          <span>
            Together<span className="font-bold text-[#76b900]">.</span>{" "}
            Shared life, less spending.
          </span>
          <span className="inline-flex items-center gap-2">
            <ShieldCheck size={14} />
            Only members of a Space can see its shared information.
          </span>
        </footer>
      </div>
    </main>
  );
}
