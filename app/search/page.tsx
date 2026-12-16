"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "../../lib/supabase";

type EventRow = {
  id: string;
  title: string;
  club_name: string;
  category: string;
  visibility: string;
};

type ProfileRow = {
  id: string;
  full_name: string;
};

type MediaRow = {
  id: string;
  event_id: string;
  uploaded_by: string | null;
  s3_key: string;
  file_name: string;
  media_type: "image" | "video";
  ai_tags: string[] | null;
  created_at: string;
};

type MediaTagRow = {
  media_id: string;
  tagged_user_name: string;
};

export default function SearchPage() {
  const [eventsMap, setEventsMap] = useState<Record<string, EventRow>>({});
  const [profilesMap, setProfilesMap] = useState<Record<string, string>>({});
  const [tagsByMedia, setTagsByMedia] = useState<Record<string, string[]>>({});
  const [mediaList, setMediaList] = useState<MediaRow[]>([]);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  // 4 Search Filters required by Problem Statement
  const [eventQuery, setEventQuery] = useState("");
  const [tagQuery, setTagQuery] = useState("");
  const [dateQuery, setDateQuery] = useState("");
  const [userQuery, setUserQuery] = useState("");

  useEffect(() => {
    async function loadData() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      const [evRes, profRes, mediaRes, mTagRes] = await Promise.all([
        supabase.from("events").select("id, title, club_name, category, visibility"),
        supabase.from("profiles").select("id, full_name"),
        supabase.from("media").select("*").order("created_at", { ascending: false }),
        supabase.from("media_tags").select("media_id, tagged_user_name"),
      ]);

      const eMap: Record<string, EventRow> = {};
      (evRes.data || []).forEach((e) => {
        eMap[e.id] = e as EventRow;
      });
      setEventsMap(eMap);

      const pMap: Record<string, string> = {};
      (profRes.data || []).forEach((p) => {
        pMap[(p as ProfileRow).id] = (p as ProfileRow).full_name;
      });
      setProfilesMap(pMap);

      const tMap: Record<string, string[]> = {};
      (mTagRes.data || []).forEach((t) => {
        const row = t as MediaTagRow;
        if (!tMap[row.media_id]) tMap[row.media_id] = [];
        tMap[row.media_id].push(row.tagged_user_name);
      });
      setTagsByMedia(tMap);

      const items = (mediaRes.data || []) as MediaRow[];
      setMediaList(items);

      // Group S3 keys by eventId to fetch signed viewing URLs
      const grouped: Record<string, string[]> = {};
      items.forEach((m) => {
        if (!grouped[m.event_id]) grouped[m.event_id] = [];
        grouped[m.event_id].push(m.s3_key);
      });

      const allUrls: Record<string, string> = {};
      for (const [evId, keys] of Object.entries(grouped)) {
        const res = await fetch("/api/s3/view-url", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(session?.access_token
              ? { Authorization: `Bearer ${session.access_token}` }
              : {}),
          },
          body: JSON.stringify({ eventId: evId, keys }),
        });
        if (res.ok) {
          const json = await res.json();
          Object.assign(allUrls, json.urls || {});
        }
      }
      setSignedUrls(allUrls);
      setLoading(false);
    }

    loadData();
  }, []);

  const allAvailableTags = useMemo(() => {
    const set = new Set<string>();
    mediaList.forEach((m) => (m.ai_tags || []).forEach((t) => set.add(t)));
    return Array.from(set).slice(0, 12);
  }, [mediaList]);

  const filtered = useMemo(() => {
    return mediaList.filter((m) => {
      const ev = eventsMap[m.event_id];
      const uploaderName = m.uploaded_by ? profilesMap[m.uploaded_by] || "" : "";
      const taggedNames = tagsByMedia[m.id] || [];

      if (
        eventQuery.trim() &&
        !ev?.title.toLowerCase().includes(eventQuery.trim().toLowerCase())
      ) {
        return false;
      }

      if (tagQuery.trim()) {
        const q = tagQuery.trim().toLowerCase().replace(/^#/, "");
        const hasTag = (m.ai_tags || []).some((t) =>
          t.toLowerCase().includes(q)
        );
        if (!hasTag) return false;
      }

      if (dateQuery && m.created_at.slice(0, 10) !== dateQuery) {
        return false;
      }

      if (userQuery.trim()) {
        const uq = userQuery.trim().toLowerCase();
        const matchesUploader = uploaderName.toLowerCase().includes(uq);
        const matchesTagged = taggedNames.some((n) =>
          n.toLowerCase().includes(uq)
        );
        if (!matchesUploader && !matchesTagged) return false;
      }

      return true;
    });
  }, [
    mediaList,
    eventsMap,
    profilesMap,
    tagsByMedia,
    eventQuery,
    tagQuery,
    dateQuery,
    userQuery,
  ]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-6xl px-6 py-8">
        <div className="flex items-center justify-between">
          <Link href="/" className="text-sm text-indigo-400 hover:underline">
            ← Back to Home
          </Link>
          <Link
            href="/find-my-photos"
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            Try Selfie Face Search →
          </Link>
        </div>

        <h1 className="mt-6 text-3xl font-bold text-white">
          Advanced Media Search
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Search across all accessible events by Event name, AI tags, Upload
          date, or User name.
        </p>

        {/* 4-Field Search Bar */}
        <div className="mt-6 grid gap-4 rounded-2xl border border-slate-800 bg-slate-900 p-5 md:grid-cols-4">
          <div>
            <label className="block text-xs text-slate-400">Event Name</label>
            <input
              type="text"
              value={eventQuery}
              onChange={(e) => setEventQuery(e.target.value)}
              placeholder="e.g. Cultural Fest"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400">AI Tag</label>
            <input
              type="text"
              value={tagQuery}
              onChange={(e) => setTagQuery(e.target.value)}
              placeholder="e.g. portrait, mountain"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400">Upload Date</label>
            <input
              type="date"
              value={dateQuery}
              onChange={(e) => setDateQuery(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400">
              User Name (Uploader / Tagged)
            </label>
            <input
              type="text"
              value={userQuery}
              onChange={(e) => setUserQuery(e.target.value)}
              placeholder="e.g. Vishesh"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        {/* Quick AI Tag Chips */}
        {allAvailableTags.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400">Popular AI Tags:</span>
            {allAvailableTags.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTagQuery(tagQuery === t ? "" : t)}
                className={`rounded-full px-2.5 py-0.5 text-xs ${
                  tagQuery === t
                    ? "bg-purple-600 text-white"
                    : "bg-slate-800 text-purple-300 hover:bg-slate-700"
                }`}
              >
                #{t}
              </button>
            ))}
            {(eventQuery || tagQuery || dateQuery || userQuery) && (
              <button
                type="button"
                onClick={() => {
                  setEventQuery("");
                  setTagQuery("");
                  setDateQuery("");
                  setUserQuery("");
                }}
                className="ml-2 text-xs text-red-400 hover:underline"
              >
                Clear All
              </button>
            )}
          </div>
        )}

        {/* Results */}
        <div className="mt-8">
          <h2 className="text-lg font-semibold text-white">
            Matching Media ({filtered.length})
          </h2>

          {loading ? (
            <p className="mt-4 text-sm text-slate-400">Searching media...</p>
          ) : filtered.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-slate-800 p-10 text-center text-sm text-slate-400">
              No photos or videos matched your filters.
            </div>
          ) : (
            <div className="mt-4 grid gap-5 sm:grid-cols-2 md:grid-cols-3">
              {filtered.map((m) => {
                const ev = eventsMap[m.event_id];
                const url = signedUrls[m.s3_key];
                const uploader = m.uploaded_by
                  ? profilesMap[m.uploaded_by] || "Club Member"
                  : "Club Member";

                return (
                  <Link
                    key={m.id}
                    href={`/events/${m.event_id}?media=${m.id}`}
                    className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900 transition hover:border-indigo-500/60"
                  >
                    {url ? (
                      m.media_type === "image" ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={url}
                          alt={m.file_name}
                          className="h-52 w-full object-cover"
                        />
                      ) : (
                        <video
                          src={url}
                          className="h-52 w-full bg-black object-cover"
                        />
                      )
                    ) : (
                      <div className="flex h-52 items-center justify-center text-xs text-slate-500">
                        Loading...
                      </div>
                    )}

                    <div className="p-3">
                      <div className="text-sm font-semibold text-white">
                        {ev?.title || "Event Album"}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-400">
                        By {uploader} • {m.created_at.slice(0, 10)}
                      </div>
                      {m.ai_tags && m.ai_tags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {m.ai_tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-purple-300"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}