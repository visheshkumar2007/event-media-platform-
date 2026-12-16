import { NextResponse } from "next/server";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createClient } from "@supabase/supabase-js";
import { s3Client } from "../../../../lib/s3";

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get("authorization");
    if (!authHeader) {
      return NextResponse.json({ error: "Not logged in" }, { status: 401 });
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
        { error: "Only Admins and Photographers can upload media" },
        { status: 403 }
      );
    }

    const { eventId, fileName, contentType } = await req.json();
    const safeName = String(fileName).replace(/[^a-zA-Z0-9._-]/g, "_");
    const s3Key = `events/${eventId}/${Date.now()}-${safeName}`;

    const command = new PutObjectCommand({
      Bucket: process.env.AWS_S3_BUCKET_NAME!,
      Key: s3Key,
      ContentType: contentType,
    });

    const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn: 300 });

    return NextResponse.json({ uploadUrl, s3Key });
  } catch (err) {
    console.error("S3 upload-url error:", err);
    return NextResponse.json(
      { error: "Failed to generate S3 upload URL" },
      { status: 500 }
    );
  }
}