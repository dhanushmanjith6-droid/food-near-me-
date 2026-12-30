import { NextResponse } from "next/server";
import { verifyRazorpayWebhookSignature } from "@/lib/payments";
import { reconcileCheckoutSession } from "@/lib/checkout";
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
      // Idempotently convert any pending checkout_session into a confirmed order!
      const reconciled = await reconcileCheckoutSession({
        providerOrderId: entity.order_id,
        confirmedPaymentId: entity.id || `pay_wh_${Date.now()}`,
        actor: "webhook",
      });
      return NextResponse.json({ received: true, reconciled });
    }

    if (entity?.order_id && payload.event === "payment.failed") {
      const db = getDb();
      db.prepare(
        "UPDATE checkout_sessions SET status = 'failed', updated_at = datetime('now') WHERE provider_order_id = ? AND converted_order_id IS NULL"
      ).run(entity.order_id);
    }

    return NextResponse.json({ received: true });
  } catch {
    return NextResponse.json({ error: "Malformed webhook payload." }, { status: 400 });
  }
}
