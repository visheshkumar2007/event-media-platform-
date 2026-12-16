"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { supabase } from "../lib/supabase";
import NotificationBell from "../components/NotificationBell";

type UserProfile = {
  id: string;
  full_name: string;
  email: string;
  role: string;
};

type EventItem = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  event_date: string;
  club_name: string;
  visibility: "public" | "private";
  created_by: string | null;
};

type SortField = "event_date" | "title" | "category";

/*
 * Look & feel
 * Darkroom palette: the page is a dark room, every event is a print.
 * room   #0C0B0A    print cream #F4EFE6
 * edge   #2A261F    muted       #A39B8C
 * film base #14120F saffron     #F2B33D
 * Each category has its own dye colour (see THEMES).
 */

const DISPLAY = "font-[family-name:var(--font-syne)]";
const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F2B33D]";
const INPUT =
  "mt-1.5 w-full rounded-xl border border-[#2E2A24] bg-[#0C0B0A] px-3.5 py-2.5 text-sm text-[#F4EFE6] [color-scheme:dark] placeholder:text-[#6F675A] outline-none transition focus:border-[#F2B33D] focus:ring-2 focus:ring-[#F2B33D]/25";

const GRAIN =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.8' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")";

const THEMES: Record<string, { c1: string; c2: string }> = {
  Cultural: { c1: "#E9677F", c2: "#5B2A6B" },
  Trip: { c1: "#3FB8A5", c2: "#123B4A" },
  Workshop: { c1: "#A78BDB", c2: "#2B2352" },
  Competition: { c1: "#FF7A45", c2: "#7A1F2B" },
  Photoshoot: { c1: "#7DB7E8", c2: "#1B2F4A" },
  Party: { c1: "#F2B33D", c2: "#7A3B12" },
};

const FALLBACK_THEME = { c1: "#D8CFC0", c2: "#3A3329" };
const STRIP_CATEGORIES = Object.keys(THEMES);

const SORTS: { value: SortField; label: string }[] = [
  { value: "event_date", label: "Newest" },
  { value: "title", label: "Name A-Z" },
  { value: "category", label: "Category" },
];

/*
 * Showcase photos: drop images into /public/showcase/ using these filenames.
 * Any missing file automatically falls back to the darkroom gradient artwork.
 */
const HERO_PHOTOS: string[] = [
  "/showcase/trip.png",
  "/showcase/cultural.png",
  "/showcase/party.png",
  "/showcase/photoshoot.png",
];

const FILMSTRIP_PHOTOS: string[] = [
  "/showcase/trip.png",
  "/showcase/cultural.png",
  "/showcase/party.png",
  "/showcase/photoshoot.png",
];

const FEATURE_PHOTOS = {
  tags: "/showcase/cultural.png",
  selfie: "/showcase/selfie.png",
  private: "/showcase/trip.png",
};

