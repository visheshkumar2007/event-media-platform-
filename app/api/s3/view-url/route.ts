import { NextResponse } from "next/server";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createClient } from "@supabase/supabase-js";
import { s3Client } from "../../../../lib/s3";

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get("authorization") || "";
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      authHeader ? { global: { headers: { Authorization: authHeader } } } : {}
    );

    const { eventId, keys } = (await req.json()) as {
      eventId: string;
      keys: string[];
    };

    // Verify user has access to this event (Supabase RLS handles public vs private!)
    const { data: event } = await supabase
      .from("events")
      .select("id")
      .eq("id", eventId)
      .single();

    if (!event) {
      return NextResponse.json({ error: "Access denied" }, { status: 403 });
    }

    const urls: Record<string, string> = {};
    for (const key of keys) {
      const command = new GetObjectCommand({
        Bucket: process.env.AWS_S3_BUCKET_NAME!,
        Key: key,
      });
      urls[key] = await getSignedUrl(s3Client, command, { expiresIn: 3600 });
    }

    return NextResponse.json({ urls });
  } catch (err) {
    console.error("S3 view-url error:", err);
    return NextResponse.json(
      { error: "Failed to load media URLs" },
      { status: 500 }
    );
  }
}