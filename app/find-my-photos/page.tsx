"use client";

import { useEffect, useState } from "react";
import Script from "next/script";
import Link from "next/link";
import { supabase } from "../../lib/supabase";

type FaceDetectionResult = {
  descriptor: Float32Array;
};

type FaceApiLib = {
  nets: {
    ssdMobilenetv1: { loadFromUri: (url: string) => Promise<void> };
    faceLandmark68Net: { loadFromUri: (url: string) => Promise<void> };
    faceRecognitionNet: { loadFromUri: (url: string) => Promise<void> };
  };
  detectSingleFace: (img: HTMLImageElement) => {
    withFaceLandmarks: () => {
      withFaceDescriptor: () => Promise<FaceDetectionResult | undefined>;
    };
  };
  detectAllFaces: (img: HTMLImageElement) => {
    withFaceLandmarks: () => {
      withFaceDescriptors: () => Promise<FaceDetectionResult[]>;
    };
  };
  euclideanDistance: (a: Float32Array, b: Float32Array) => number;
};

type MatchedPhoto = {
  id: string;
  event_id: string;
  eventTitle: string;
  file_name: string;
  url: string;
  confidence: number;
};

const MODEL_URL =
  "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model";

function getFaceApi(): FaceApiLib | undefined {
  return (window as unknown as { faceapi?: FaceApiLib }).faceapi;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export default function FindMyPhotosPage() {
  const [modelsReady, setModelsReady] = useState(false);
  const [modelStatus, setModelStatus] = useState(
    "Loading facial recognition AI models..."
  );

  const [selfiePreview, setSelfiePreview] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState("");
  const [error, setError] = useState("");
  const [matches, setMatches] = useState<MatchedPhoto[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  async function initModels() {
    const faceapi = getFaceApi();
    if (!faceapi || modelsReady) return;

    try {
      setModelStatus("Downloading face recognition neural network...");
      await faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL);
      await faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL);
      await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL);
      setModelsReady(true);
      setModelStatus("AI Face Recognition Ready!");
    } catch {
      setModelStatus("Failed to load face recognition models. Refresh page.");
    }
  }

  useEffect(() => {
    if (getFaceApi()) initModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSelfieSelect(file: File | undefined) {
    if (!file) return;
    const faceapi = getFaceApi();
    if (!faceapi || !modelsReady) {
      setError("AI models are still loading, please wait a few seconds.");
      return;
    }

    setError("");
    setMatches([]);
    setHasSearched(false);
    setScanning(true);

    const previewUrl = URL.createObjectURL(file);
    setSelfiePreview(previewUrl);

    try {
      setScanProgress("Analyzing your reference selfie...");
      const selfieImg = await loadImageElement(previewUrl);
      const selfieDet = await faceapi
        .detectSingleFace(selfieImg)
        .withFaceLandmarks()
        .withFaceDescriptor();

      if (!selfieDet) {
        setError(
          "No clear face detected in your selfie. Please upload a front-facing photo."
        );
        setScanning(false);
        return;
      }

      setScanProgress("Fetching accessible event photos from AWS S3...");
      const {
        data: { session },
      } = await supabase.auth.getSession();

      const { data: eventsData } = await supabase
        .from("events")
        .select("id, title");
      const eventTitleMap: Record<string, string> = {};
      (eventsData || []).forEach((e) => {
        eventTitleMap[e.id] = e.title;
      });

      const { data: mediaData } = await supabase
        .from("media")
        .select("id, event_id, s3_key, file_name, media_type")
        .eq("media_type", "image")
        .order("created_at", { ascending: false });

      const images = mediaData || [];
      if (images.length === 0) {
        setHasSearched(true);
        setScanning(false);
        setScanProgress("No photos in albums yet.");
        return;
      }

      // Group keys by eventId and request signed S3 URLs
      const grouped: Record<string, string[]> = {};
      images.forEach((m) => {
        if (!grouped[m.event_id]) grouped[m.event_id] = [];
        grouped[m.event_id].push(m.s3_key);
      });

      const signedUrls: Record<string, string> = {};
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
          Object.assign(signedUrls, json.urls || {});
        }
      }

      const found: MatchedPhoto[] = [];

      for (let i = 0; i < images.length; i++) {
        const item = images[i];
        const s3Url = signedUrls[item.s3_key];
        if (!s3Url) continue;

        setScanProgress(`Scanning photo ${i + 1} of ${images.length}...`);

        try {
          const res = await fetch(s3Url, { mode: "cors", cache: "no-store" });
          const blob = await res.blob();
          const objUrl = URL.createObjectURL(blob);
          const photoImg = await loadImageElement(objUrl);

          const detections = await faceapi
            .detectAllFaces(photoImg)
            .withFaceLandmarks()
            .withFaceDescriptors();

          URL.revokeObjectURL(objUrl);

          let bestDist = 999;
          for (const d of detections) {
            const dist = faceapi.euclideanDistance(
              selfieDet.descriptor,
              d.descriptor
            );
            if (dist < bestDist) bestDist = dist;
          }

          // Standard face-api match threshold (< 0.58)
          if (bestDist < 0.58) {
            found.push({
              id: item.id,
              event_id: item.event_id,
              eventTitle: eventTitleMap[item.event_id] || "Event Album",
              file_name: item.file_name,
              url: s3Url,
              confidence: Math.max(
                50,
                Math.min(99, Math.round((1 - bestDist) * 100))
              ),
            });
          }
        } catch {
          // Skip unreadable image and continue scanning
        }
      }

      setMatches(found);
      setHasSearched(true);
      setScanProgress(`Scan complete! Found ${found.length} matching photo(s).`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed during face scan."
      );
    } finally {
      setScanning(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <Script
        src="https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/dist/face-api.js"
        strategy="afterInteractive"
        onLoad={initModels}
      />

      <div className="mx-auto max-w-5xl px-6 py-8">
        <div className="flex items-center justify-between">
          <Link href="/" className="text-sm text-indigo-400 hover:underline">
            ← Back to Home
          </Link>
          <span
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              modelsReady
                ? "bg-emerald-500/15 text-emerald-300"
                : "bg-amber-500/15 text-amber-300"
            }`}
          >
            {modelStatus}
          </span>
        </div>

        <div className="mt-6 rounded-2xl border border-slate-800 bg-slate-900 p-8">
          <h1 className="text-3xl font-bold text-white">
            Find My Photos (Facial Recognition)
          </h1>
          <p className="mt-2 text-sm text-slate-300">
            Upload one reference selfie and AI will automatically scan all
            accessible event albums to find photos containing you.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-6">
            <label
              className={`cursor-pointer rounded-xl px-5 py-3 text-sm font-semibold text-white transition ${
                modelsReady && !scanning
                  ? "bg-indigo-600 hover:bg-indigo-500"
                  : "cursor-not-allowed bg-slate-700 opacity-60"
              }`}
            >
              {scanning ? "Scanning Albums..." : "Upload Reference Selfie"}
              <input
                type="file"
                accept="image/*"
                disabled={!modelsReady || scanning}
                className="hidden"
                onChange={(e) => handleSelfieSelect(e.target.files?.[0])}
              />
            </label>

            {selfiePreview && (
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={selfiePreview}
                  alt="Reference selfie"
                  className="h-16 w-16 rounded-full border-2 border-indigo-500 object-cover"
                />
                <span className="text-xs text-slate-400">Your Selfie</span>
              </div>
            )}
          </div>

          {scanProgress && (
            <p className="mt-4 text-sm text-indigo-300">{scanProgress}</p>
          )}
          {error && (
            <div className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
              {error}
            </div>
          )}
        </div>

        {/* Personalized Matching Section */}
        {hasSearched && (
          <section className="mt-10">
            <h2 className="text-2xl font-bold text-white">
              Your Personalized Matches ({matches.length})
            </h2>

            {matches.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-slate-800 p-10 text-center text-sm text-slate-400">
                No matching photos found in accessible albums. Try another clear
                front-facing selfie!
              </div>
            ) : (
              <div className="mt-5 grid gap-5 sm:grid-cols-2 md:grid-cols-3">
                {matches.map((m) => (
                  <Link
                    key={m.id}
                    href={`/events/${m.event_id}?media=${m.id}`}
                    className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900 transition hover:border-indigo-500"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={m.url}
                      alt={m.file_name}
                      className="h-56 w-full object-cover"
                    />
                    <div className="flex items-center justify-between p-3 text-xs">
                      <div>
                        <div className="font-semibold text-white">
                          {m.eventTitle}
                        </div>
                        <div className="text-slate-400">{m.file_name}</div>
                      </div>
                      <span className="rounded-full bg-emerald-500/20 px-2.5 py-1 font-semibold text-emerald-300">
                        {m.confidence}% match
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}