function hashStr(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

// An abstract "photograph" (sun, glow, dark ground) unique to each seed.
function coverStyle(seed: string, category: string): React.CSSProperties {
  const t = THEMES[category] ?? FALLBACK_THEME;
  const h = hashStr(seed);
  const sx = 18 + (h % 64);
  const sy = 14 + ((h >>> 4) % 34);
  const angle = 120 + ((h >>> 8) % 70);
  const size = 7 + ((h >>> 12) % 5);

  return {
    backgroundImage: [
      `radial-gradient(circle at ${sx}% ${sy}%, ${t.c1} 0 ${size}%, ${t.c1}aa ${size + 1}% ${size + 12}%, transparent ${size + 38}%)`,
      `linear-gradient(to top, #0C0B0A 0%, #0C0B0A 14%, transparent 60%)`,
      `linear-gradient(${angle}deg, ${t.c2}, #1a1511)`,
    ].join(","),
  };
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
}

function formatDate(value: string) {
  const d = new Date(`${value}T00:00:00`);
  if (isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function LensMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      fill="none"
      aria-hidden="true"
    >
      <circle cx="16" cy="16" r="13" stroke="#F4EFE6" strokeWidth="1.8" />
      <circle
        cx="16"
        cy="16"
        r="8"
        stroke="#F4EFE6"
        strokeOpacity="0.45"
        strokeWidth="1.4"
      />
      <circle cx="16" cy="16" r="3.6" fill="#F2B33D" />
      <circle cx="20.5" cy="11.5" r="1.5" fill="#F4EFE6" />
    </svg>
  );
}

function Frame({
  seed,
  category,
  src,
  dimmed = false,
  className,
  children,
}: {
  seed: string;
  category: string;
  src?: string;
  dimmed?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  const [imgError, setImgError] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setImgError(false);
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth === 0) {
      setImgError(true);
    }
  }, [src]);

  const showImage = Boolean(src) && !imgError;

  return (
    <div className={`relative overflow-hidden bg-[#14120F] ${className ?? ""}`}>
      {showImage ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imgRef}
            src={src}
            alt=""
            onError={() => setImgError(true)}
            className="absolute inset-0 h-full w-full object-cover contrast-[1.03] saturate-[1.05]"
          />
          {dimmed && (
            <div className="absolute inset-0 bg-gradient-to-t from-[#0C0B0A]/75 via-[#0C0B0A]/30 to-[#0C0B0A]/20" />
          )}
        </>
      ) : (
        <div className="absolute inset-0" style={coverStyle(seed, category)} />
      )}
      <div
        className="pointer-events-none absolute inset-0 opacity-20 mix-blend-overlay"
        style={{ backgroundImage: GRAIN }}
      />
      {children}
    </div>
  );
}

function Filmstrip() {
  const frames = Array.from({ length: 8 }, (_, i) => i);

  const row = (suffix: string) =>
    frames.map((i) => (
      <Frame
        key={`${suffix}-${i}`}
        seed={`strip-${i}`}
        category={STRIP_CATEGORIES[i % STRIP_CATEGORIES.length]}
        src={FILMSTRIP_PHOTOS[i % FILMSTRIP_PHOTOS.length]}
        className="h-[118px] w-[176px] shrink-0 rounded-[4px] border border-[#2A261F]/80"
      />
    ));

  const holes: React.CSSProperties = {
    backgroundImage:
      "linear-gradient(90deg, #0C0B0A 0 12px, transparent 12px)",
    backgroundSize: "30px 100%",
  };

  return (
    <div
      aria-hidden="true"
      className="relative overflow-hidden bg-[#181712] py-2.5"
    >
      <div className="h-2.5" style={holes} />
      <div className="cl-film my-2.5 flex w-max gap-3 pl-3">
        {row("a")}
        {row("b")}
      </div>
      <div className="h-2.5" style={holes} />
    </div>
  );
}

function Print({
  index,
  category,
  className,
  rotate,
}: {
  index: number;
  category: string;
  className: string;
  rotate: number;
}) {
  return (
    <figure
      className={`absolute rounded-[2px] bg-[#F4EFE6] p-2.5 pb-9 shadow-[0_24px_50px_-14px_rgba(0,0,0,0.8)] transition-transform duration-300 hover:z-20 hover:scale-[1.03] ${className}`}
      style={{ transform: `rotate(${rotate}deg)` }}
    >
      <Frame
        seed={`hero-${index}`}
        category={category}
        src={HERO_PHOTOS[index]}
        className="aspect-[5/4] bg-[#1D1A15]"
      />
      <figcaption
        className={`${DISPLAY} absolute bottom-2.5 left-3 text-xs font-bold tracking-tight text-[#0C0B0A]`}
      >
        {category}
      </figcaption>
    </figure>
  );
}

function Collage() {
  return (
    <div
      aria-hidden="true"
      className="relative mx-auto h-[360px] w-full max-w-[520px] sm:h-[440px]"
    >
      <Print
        index={0}
        category="Trip"
        className="left-0 top-10 w-[56%]"
        rotate={-6}
      />
      <Print
        index={1}
        category="Cultural"
        className="right-0 top-0 w-[50%]"
        rotate={5}
      />
      <Print
        index={2}
        category="Party"
        className="bottom-0 left-[20%] w-[52%]"
        rotate={2}
      />
      <Print
        index={3}
        category="Photoshoot"
        className="bottom-14 right-[2%] w-[34%]"
        rotate={-4}
      />
    </div>
  );
}

