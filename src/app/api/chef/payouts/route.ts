import { NextResponse } from "next/server";
import { AuthError, requireRole } from "@/lib/auth";
import { getDb, generateId } from "@/lib/db";
import { sanitizeText } from "@/lib/security";

export async function POST(request: Request) {
  try {
    const user = await requireRole(["chef", "delivery_partner"]);
    const body = (await request.json()) as { amount?: number; upiOrBank?: string };
    const amount = Number(body.amount || 0);
    if (!amount || amount < 100 || !body.upiOrBank) {
      return NextResponse.json(
        { error: "Minimum withdrawal is ₹100 with a valid UPI ID or bank account reference." },
        { status: 400 }
      );
    }

    const db = getDb();
    const table = user.role === "chef" ? "chef_profiles" : "delivery_partners";
    const row = db
      .prepare(`SELECT available_earnings FROM ${table} WHERE user_id = ?`)
      .get(user.id) as { available_earnings: number } | undefined;

    if (!row || row.available_earnings < amount) {
      return NextResponse.json(
        { error: `Insufficient eligible earnings (Available: ₹${row?.available_earnings ?? 0}).` },
        { status: 400 }
      );
    }

    db.prepare(`UPDATE ${table} SET available_earnings = available_earnings - ?, updated_at = datetime('now') WHERE user_id = ?`).run(
      amount,
      user.id
    );

    const id = generateId("payreq");
    const masked =
      body.upiOrBank.length > 6
        ? `${body.upiOrBank.slice(0, 3)}****${body.upiOrBank.slice(-4)}`
        : sanitizeText(body.upiOrBank, 40);

    db.prepare(`
      INSERT INTO payout_requests (id, user_id, role, amount, upi_or_bank_masked, status)
      VALUES (?, ?, ?, ?, ?, 'pending')
    `).run(id, user.id, user.role, amount, masked);

    return NextResponse.json({ id, status: "pending", amount }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
