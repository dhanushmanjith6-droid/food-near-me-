import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { reconcileCheckoutSession } from "@/lib/checkout";

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const body = (await request.json()) as {
    checkoutSessionId?: string;
    providerOrderId?: string;
    confirmedPaymentId?: string;
  };

  if (!body.checkoutSessionId && !body.providerOrderId) {
    return NextResponse.json(
      { error: "Provide checkoutSessionId or providerOrderId." },
      { status: 400 }
    );
  }

  // Ownership check if non-admin
  if (user.role !== "admin") {
    const db = getDb();
    const sess = (body.checkoutSessionId
      ? db.prepare("SELECT customer_id FROM checkout_sessions WHERE id = ?").get(body.checkoutSessionId)
      : db
          .prepare("SELECT customer_id FROM checkout_sessions WHERE provider_order_id = ?")
          .get(body.providerOrderId ?? "")) as { customer_id: string } | undefined;

    if (!sess || sess.customer_id !== user.id) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }
  }

  const res = await reconcileCheckoutSession({
    checkoutSessionId: body.checkoutSessionId,
    providerOrderId: body.providerOrderId,
    // Only admin can pass a manual gateway payment reconciliation reference
    confirmedPaymentId: user.role === "admin" ? body.confirmedPaymentId : undefined,
    actor: user.role === "admin" ? "admin" : "customer",
  });

  return NextResponse.json(res);
}