export default function Home() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);

  const [events, setEvents] = useState<EventItem[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [sortBy, setSortBy] = useState<SortField>("event_date");

  // Create Event form states
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("Cultural");
  const [eventDate, setEventDate] = useState("");
  const [clubName, setClubName] = useState("Photography Club");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  async function loadEvents(sortField: SortField) {
    setLoadingEvents(true);
    const { data, error } = await supabase
      .from("events")
      .select("*")
      .order(sortField, { ascending: sortField !== "event_date" });

    if (!error && data) {
      setEvents(data as EventItem[]);
    }
    setLoadingEvents(false);
  }

  useEffect(() => {
    async function init() {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        const { data } = await supabase
          .from("profiles")
          .select("id, full_name, email, role")
          .eq("id", user.id)
          .single();

        if (data) setProfile(data);
      }

      setLoadingUser(false);
      await loadEvents(sortBy);
    }

    init();
  }, [sortBy]);

  async function handleSignOut() {
    await supabase.auth.signOut();
    setProfile(null);
    await loadEvents(sortBy);
  }

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;

    setFormError("");
    setSaving(true);

    const { error } = await supabase.from("events").insert({
      title,
      description,
      category,
      event_date: eventDate,
      club_name: clubName,
      visibility,
      created_by: profile.id,
    });

    if (error) {
      setFormError(error.message);
      setSaving(false);
      return;
    }

    setTitle("");
    setDescription("");
    setEventDate("");
    setShowForm(false);
    setSaving(false);
    await loadEvents(sortBy);
  }

  async function handleDeleteEvent(eventId: string) {
    const confirmed = window.confirm("Delete this event?");
    if (!confirmed) return;

    await supabase.from("events").delete().eq("id", eventId);
    await loadEvents(sortBy);
  }

  const canManageEvents =
    profile?.role === "admin" || profile?.role === "photographer";

  return (
    <div className="min-h-screen bg-[#0C0B0A] text-[#F4EFE6]">
      {/* One-time page-load reveal + film strip drift */}
      <style>{`
        @keyframes clRise { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: none; } }
        @keyframes clFilm { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        .cl-rise { animation: clRise .9s cubic-bezier(.2,.7,.2,1) both; }
        .cl-film { animation: clFilm 70s linear infinite; }
        @media (prefers-reduced-motion: reduce) {
          .cl-rise, .cl-film { animation: none; }
        }
      `}</style>

      {/* Top bar */}
      <header className="sticky top-0 z-30 border-b border-[#2A261F] bg-[#0C0B0A]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 py-3.5">
          <Link
            href="/"
            className={`flex items-center gap-2.5 rounded-lg ${FOCUS}`}
          >
            <LensMark className="h-8 w-8" />
            <span
              className={`${DISPLAY} text-xl font-extrabold tracking-tight`}
            >
              ClubLens
            </span>
          </Link>

          <nav className="order-last flex w-full items-center gap-1 text-sm text-[#BDB4A3] md:order-none md:w-auto">
            <a
              href="#events"
              className={`rounded-full px-3.5 py-1.5 transition hover:bg-white/5 hover:text-[#F4EFE6] ${FOCUS}`}
            >
              Events
            </a>
            <Link
              href="/search"
              className={`rounded-full px-3.5 py-1.5 transition hover:bg-white/5 hover:text-[#F4EFE6] ${FOCUS}`}
            >
              Advanced search
            </Link>
            <Link
              href="/find-my-photos"
              className={`rounded-full border border-[#F2B33D]/40 px-3.5 py-1.5 font-medium text-[#F2B33D] transition hover:bg-[#F2B33D]/10 ${FOCUS}`}
            >
              Find my photos
            </Link>
          </nav>

          <div className="flex items-center gap-3">
            {loadingUser ? (
              <span className="text-xs text-[#8F8777]">Checking session...</span>
            ) : profile ? (
              <>
                <NotificationBell userId={profile.id} />
                <div className="flex items-center gap-2.5">
                  <span
                    className={`${DISPLAY} grid h-9 w-9 place-items-center rounded-full bg-[#F2B33D] text-sm font-bold text-[#0C0B0A]`}
                    aria-hidden="true"
                  >
                    {initials(profile.full_name) || "U"}
                  </span>
                  <div className="text-xs leading-tight">
                    <div className="font-semibold text-[#F4EFE6]">
                      {profile.full_name}
                    </div>
                    <div className="capitalize text-[#A39B8C]">
                      {profile.role}
                    </div>
                  </div>
                </div>
                <button
                  onClick={handleSignOut}
                  className={`rounded-full border border-[#3A352C] px-4 py-1.5 text-xs font-medium text-[#D9D0C0] transition hover:border-[#F4EFE6]/50 hover:text-[#F4EFE6] ${FOCUS}`}
                >
                  Sign out
                </button>
              </>
            ) : (
              <Link
                href="/login"
                className={`rounded-full bg-[#F2B33D] px-5 py-2 text-sm font-semibold text-[#0C0B0A] transition hover:bg-[#FFC456] ${FOCUS}`}
              >
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-[#2A261F]">
          {/* enlarger-lamp glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage:
                "radial-gradient(55% 70% at 88% 0%, rgba(242,179,61,0.16), transparent 70%), radial-gradient(40% 50% at 0% 100%, rgba(233,103,127,0.08), transparent 70%)",
            }}
          />

          <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-6 pb-16 pt-16 md:pt-20 lg:grid-cols-[1.1fr_0.9fr]">
            <div>
              <h1
                className={`${DISPLAY} cl-rise max-w-4xl text-5xl font-extrabold leading-[0.98] tracking-[-0.03em] md:text-7xl`}
              >
                Every club photo and video, kept in one place.
              </h1>
              <p
                className="cl-rise mt-6 max-w-xl text-base leading-relaxed text-[#BDB4A3]"
                style={{ animationDelay: "0.12s" }}
              >
                Browse public albums, or sign in as a club member to open the
                private ones.
              </p>
              <div
                className="cl-rise mt-8 flex flex-wrap items-center gap-3"
                style={{ animationDelay: "0.24s" }}
              >
                <a
                  href="#events"
                  className={`rounded-full bg-[#F2B33D] px-6 py-3 text-sm font-semibold text-[#0C0B0A] transition hover:bg-[#FFC456] ${FOCUS}`}
                >
                  Browse events
                </a>
                <Link
                  href="/search"
                  className={`rounded-full border border-[#3A352C] px-6 py-3 text-sm font-semibold text-[#F4EFE6] transition hover:border-[#F4EFE6]/50 ${FOCUS}`}
                >
                  Advanced search
                </Link>
              </div>
            </div>

            <div className="cl-rise" style={{ animationDelay: "0.3s" }}>
              <Collage />
            </div>
          </div>

          <div className="cl-rise relative" style={{ animationDelay: "0.5s" }}>
            <Filmstrip />
          </div>
        </section>

        {/* Events */}
        <section
          id="events"
          className="mx-auto max-w-6xl scroll-mt-24 px-6 py-14"
        >
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div>
              <h2
                className={`${DISPLAY} text-3xl font-extrabold tracking-tight md:text-4xl`}
              >
                Club events
              </h2>
              <p className="mt-1.5 text-sm text-[#A39B8C]">
                Select an event to open its album.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div
                role="group"
                aria-label="Sort events"
                className="flex rounded-full border border-[#2E2A24] bg-[#14120F] p-1 text-sm"
              >
                {SORTS.map((opt) => {
                  const active = sortBy === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSortBy(opt.value)}
                      className={`rounded-full px-3.5 py-1.5 font-medium transition ${
                        active
                          ? "bg-[#F4EFE6] text-[#0C0B0A]"
                          : "text-[#A39B8C] hover:text-[#F4EFE6]"
                      } ${FOCUS}`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {canManageEvents && (
                <button
                  onClick={() => setShowForm(!showForm)}
                  className={`rounded-full bg-[#F2B33D] px-5 py-2.5 text-sm font-semibold text-[#0C0B0A] transition hover:bg-[#FFC456] ${FOCUS}`}
                >
                  {showForm ? "Close form" : "+ Create event"}
                </button>
              )}
            </div>
          </div>

          {/* Create Event Form */}
          {showForm && canManageEvents && (
            <form
              onSubmit={handleCreateEvent}
              className="mt-8 rounded-2xl border border-[#2E2A24] bg-[#14120F] p-6 md:p-8"
            >
              <h3 className={`${DISPLAY} text-xl font-bold`}>
                Create new event album
              </h3>

              {formError && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-[#E9677F]/40 bg-[#E9677F]/10 p-3 text-sm text-[#FFB3C0]"
                >
                  {formError}
                </div>
              )}

              <div className="mt-6 grid gap-5 md:grid-cols-2">
                <div>
                  <label
                    htmlFor="ev-title"
                    className="block text-sm font-medium text-[#D9D0C0]"
                  >
                    Event name
                  </label>
                  <input
                    id="ev-title"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Cultural Fest 2026"
                    className={INPUT}
                  />
                </div>

                <div>
                  <label
                    htmlFor="ev-club"
                    className="block text-sm font-medium text-[#D9D0C0]"
                  >
                    Club name
                  </label>
                  <input
                    id="ev-club"
                    type="text"
                    required
                    value={clubName}
                    onChange={(e) => setClubName(e.target.value)}
                    placeholder="e.g. Photography Club"
                    className={INPUT}
                  />
                </div>

                <div>
                  <label
                    htmlFor="ev-category"
                    className="block text-sm font-medium text-[#D9D0C0]"
                  >
                    Category
                  </label>
                  <select
                    id="ev-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className={INPUT}
                  >
                    <option value="Cultural">Cultural</option>
                    <option value="Trip">Trip</option>
                    <option value="Workshop">Workshop</option>
                    <option value="Competition">Competition</option>
                    <option value="Photoshoot">Photoshoot</option>
                    <option value="Party">Party</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="ev-date"
                    className="block text-sm font-medium text-[#D9D0C0]"
                  >
                    Event date
                  </label>
                  <input
                    id="ev-date"
                    type="date"
                    required
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className={INPUT}
                  />
                </div>

                <div className="md:col-span-2">
                  <label
                    htmlFor="ev-visibility"
                    className="block text-sm font-medium text-[#D9D0C0]"
                  >
                    Who can see it
                  </label>
                  <select
                    id="ev-visibility"
                    value={visibility}
                    onChange={(e) =>
                      setVisibility(e.target.value as "public" | "private")
                    }
                    className={INPUT}
                  >
                    <option value="public">Public (everyone can view)</option>
                    <option value="private">
                      Private (club members, photographers and admins only)
                    </option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label
                    htmlFor="ev-desc"
                    className="block text-sm font-medium text-[#D9D0C0]"
                  >
                    Description
                  </label>
                  <textarea
                    id="ev-desc"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="A short note about this event..."
                    className={INPUT}
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className={`mt-6 rounded-full bg-[#F2B33D] px-7 py-2.5 text-sm font-semibold text-[#0C0B0A] transition hover:bg-[#FFC456] disabled:opacity-50 ${FOCUS}`}
              >
                {saving ? "Saving..." : "Save event"}
              </button>
            </form>
          )}

          {/* Events Grid */}
          <div className="mt-10">
            {loadingEvents ? (
              <div
                className="grid gap-6 md:grid-cols-2 lg:grid-cols-3"
                role="status"
                aria-label="Loading events"
              >
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="animate-pulse overflow-hidden rounded-2xl border border-[#2A261F] bg-[#14120F]"
                  >
                    <div className="aspect-[4/3] bg-[#1D1A15]" />
                    <div className="space-y-3 p-5">
                      <div className="h-5 w-2/3 rounded bg-[#1D1A15]" />
                      <div className="h-3 w-1/2 rounded bg-[#1D1A15]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : events.length === 0 ? (
              <div className="flex flex-col items-center rounded-2xl border border-dashed border-[#3A352C] px-6 py-16 text-center">
                <svg
                  viewBox="0 0 48 36"
                  className="h-12 w-16 text-[#5A5346]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="42" height="30" rx="3" />
                  <circle cx="17" cy="14" r="3.5" />
                  <path d="M4 28l12-9 9 6 8-7 11 8" />
                </svg>
                <p className="mt-5 text-base font-medium text-[#F4EFE6]">
                  No events yet
                </p>
                <p className="mt-1 max-w-sm text-sm text-[#A39B8C]">
                  {canManageEvents
                    ? 'Select "+ Create event" above to add your first club event.'
                    : "Ask an admin or photographer to create an event."}
                </p>
              </div>
            ) : (
              <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {events.map((event) => {
                  const canDelete =
                    profile?.role === "admin" ||
                    profile?.id === event.created_by;
                  const theme = THEMES[event.category] ?? FALLBACK_THEME;

                  return (
                    <article
                      key={event.id}
                      style={{ "--c": theme.c1 } as React.CSSProperties}
                      className="group flex flex-col overflow-hidden rounded-2xl border border-[#2A261F] bg-[#14120F] transition-colors hover:border-[var(--c)]"
                    >
                      {/* Print */}
                      <Link
                        href={`/events/${event.id}`}
                        tabIndex={-1}
                        aria-hidden="true"
                        className="relative block aspect-[4/3] overflow-hidden"
                      >
                        <div
                          className="absolute inset-0 transition-transform duration-700 group-hover:scale-105"
                          style={coverStyle(event.id, event.category)}
                        />
                        <div
                          className="absolute inset-0 opacity-30 mix-blend-overlay"
                          style={{ backgroundImage: GRAIN }}
                        />
                        <span className="absolute left-3.5 top-3.5 flex items-center gap-1.5 rounded-full bg-[#0C0B0A]/70 px-3 py-1 text-xs font-medium text-[#F4EFE6] backdrop-blur">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: theme.c1 }}
                          />
                          {event.category}
                        </span>
                        <span className="absolute right-3.5 top-3.5 flex items-center gap-1.5 rounded-full bg-[#0C0B0A]/70 px-3 py-1 text-xs font-medium text-[#F4EFE6] backdrop-blur">
                          {event.visibility === "private" && (
                            <svg
                              viewBox="0 0 16 16"
                              className="h-3 w-3"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.6"
                            >
                              <rect
                                x="3"
                                y="7"
                                width="10"
                                height="7"
                                rx="1.5"
                              />
                              <path d="M5.5 7V5a2.5 2.5 0 015 0v2" />
                            </svg>
                          )}
                          {event.visibility === "public"
                            ? "Public"
                            : "Club only"}
                        </span>
                        <span
                          className={`${DISPLAY} absolute bottom-3 left-4 text-4xl font-extrabold tracking-tight text-[#F4EFE6]/90`}
                        >
                          {initials(event.club_name)}
                        </span>
                      </Link>

                      <div className="flex flex-1 flex-col justify-between p-5">
                        <div>
                          <Link
                            href={`/events/${event.id}`}
                            className={`rounded ${FOCUS}`}
                          >
                            <h3
                              className={`${DISPLAY} text-xl font-bold leading-snug transition-colors group-hover:text-[var(--c)]`}
                            >
                              {event.title}
                            </h3>
                          </Link>

                          <div className="mt-2 flex flex-wrap items-center gap-x-3 text-sm">
                            <span className="font-medium text-[#D9D0C0]">
                              {event.club_name}
                            </span>
                            <span
                              className="h-3 w-px bg-[#3A352C]"
                              aria-hidden="true"
                            />
                            <span className="text-[#A39B8C]">
                              {formatDate(event.event_date)}
                            </span>
                          </div>

                          {event.description && (
                            <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-[#BDB4A3]">
                              {event.description}
                            </p>
                          )}
                        </div>

                        <div className="mt-5 flex items-center justify-between border-t border-[#2A261F] pt-4">
                          <Link
                            href={`/events/${event.id}`}
                            className={`inline-flex items-center gap-1.5 rounded text-sm font-semibold text-[#F4EFE6] hover:text-[var(--c)] ${FOCUS}`}
                          >
                            Open album
                            <svg
                              viewBox="0 0 16 16"
                              className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <path d="M3 8h10M9 4l4 4-4 4" />
                            </svg>
                          </Link>

                          {canDelete && (
                            <button
                              onClick={() => handleDeleteEvent(event.id)}
                              className={`rounded text-xs font-medium text-[#FF8A7A] hover:underline ${FOCUS}`}
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* What ClubLens does */}
        <section className="mx-auto max-w-6xl px-6 pb-20">
          <h2
            className={`${DISPLAY} max-w-2xl text-3xl font-extrabold leading-tight tracking-tight md:text-4xl`}
          >
            More than a folder of photos
          </h2>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#A39B8C]">
            Albums are tagged automatically, members can find themselves with a
            selfie, and each club decides who gets to see what.
          </p>

          <div className="mt-10 grid gap-6 md:grid-cols-3 md:grid-rows-2">
            {/* AI tagging */}
            <article className="flex flex-col overflow-hidden rounded-2xl border border-[#2A261F] bg-[#14120F] md:col-span-2 md:row-span-2">
              <Frame
                seed="feature-tags"
                category="Cultural"
                src={FEATURE_PHOTOS.tags}
                dimmed
                className="min-h-[280px] flex-1"
              >
                {[
                  { t: "Stage lights", c: "#F2B33D", x: "12%", y: "18%" },
                  { t: "Crowd", c: "#3FB8A5", x: "58%", y: "30%" },
                  { t: "Sunset", c: "#E9677F", x: "30%", y: "56%" },
                  { t: "Group photo", c: "#A78BDB", x: "64%", y: "68%" },
                ].map((chip) => (
                  <span
                    key={chip.t}
                    className="absolute flex items-center gap-1.5 rounded-full bg-[#0C0B0A]/80 px-3 py-1.5 text-xs font-medium text-[#F4EFE6] shadow-lg backdrop-blur"
                    style={{ left: chip.x, top: chip.y }}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: chip.c }}
                    />
                    {chip.t}
                  </span>
                ))}
              </Frame>

              <div className="p-6">
                <h3 className={`${DISPLAY} text-xl font-bold`}>
                  Photos tag themselves
                </h3>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-[#BDB4A3]">
                  AI reads every upload and labels what is in it, so you can
                  search for &ldquo;stage lights&rdquo; instead of scrolling
                  through hundreds of files.
                </p>
                <Link
                  href="/search"
                  className={`mt-4 inline-block rounded text-sm font-semibold text-[#F2B33D] hover:underline ${FOCUS}`}
                >
                  Try advanced search
                </Link>
              </div>
            </article>

            {/* Selfie discovery */}
            <article className="flex flex-col overflow-hidden rounded-2xl border border-[#2A261F] bg-[#14120F]">
              <Frame
                seed="feature-selfie"
                category="Photoshoot"
                src={FEATURE_PHOTOS.selfie}
                dimmed
                className="h-40"
              >
                <div className="absolute left-1/2 top-1/2 h-20 w-20 -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-[#F2B33D] shadow-[0_0_25px_rgba(242,179,61,0.35)]">
                  <div className="absolute inset-3 rounded-full bg-[#F4EFE6]/15" />
                </div>
                <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-[#F2B33D] px-3 py-1 text-xs font-semibold text-[#0C0B0A] shadow">
                  Match found
                </span>
              </Frame>

              <div className="p-5">
                <h3 className={`${DISPLAY} text-lg font-bold`}>
                  Find yourself with a selfie
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#BDB4A3]">
                  Upload one photo of your face and see every album you
                  appear in.
                </p>
                <Link
                  href="/find-my-photos"
                  className={`mt-3 inline-block rounded text-sm font-semibold text-[#F2B33D] hover:underline ${FOCUS}`}
                >
                  Find my photos
                </Link>
              </div>
            </article>

            {/* Private albums */}
            <article className="flex flex-col overflow-hidden rounded-2xl border border-[#2A261F] bg-[#14120F]">
              <Frame
                seed="feature-private"
                category="Workshop"
                src={FEATURE_PHOTOS.private}
                dimmed
                className="h-40"
              >
                <div className="absolute left-1/2 top-1/2 grid h-14 w-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-[#F4EFE6]/25 bg-[#0C0B0A]/65 backdrop-blur">
                  <svg
                    viewBox="0 0 16 16"
                    className="h-6 w-6 text-[#F4EFE6]"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    aria-hidden="true"
                  >
                    <rect x="3" y="7" width="10" height="7" rx="1.5" />
                    <path d="M5.5 7V5a2.5 2.5 0 015 0v2" />
                  </svg>
                </div>
              </Frame>

              <div className="p-5">
                <h3 className={`${DISPLAY} text-lg font-bold`}>
                  Private when it should be
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#BDB4A3]">
                  Mark an album as club only and it stays with members,
                  photographers and admins.
                </p>
              </div>
            </article>
          </div>
        </section>

        {/* Closing call to action */}
        <section className="mx-auto max-w-6xl px-6 pb-20">
          <div className="relative overflow-hidden rounded-3xl bg-[#F2B33D] px-8 py-14 text-[#0C0B0A] md:px-14 md:py-16">
            <svg
              viewBox="0 0 400 400"
              className="pointer-events-none absolute -right-24 top-1/2 h-[420px] w-[420px] -translate-y-1/2 text-[#0C0B0A]"
              fill="none"
              stroke="currentColor"
              aria-hidden="true"
            >
              <circle cx="200" cy="200" r="190" strokeWidth="2" strokeOpacity="0.25" />
              <circle cx="200" cy="200" r="140" strokeWidth="2" strokeOpacity="0.25" />
              <circle cx="200" cy="200" r="90" strokeWidth="2" strokeOpacity="0.25" />
              <circle cx="200" cy="200" r="40" fill="#E9677F" stroke="none" />
              <circle cx="222" cy="178" r="9" fill="#F4EFE6" stroke="none" />
            </svg>

            <div className="relative max-w-xl">
              <h2
                className={`${DISPLAY} text-3xl font-extrabold leading-tight tracking-tight md:text-5xl`}
              >
                Every campus memory, archived for your club.
              </h2>
              <p className="mt-4 max-w-md text-base leading-relaxed text-[#0C0B0A]/75">
                Browse open event galleries or sign in with your member account
                to unlock private club albums.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                {!profile && !loadingUser ? (
                  <>
                    <Link
                      href="/login"
                      className="rounded-full bg-[#0C0B0A] px-6 py-3 text-sm font-semibold text-[#F4EFE6] transition hover:bg-[#2A261F] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0C0B0A]"
                    >
                      Sign in for club albums
                    </Link>
                    <a
                      href="#events"
                      className="rounded-full border border-[#0C0B0A]/40 px-6 py-3 text-sm font-semibold transition hover:border-[#0C0B0A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0C0B0A]"
                    >
                      Browse public events
                    </a>
                  </>
                ) : (
                  <>
                    <a
                      href="#events"
                      className="rounded-full bg-[#0C0B0A] px-6 py-3 text-sm font-semibold text-[#F4EFE6] transition hover:bg-[#2A261F] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0C0B0A]"
                    >
                      Browse all events
                    </a>
                    <Link
                      href="/search"
                      className="rounded-full border border-[#0C0B0A]/40 px-6 py-3 text-sm font-semibold transition hover:border-[#0C0B0A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0C0B0A]"
                    >
                      Search by tags
                    </Link>
                  </>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#2A261F]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-8 text-sm text-[#8F8777]">
          <span className="flex items-center gap-2">
            <LensMark className="h-5 w-5" />
            ClubLens
          </span>
          <span>Campus event and media archive</span>
        </div>
      </footer>
    </div>
  );
}