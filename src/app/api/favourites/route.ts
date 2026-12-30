import { NextResponse } from "next/server";
import { getDb, generateId } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ favourites: [] });
  const db = getDb();
  const favourites = db
    .prepare("SELECT * FROM favourites WHERE user_id = ? ORDER BY created_at DESC")
    .all(user.id);
  return NextResponse.json({ favourites });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in to save favourites." }, { status: 401 });
  const body = (await request.json()) as { targetType?: "chef" | "dish"; targetId?: string };
  if (!body.targetType || !body.targetId) {
    return NextResponse.json({ error: "targetType and targetId are required." }, { status: 400 });
  }
  const db = getDb();
  const existing = db
    .prepare("SELECT id FROM favourites WHERE user_id = ? AND target_type = ? AND target_id = ?")
    .get(user.id, body.targetType, body.targetId) as { id: string } | undefined;

  if (existing) {
    db.prepare("DELETE FROM favourites WHERE id = ?").run(existing.id);
    return NextResponse.json({ saved: false });
  }

  db.prepare("INSERT INTO favourites (id, user_id, target_type, target_id) VALUES (?, ?, ?, ?)").run(
    generateId("fav"),
    user.id,
    body.targetType,
    body.targetId
  );
  return NextResponse.json({ saved: true });
}
