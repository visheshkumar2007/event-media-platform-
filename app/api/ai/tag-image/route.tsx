import { NextResponse } from "next/server";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { createClient } from "@supabase/supabase-js";
import { s3Client } from "../../../../lib/s3";

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get("authorization");
    if (!authHeader) {
      return NextResponse.json({ error: "Not logged in" }, { status: 401 });
    }

    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json(
        { error: "GEMINI_API_KEY is missing in .env.local" },
        { status: 500 }
      );
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Invalid session" }, { status: 401 });
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (!profile || !["admin", "photographer"].includes(profile.role)) {
      return NextResponse.json(
        { error: "Only Admins and Photographers can run AI tagging" },
        { status: 403 }
      );
    }

    const { mediaId, s3Key } = await req.json();

    // Download image bytes from AWS S3
    const s3Res = await s3Client.send(
      new GetObjectCommand({
        Bucket: process.env.AWS_S3_BUCKET_NAME!,
        Key: s3Key,
      })
    );

    const bytes = await s3Res.Body?.transformToByteArray();
    if (!bytes) {
      return NextResponse.json(
        { error: "Could not read image from S3" },
        { status: 400 }
      );
    }

    const base64 = Buffer.from(bytes).toString("base64");
    const mimeType = s3Res.ContentType || "image/jpeg";

    // Ask Gemini Vision to generate clean scene tags
    const geminiRes = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": process.env.GEMINI_API_KEY,
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: "Look at this club event photo. Return ONLY 4 to 6 short lowercase single-word or two-word tags separated by commas (examples: mountains, beach, sports, crowd, stage, portrait, workshop, indoor, outdoor, celebration). Do not include numbers, bullet points, or any other text.",
                },
                {
                  inline_data: {
                    mime_type: mimeType,
                    data: base64,
                  },
                },
              ],
            },
          ],
        }),
      }
    );

    const geminiJson = await geminiRes.json();
    if (!geminiRes.ok) {
      return NextResponse.json(
        { error: geminiJson?.error?.message || "Gemini API error" },
        { status: 500 }
      );
    }

    const rawText: string =
      geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || "";

    const tags = rawText
      .split(",")
      .map((t) => t.trim().toLowerCase().replace(/^#/, ""))
      .filter((t) => t.length > 0 && t.length <= 25)
      .slice(0, 6);

    const { error: dbError } = await supabase
      .from("media")
      .update({ ai_tags: tags })
      .eq("id", mediaId);

    if (dbError) {
      return NextResponse.json({ error: dbError.message }, { status: 500 });
    }

    return NextResponse.json({ tags });
  } catch (err) {
    console.error("AI tag error:", err);
    return NextResponse.json(
      { error: "Failed to generate AI tags" },
      { status: 500 }
    );
  }
}