import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, generateId } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { sanitizeText } from "@/lib/security";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ tickets: [] });

  const db = getDb();
  const sql = `
    SELECT st.*, u.full_name as user_name, u.email as user_email, o.order_number
    FROM support_tickets st
    JOIN users u ON u.id = st.user_id
    LEFT JOIN orders o ON o.id = st.order_id
  `;
  const tickets =
    user.role === "admin"
      ? db.prepare(`${sql} ORDER BY st.created_at DESC`).all()
      : db.prepare(`${sql} WHERE st.user_id = ? ORDER BY st.created_at DESC`).all(user.id);

  return NextResponse.json({ tickets });
}

const ticketSchema = z.object({
  orderId: z.string().optional(),
  category: z.enum(["order_issue", "refund", "delivery", "quality", "account", "other"]),
  subject: z.string().min(4).max(140),
  description: z.string().min(8).max(1000),
});

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in to submit a support ticket." }, { status: 401 });

  const body = await request.json();
  const parsed = ticketSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Please fill subject and description." }, { status: 400 });
  }

  const db = getDb();
  const id = generateId("tkt");
  const ticketNumber = `SUP-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`;

  db.prepare(`
    INSERT INTO support_tickets (id, ticket_number, user_id, order_id, category, subject, description)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    ticketNumber,
    user.id,
    parsed.data.orderId || null,
    parsed.data.category,
    sanitizeText(parsed.data.subject, 140),
    sanitizeText(parsed.data.description, 1000)
  );

  return NextResponse.json({ id, ticketNumber }, { status: 201 });
}
