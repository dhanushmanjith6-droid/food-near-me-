import { NextResponse } from "next/server";
import { verifyRazorpayWebhookSignature } from "@/lib/payments";
import { getDb } from "@/lib/db";

export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-razorpay-signature");

  if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
    return NextResponse.json({ error: "Invalid Razorpay webhook signature." }, { status: 401 });
  }

  try {
    const payload = JSON.parse(rawBody) as {
      event?: string;
      payload?: {
        payment?: { entity?: { id?: string; order_id?: string; status?: string } };
      };
    };

    const entity = payload.payload?.payment?.entity;
    if (entity?.order_id && payload.event === "payment.captured") {
      const db = getDb();
      db.prepare(`
        UPDATE payments
        SET provider_payment_id = COALESCE(?, provider_payment_id),
            signature_verified = 1,
            status = 'captured',
            updated_at = datetime('now')
        WHERE provider_order_id = ?
      `).run(entity.id ?? null, entity.order_id);

      db.prepare(`
        UPDATE orders
        SET payment_status = 'paid', updated_at = datetime('now')
        WHERE id IN (SELECT order_id FROM payments WHERE provider_order_id = ?)
      `).run(entity.order_id);
    }

    return NextResponse.json({ received: true });
  } catch {
    return NextResponse.json({ error: "Malformed webhook payload." }, { status: 400 });
  }
}
