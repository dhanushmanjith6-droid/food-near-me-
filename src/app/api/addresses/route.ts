import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, generateId } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { getLocalityCoordinates } from "@/lib/delivery/geo";
import { sanitizeText } from "@/lib/security";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ addresses: [] });
  const db = getDb();
  const addresses = db
    .prepare("SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC")
    .all(user.id);
  return NextResponse.json({ addresses });
}

const addressSchema = z.object({
  label: z.enum(["Home", "Work", "Other"]).default("Home"),
  recipientName: z.string().min(2).max(80),
  recipientPhone: z.string().min(10).max(16),
  line1: z.string().min(4).max(200),
  landmark: z.string().max(120).optional(),
  locality: z.string().min(2).max(100),
  pincode: z.string().min(5).max(10),
  isDefault: z.boolean().optional(),
});

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });

  const body = await request.json();
  const parsed = addressSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Please fill all required address fields." }, { status: 400 });
  }

  const db = getDb();
  const d = parsed.data;
  const coords = getLocalityCoordinates(d.locality);
  if (d.isDefault) {
    db.prepare("UPDATE addresses SET is_default = 0 WHERE user_id = ?").run(user.id);
  }

  const id = generateId("addr");
  db.prepare(`
    INSERT INTO addresses (id, user_id, label, recipient_name, recipient_phone, line1, landmark, locality, city, pincode, latitude, longitude, is_default)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Hyderabad', ?, ?, ?, ?)
  `).run(
    id,
    user.id,
    d.label,
    sanitizeText(d.recipientName, 80),
    sanitizeText(d.recipientPhone, 16),
    sanitizeText(d.line1, 200),
    d.landmark ? sanitizeText(d.landmark, 120) : null,
    sanitizeText(d.locality, 100),
    sanitizeText(d.pincode, 10),
    coords.latitude,
    coords.longitude,
    d.isDefault ? 1 : 0
  );

  const address = db.prepare("SELECT * FROM addresses WHERE id = ?").get(id);
  return NextResponse.json({ address }, { status: 201 });
}

export async function DELETE(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Address id required." }, { status: 400 });
  const db = getDb();
  db.prepare("DELETE FROM addresses WHERE id = ? AND user_id = ?").run(id, user.id);
  return NextResponse.json({ deleted: true });
}
