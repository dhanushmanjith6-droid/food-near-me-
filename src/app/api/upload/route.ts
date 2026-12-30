import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getSupabaseAdminClient } from "@/lib/supabase";

const ALLOWED_MIMES: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Authentication required for uploads." }, { status: 401 });

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const bucket = String(formData.get("bucket") || "food-images");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No image file provided." }, { status: 400 });
    }

    const ext = ALLOWED_MIMES[file.type];
    if (!ext) {
      return NextResponse.json(
        { error: "Only JPEG, PNG, and WebP images are permitted." },
        { status: 400 }
      );
    }

    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "Image exceeds 5 MB security limit." }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const safeName = `${user.id.slice(0, 8)}_${Date.now()}_${crypto.randomBytes(4).toString("hex")}${ext}`;

    // Use Supabase Storage when configured
    const supa = getSupabaseAdminClient();
    if (supa) {
      const targetBucket = ["food-images", "kitchen-photos"].includes(bucket) ? bucket : "food-images";
      const { error } = await supa.storage.from(targetBucket).upload(safeName, buffer, {
        contentType: file.type,
        upsert: false,
      });
      if (!error) {
        const { data } = supa.storage.from(targetBucket).getPublicUrl(safeName);
        return NextResponse.json({ url: data.publicUrl, storage: "supabase" }, { status: 201 });
      }
    }

    // Local secure storage inside public/uploads/
    const uploadDir = path.join(process.cwd(), "public", "uploads");
    fs.mkdirSync(uploadDir, { recursive: true });
    fs.writeFileSync(path.join(uploadDir, safeName), buffer);

    return NextResponse.json({ url: `/uploads/${safeName}`, storage: "local" }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message || "Upload failed." }, { status: 500 });
  }
}
