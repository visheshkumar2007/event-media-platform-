"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "../../../lib/supabase";
import NotificationBell from "../../../components/NotificationBell";

type EventItem = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  event_date: string;
  club_name: string;
  visibility: "public" | "private";
};

type MediaItem = {
  id: string;
  event_id: string;
  uploaded_by: string | null;
  s3_key: string;
  file_name: string;
  media_type: "image" | "video";
  file_size: number | null;
  ai_tags: string[] | null;
  created_at: string;
};

type PendingFile = {
  id: string;
  file: File;
  previewUrl: string;
  mediaType: "image" | "video";
};

type CommentItem = {
  id: string;
  media_id: string;
  user_id: string;
  user_name: string;
  content: string;
  created_at: string;
};

type TagItem = {
  id: string;
  media_id: string;
  tagged_user_id: string;
  tagged_user_name: string;
  tagged_by: string | null;
};

type UserOption = {
  id: string;
  full_name: string;
  role: string;
};

async function compressImageIfNeeded(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.size <= 350 * 1024) {
    return file;
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 1920;
      let { width, height } = img;

      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(file);
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) {
            resolve(file);
            return;
          }
          const newName = file.name.replace(/\.[^.]+$/, ".jpg");
          resolve(new File([blob], newName, { type: "image/jpeg" }));
        },
        "image/jpeg",
        0.82
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
}

async function downloadWithWatermark(
  url: string,
  fileName: string,
  mediaType: "image" | "video",
  clubName: string,
  eventTitle: string,
  userRole: string
) {
  if (mediaType === "video") {
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.target = "_blank";
    a.click();
    return;
  }

  const res = await fetch(url, { mode: "cors", cache: "no-store" });
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);

  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(img, 0, 0);

    const watermarkText = `${clubName} • ${eventTitle} • Role: ${userRole.toUpperCase()}`;
    const fontSize = Math.max(18, Math.round(img.width * 0.024));
    ctx.font = `bold ${fontSize}px sans-serif`;

    const padding = Math.round(fontSize * 0.8);
    const barHeight = fontSize + padding * 1.4;
    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    ctx.fillRect(0, img.height - barHeight, img.width, barHeight);

    ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(
      watermarkText,
      img.width - padding,
      img.height - barHeight / 2
    );

    canvas.toBlob(
      (outBlob) => {
        if (!outBlob) return;
        const dlUrl = URL.createObjectURL(outBlob);
        const a = document.createElement("a");
        a.href = dlUrl;
        a.download = `watermarked-${fileName}`;
        a.click();
        URL.revokeObjectURL(dlUrl);
        URL.revokeObjectURL(blobUrl);
      },
      "image/jpeg",
      0.92
    );
  };
  img.src = blobUrl;
}

function EventAlbumContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const eventId = params.id as string;
  const initialMediaId = searchParams.get("media");

  const [event, setEvent] = useState<EventItem | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [userName, setUserName] = useState<string>("Guest");
  const [userRole, setUserRole] = useState<string>("viewer");
  const [loading, setLoading] = useState(true);

  const [mediaList, setMediaList] = useState<MediaItem[]>([]);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [allUsers, setAllUsers] = useState<UserOption[]>([]);

  // Upload states
  const [isDragging, setIsDragging] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState("");
  const [uploadError, setUploadError] = useState("");

  // Social & AI states
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [selectedMedia, setSelectedMedia] = useState<MediaItem | null>(null);
  const [likeCount, setLikeCount] = useState(0);
  const [hasLiked, setHasLiked] = useState(false);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [newComment, setNewComment] = useState("");
  const [tags, setTags] = useState<TagItem[]>([]);
  const [selectedTagUserId, setSelectedTagUserId] = useState("");
  const [shareMsg, setShareMsg] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [aiTagging, setAiTagging] = useState(false);
  const [aiError, setAiError] = useState("");

  async function loadAlbumAndMedia() {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    let currentUserId: string | null = null;
    if (session?.user) {
      currentUserId = session.user.id;
      setUserId(session.user.id);
      const { data: prof } = await supabase
        .from("profiles")
        .select("full_name, role")
        .eq("id", session.user.id)
        .single();
      if (prof) {
        setUserName(prof.full_name);
        setUserRole(prof.role);
      }
    }

    const { data: eventData } = await supabase
      .from("events")
      .select("*")
      .eq("id", eventId)
      .single();

    if (!eventData) {
      setLoading(false);
      return;
    }
    setEvent(eventData as EventItem);

    const { data: usersData } = await supabase
      .from("profiles")
      .select("id, full_name, role")
      .order("full_name");
    if (usersData) setAllUsers(usersData as UserOption[]);

    const { data: mediaData } = await supabase
      .from("media")
      .select("*")
      .eq("event_id", eventId)
      .order("created_at", { ascending: false });

    const items = (mediaData || []) as MediaItem[];
    setMediaList(items);

    if (currentUserId) {
      const { data: favData } = await supabase
        .from("favorites")
        .select("media_id")
        .eq("user_id", currentUserId);
      if (favData) {
        setFavoriteIds(favData.map((f) => f.media_id));
      }
    }

    if (items.length > 0) {
      const res = await fetch("/api/s3/view-url", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access_token
            ? { Authorization: `Bearer ${session.access_token}` }
            : {}),
        },
        body: JSON.stringify({
          eventId,
          keys: items.map((m) => m.s3_key),
        }),
      });
      if (res.ok) {
        const json = await res.json();
        setSignedUrls(json.urls || {});
      }

      if (initialMediaId) {
        const found = items.find((m) => m.id === initialMediaId);
        if (found) openMediaModal(found, currentUserId);
      }
    }

    setLoading(false);
  }

  useEffect(() => {
    if (eventId) loadAlbumAndMedia();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  async function openMediaModal(
    item: MediaItem,
    overrideUserId?: string | null
  ) {
    setSelectedMedia(item);
    setShareMsg("");
    setAiError("");
    const activeUid = overrideUserId !== undefined ? overrideUserId : userId;

    const { data: likesData } = await supabase
      .from("likes")
      .select("user_id")
      .eq("media_id", item.id);
    const likesArr = likesData || [];
    setLikeCount(likesArr.length);
    setHasLiked(
      Boolean(activeUid && likesArr.some((l) => l.user_id === activeUid))
    );

    const { data: commentsData } = await supabase
      .from("comments")
      .select("*")
      .eq("media_id", item.id)
      .order("created_at", { ascending: true });
    setComments((commentsData || []) as CommentItem[]);

    const { data: tagsData } = await supabase
      .from("media_tags")
      .select("*")
      .eq("media_id", item.id);
    setTags((tagsData || []) as TagItem[]);
  }

  async function generateAiTagsForMedia(item: MediaItem) {
    setAiTagging(true);
    setAiError("");
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      setAiError("Please sign in first.");
      setAiTagging(false);
      return;
    }

    const res = await fetch("/api/ai/tag-image", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ mediaId: item.id, s3Key: item.s3_key }),
    });

    const json = await res.json();
    if (!res.ok) {
      setAiError(json.error || "AI tagging failed");
      setAiTagging(false);
      return;
    }

    const updatedTags = json.tags as string[];
    setSelectedMedia((prev) =>
      prev && prev.id === item.id ? { ...prev, ai_tags: updatedTags } : prev
    );
    setMediaList((prev) =>
      prev.map((m) => (m.id === item.id ? { ...m, ai_tags: updatedTags } : m))
    );
    setAiTagging(false);
  }

  async function toggleLike() {
    if (!selectedMedia || !userId) {
      alert("Please sign in to like photos.");
      return;
    }

    if (hasLiked) {
      await supabase
        .from("likes")
        .delete()
        .eq("media_id", selectedMedia.id)
        .eq("user_id", userId);
      setHasLiked(false);
      setLikeCount((c) => Math.max(0, c - 1));
    } else {
      await supabase.from("likes").insert({
        media_id: selectedMedia.id,
        user_id: userId,
      });
      setHasLiked(true);
      setLikeCount((c) => c + 1);

      if (selectedMedia.uploaded_by && selectedMedia.uploaded_by !== userId) {
        await supabase.from("notifications").insert({
          user_id: selectedMedia.uploaded_by,
          actor_name: userName,
          type: "like",
          message: `${userName} liked your photo in ${event?.title}`,
          event_id: eventId,
          media_id: selectedMedia.id,
        });
      }
    }
  }

  async function toggleFavorite(mediaId: string) {
    if (!userId) {
      alert("Please sign in to save favourites.");
      return;
    }

    const isFav = favoriteIds.includes(mediaId);
    if (isFav) {
      await supabase
        .from("favorites")
        .delete()
        .eq("media_id", mediaId)
        .eq("user_id", userId);
      setFavoriteIds((prev) => prev.filter((id) => id !== mediaId));
    } else {
      await supabase.from("favorites").insert({
        media_id: mediaId,
        user_id: userId,
      });
      setFavoriteIds((prev) => [...prev, mediaId]);
    }
  }

  async function handleAddComment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedMedia || !userId || !newComment.trim()) return;

    const { data, error } = await supabase
      .from("comments")
      .insert({
        media_id: selectedMedia.id,
        user_id: userId,
        user_name: userName,
        content: newComment.trim(),
      })
      .select()
      .single();

    if (!error && data) {
      setComments((prev) => [...prev, data as CommentItem]);
      setNewComment("");

      if (selectedMedia.uploaded_by && selectedMedia.uploaded_by !== userId) {
        await supabase.from("notifications").insert({
          user_id: selectedMedia.uploaded_by,
          actor_name: userName,
          type: "comment",
          message: `${userName} commented on your upload in ${event?.title}`,
          event_id: eventId,
          media_id: selectedMedia.id,
        });
      }
    }
  }

  async function handleTagFriend() {
    if (!selectedMedia || !userId || !selectedTagUserId) return;
    const targetUser = allUsers.find((u) => u.id === selectedTagUserId);
    if (!targetUser) return;

    const { data, error } = await supabase
      .from("media_tags")
      .insert({
        media_id: selectedMedia.id,
        tagged_user_id: targetUser.id,
        tagged_user_name: targetUser.full_name,
        tagged_by: userId,
      })
      .select()
      .single();

    if (!error && data) {
      setTags((prev) => [...prev, data as TagItem]);
      setSelectedTagUserId("");

      if (targetUser.id !== userId) {
        await supabase.from("notifications").insert({
          user_id: targetUser.id,
          actor_name: userName,
          type: "tag",
          message: `${userName} tagged you in a photo from ${event?.title}`,
          event_id: eventId,
          media_id: selectedMedia.id,
        });
      }
    }
  }

  async function handleRemoveTag(tagId: string) {
    await supabase.from("media_tags").delete().eq("id", tagId);
    setTags((prev) => prev.filter((t) => t.id !== tagId));
  }

  function handleShare() {
    if (!selectedMedia) return;
    const shareUrl = `${window.location.origin}/events/${eventId}?media=${selectedMedia.id}`;
    navigator.clipboard.writeText(shareUrl);
    setShareMsg("Link copied to clipboard!");
  }

  async function handleWatermarkedDownload() {
    if (!selectedMedia || !event) return;
    const url = signedUrls[selectedMedia.s3_key];
    if (!url) return;

    setDownloading(true);
    try {
      await downloadWithWatermark(
        url,
        selectedMedia.file_name,
        selectedMedia.media_type,
        event.club_name,
        event.title,
        userRole
      );
    } finally {
      setDownloading(false);
    }
  }

  function addSelectedFiles(fileList: FileList | null) {
    if (!fileList) return;
    const next: PendingFile[] = [];

    Array.from(fileList).forEach((file) => {
      const isImage = file.type.startsWith("image/");
      const isVideo = file.type.startsWith("video/");
      if (!isImage && !isVideo) return;

      next.push({
        id: `${file.name}-${Date.now()}-${Math.random()}`,
        file,
        previewUrl: URL.createObjectURL(file),
        mediaType: isVideo ? "video" : "image",
      });
    });

    setPendingFiles((prev) => [...prev, ...next]);
  }

  function removePendingFile(id: string) {
    setPendingFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  }

  async function handleBulkUpload() {
    if (pendingFiles.length === 0) return;
    setUploading(true);
    setUploadError("");

    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      setUploadError("Please sign in first.");
      setUploading(false);
      return;
    }

    try {
      for (let i = 0; i < pendingFiles.length; i++) {
        const item = pendingFiles[i];
        setUploadStatus(
          `Uploading & AI-tagging ${i + 1} of ${pendingFiles.length}...`
        );

        const readyFile =
          item.mediaType === "image"
            ? await compressImageIfNeeded(item.file)
            : item.file;

        const urlRes = await fetch("/api/s3/upload-url", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            eventId,
            fileName: readyFile.name,
            contentType: readyFile.type || "application/octet-stream",
          }),
        });

        if (!urlRes.ok) {
          const errJson = await urlRes.json();
          throw new Error(errJson.error || "Failed to get upload URL");
        }

        const { uploadUrl, s3Key } = await urlRes.json();

        const s3Res = await fetch(uploadUrl, {
          method: "PUT",
          headers: {
            "Content-Type": readyFile.type || "application/octet-stream",
          },
          body: readyFile,
        });

        if (!s3Res.ok) {
          throw new Error(`S3 rejected upload for ${readyFile.name}`);
        }

        const { data: insertedMedia, error: dbErr } = await supabase
          .from("media")
          .insert({
            event_id: eventId,
            uploaded_by: session.user.id,
            s3_key: s3Key,
            file_name: readyFile.name,
            media_type: item.mediaType,
            file_size: readyFile.size,
          })
          .select()
          .single();

        if (dbErr) throw new Error(dbErr.message);

        // Automatically generate AI tags for uploaded images
        if (item.mediaType === "image" && insertedMedia) {
          try {
            await fetch("/api/ai/tag-image", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${session.access_token}`,
              },
              body: JSON.stringify({
                mediaId: insertedMedia.id,
                s3Key,
              }),
            });
          } catch {
            // Keep upload successful even if AI tagging fails
          }
        }

        URL.revokeObjectURL(item.previewUrl);
      }

      setPendingFiles([]);
      setUploadStatus("All files uploaded to AWS S3 & AI-tagged!");
      await loadAlbumAndMedia();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function handleDeleteMedia(mediaId: string) {
    if (!window.confirm("Remove this media from the album?")) return;
    await supabase.from("media").delete().eq("id", mediaId);
    if (selectedMedia?.id === mediaId) setSelectedMedia(null);
    await loadAlbumAndMedia();
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-300">
        Loading event album...
      </div>
    );
  }

  if (!event) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 px-4 text-slate-200">
        <h1 className="text-2xl font-bold">Album not found or Private</h1>
        <p className="mt-2 text-sm text-slate-400">
          This album either does not exist or is restricted to club members.
        </p>
        <Link
          href="/"
          className="mt-5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
        >
          ← Back to Home
        </Link>
      </div>
    );
  }

  const canUpload = userRole === "admin" || userRole === "photographer";
  const displayedMedia = showFavoritesOnly
    ? mediaList.filter((m) => favoriteIds.includes(m.id))
    : mediaList;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-6xl px-6 py-8">
        <div className="flex items-center justify-between">
          <Link href="/" className="text-sm text-indigo-400 hover:underline">
            ← Back to All Events
          </Link>
          {userId && (
            <div className="flex items-center gap-3">
              <NotificationBell userId={userId} />
              <span className="text-xs text-slate-400">
                {userName} ({userRole.toUpperCase()})
              </span>
            </div>
          )}
        </div>

        {/* Event Banner */}
        <div className="mt-6 rounded-2xl border border-slate-800 bg-slate-900 p-8">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="rounded-md bg-slate-800 px-2.5 py-1 text-indigo-300">
              {event.category}
            </span>
            <span
              className={`rounded-md px-2.5 py-1 ${
                event.visibility === "public"
                  ? "bg-emerald-500/10 text-emerald-300"
                  : "bg-amber-500/10 text-amber-300"
              }`}
            >
              {event.visibility === "public" ? "Public Album" : "Club Only"}
            </span>
            <span className="text-slate-400">
              {event.club_name} • {event.event_date}
            </span>
          </div>
          <h1 className="mt-4 text-3xl font-bold text-white">{event.title}</h1>
          {event.description && (
            <p className="mt-2 text-slate-300">{event.description}</p>
          )}
        </div>

        {/* Bulk Drag & Drop Upload Box */}
        {canUpload && (
          <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-6">
            <h2 className="text-lg font-semibold text-white">
              Bulk Upload Photos & Videos to AWS S3
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Photos are automatically compressed and AI-tagged during upload.
            </p>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                addSelectedFiles(e.dataTransfer.files);
              }}
              className={`mt-4 flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition ${
                isDragging
                  ? "border-indigo-400 bg-indigo-500/10"
                  : "border-slate-700 bg-slate-950/60"
              }`}
            >
              <p className="text-sm text-slate-300">
                Drag and drop multiple photos or videos here
              </p>
              <label className="mt-3 cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500">
                Browse Files
                <input
                  type="file"
                  multiple
                  accept="image/*,video/*"
                  className="hidden"
                  onChange={(e) => addSelectedFiles(e.target.files)}
                />
              </label>
            </div>

            {uploadError && (
              <div className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
                {uploadError}
              </div>
            )}

            {uploadStatus && !uploadError && (
              <div className="mt-4 text-sm text-emerald-300">
                {uploadStatus}
              </div>
            )}

            {pendingFiles.length > 0 && (
              <div className="mt-6">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-200">
                    Preview before upload ({pendingFiles.length} selected)
                  </span>
                  <button
                    onClick={handleBulkUpload}
                    disabled={uploading}
                    className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {uploading ? "Uploading..." : "Upload All to S3"}
                  </button>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4 md:grid-cols-5">
                  {pendingFiles.map((item) => (
                    <div
                      key={item.id}
                      className="relative overflow-hidden rounded-lg border border-slate-700 bg-slate-950"
                    >
                      {item.mediaType === "image" ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.previewUrl}
                          alt={item.file.name}
                          className="h-28 w-full object-cover"
                        />
                      ) : (
                        <video
                          src={item.previewUrl}
                          className="h-28 w-full object-cover"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => removePendingFile(item.id)}
                        className="absolute right-1 top-1 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white hover:bg-red-600"
                      >
                        ✕
                      </button>
                      <div className="truncate px-2 py-1 text-[11px] text-slate-400">
                        {Math.round(item.file.size / 1024)} KB • {item.file.name}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Album Gallery */}
        <section className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-bold text-white">
              Album Media ({displayedMedia.length})
            </h2>
            {userId && (
              <button
                type="button"
                onClick={() => setShowFavoritesOnly(!showFavoritesOnly)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                  showFavoritesOnly
                    ? "border-amber-500 bg-amber-500/20 text-amber-300"
                    : "border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800"
                }`}
              >
                {showFavoritesOnly
                  ? "★ Showing Favourites"
                  : "☆ Show Favourites Only"}
              </button>
            )}
          </div>

          {displayedMedia.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-slate-800 p-10 text-center text-sm text-slate-400">
              No media to show here yet.
            </div>
          ) : (
            <div className="mt-4 grid gap-5 sm:grid-cols-2 md:grid-cols-3">
              {displayedMedia.map((item) => {
                const url = signedUrls[item.s3_key];
                const canDelete =
                  userRole === "admin" || userId === item.uploaded_by;
                const isFav = favoriteIds.includes(item.id);

                return (
                  <div
                    key={item.id}
                    className="group overflow-hidden rounded-xl border border-slate-800 bg-slate-900 transition hover:border-indigo-500/60"
                  >
                    <div
                      onClick={() => openMediaModal(item)}
                      className="cursor-pointer"
                    >
                      {url ? (
                        item.media_type === "image" ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={url}
                            alt={item.file_name}
                            crossOrigin="anonymous"
                            className="h-56 w-full object-cover transition group-hover:scale-105"
                          />
                        ) : (
                          <video
                            src={url}
                            className="h-56 w-full bg-black object-cover"
                          />
                        )
                      ) : (
                        <div className="flex h-56 items-center justify-center text-xs text-slate-500">
                          Loading media...
                        </div>
                      )}
                    </div>

                    <div className="p-3">
                      <div className="flex items-center justify-between text-xs">
                        <button
                          type="button"
                          onClick={() => openMediaModal(item)}
                          className="truncate text-left text-slate-200 hover:text-indigo-300"
                        >
                          {item.file_name}
                        </button>
                        <div className="ml-2 flex shrink-0 items-center gap-3">
                          <button
                            type="button"
                            onClick={() => toggleFavorite(item.id)}
                            className="text-amber-400 hover:scale-110"
                            title="Add to Favourites"
                          >
                            {isFav ? "★" : "☆"}
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => handleDeleteMedia(item.id)}
                              className="text-red-400 hover:underline"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </div>

                      {item.ai_tags && item.ai_tags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {item.ai_tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-indigo-300"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Fullscreen Photo/Video Lightbox Modal */}
      {selectedMedia && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4">
          <div className="relative grid max-h-[90vh] w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 md:grid-cols-5">
            <button
              type="button"
              onClick={() => setSelectedMedia(null)}
              className="absolute right-3 top-3 z-10 rounded-full bg-black/70 px-3 py-1 text-sm font-bold text-white hover:bg-red-600"
            >
              ✕
            </button>

            <div className="flex items-center justify-center bg-black md:col-span-3">
              {selectedMedia.media_type === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={signedUrls[selectedMedia.s3_key]}
                  alt={selectedMedia.file_name}
                  crossOrigin="anonymous"
                  className="max-h-[80vh] w-full object-contain"
                />
              ) : (
                <video
                  src={signedUrls[selectedMedia.s3_key]}
                  controls
                  autoPlay
                  className="max-h-[80vh] w-full"
                />
              )}
            </div>

            <div className="flex max-h-[85vh] flex-col justify-between overflow-y-auto p-5 md:col-span-2">
              <div>
                <h3 className="pr-8 text-sm font-semibold text-white">
                  {selectedMedia.file_name}
                </h3>

                {/* AI Smart Tags */}
                <div className="mt-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      AI Smart Tags
                    </span>
                    {canUpload && selectedMedia.media_type === "image" && (
                      <button
                        type="button"
                        onClick={() => generateAiTagsForMedia(selectedMedia)}
                        disabled={aiTagging}
                        className="rounded bg-purple-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-purple-500 disabled:opacity-50"
                      >
                        {aiTagging ? "Tagging..." : "✨ Auto-Tag with AI"}
                      </button>
                    )}
                  </div>
                  {aiError && (
                    <p className="mt-1 text-xs text-red-400">{aiError}</p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selectedMedia.ai_tags &&
                    selectedMedia.ai_tags.length > 0 ? (
                      selectedMedia.ai_tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-purple-500/20 px-2.5 py-0.5 text-xs text-purple-300"
                        >
                          #{tag}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-slate-500">
                        No AI tags yet.
                      </span>
                    )}
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={toggleLike}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                      hasLiked
                        ? "border-rose-500 bg-rose-500/20 text-rose-300"
                        : "border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
                    }`}
                  >
                    {hasLiked ? "❤️ Liked" : "🤍 Like"} ({likeCount})
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleFavorite(selectedMedia.id)}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-amber-300 hover:bg-slate-700"
                  >
                    {favoriteIds.includes(selectedMedia.id)
                      ? "★ Favourited"
                      : "☆ Favourite"}
                  </button>

                  <button
                    type="button"
                    onClick={handleShare}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                  >
                    🔗 Share
                  </button>

                  <button
                    type="button"
                    onClick={handleWatermarkedDownload}
                    disabled={downloading}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                  >
                    {downloading
                      ? "Watermarking..."
                      : "⬇️ Download (Watermarked)"}
                  </button>
                </div>

                {shareMsg && (
                  <p className="mt-2 text-xs text-emerald-400">{shareMsg}</p>
                )}

                {/* Tag Friends Section */}
                <div className="mt-5 border-t border-slate-800 pt-4">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Tagged People
                  </h4>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {tags.length === 0 ? (
                      <span className="text-xs text-slate-500">
                        Nobody tagged yet.
                      </span>
                    ) : (
                      tags.map((t) => (
                        <span
                          key={t.id}
                          className="inline-flex items-center gap-1 rounded-full bg-indigo-500/20 px-2.5 py-0.5 text-xs text-indigo-300"
                        >
                          @{t.tagged_user_name}
                          {(userId === t.tagged_by ||
                            userId === t.tagged_user_id) && (
                            <button
                              type="button"
                              onClick={() => handleRemoveTag(t.id)}
                              className="text-indigo-200 hover:text-red-400"
                            >
                              ×
                            </button>
                          )}
                        </span>
                      ))
                    )}
                  </div>

                  {userId && (
                    <div className="mt-2 flex gap-2">
                      <select
                        value={selectedTagUserId}
                        onChange={(e) => setSelectedTagUserId(e.target.value)}
                        className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                      >
                        <option value="">Tag a club member...</option>
                        {allUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.full_name} ({u.role})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleTagFriend}
                        className="rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-600"
                      >
                        Tag
                      </button>
                    </div>
                  )}
                </div>

                {/* Comments Section */}
                <div className="mt-5 border-t border-slate-800 pt-4">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Comments ({comments.length})
                  </h4>
                  <div className="mt-2 max-h-40 space-y-2 overflow-y-auto">
                    {comments.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No comments yet.
                      </p>
                    ) : (
                      comments.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-lg bg-slate-950 p-2.5 text-xs"
                        >
                          <span className="font-semibold text-indigo-300">
                            {c.user_name}:{" "}
                          </span>
                          <span className="text-slate-200">{c.content}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {userId ? (
                <form onSubmit={handleAddComment} className="mt-4 flex gap-2">
                  <input
                    type="text"
                    value={newComment}
                    onChange={(e) => setNewComment(e.target.value)}
                    placeholder="Write a comment..."
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    Post
                  </button>
                </form>
              ) : (
                <p className="mt-4 text-xs text-slate-400">
                  <Link href="/login" className="text-indigo-400 underline">
                    Sign in
                  </Link>{" "}
                  to like, comment, or tag friends.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function EventAlbumPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-300">
          Loading event album...
        </div>
      }
    >
      <EventAlbumContent />
    </Suspense>
  );
}