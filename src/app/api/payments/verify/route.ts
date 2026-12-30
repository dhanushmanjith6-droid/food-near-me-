import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import {
  generateTestModePaymentSignature,
  isRazorpayLiveConfigured,
  verifyRazorpayPaymentOnServer,
} from "@/lib/payments";
import { getDb } from "@/lib/db";

const verifySchema = z.object({
  orderId: z.string().min(3),
  razorpayOrderId: z.string().min(3),
  razorpayPaymentId: z.string().min(3),
  razorpaySignature: z.string().optional(),
  useTestModeCheckout: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await request.json();
    const parsed = verifySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payment verification payload." }, { status: 400 });
    }

    const db = getDb();
    const order = db
      .prepare("SELECT customer_id FROM orders WHERE id = ?")
      .get(parsed.data.orderId) as { customer_id: string } | undefined;

    if (!order || (order.customer_id !== user.id && user.role !== "admin")) {
      return NextResponse.json({ error: "Order access denied." }, { status: 403 });
    }

    let signature = parsed.data.razorpaySignature || "";
    // Only in explicit local test_mode (when real Razorpay keys are absent) allow
    // the built-in Razorpay Test Checkout modal to sign with the sandbox secret so
    // server-side cryptographic verification runs identically to live mode.
    if (parsed.data.useTestModeCheckout && !isRazorpayLiveConfigured()) {
      signature = generateTestModePaymentSignature(
        parsed.data.razorpayOrderId,
        parsed.data.razorpayPaymentId
      );
    }

    const result = verifyRazorpayPaymentOnServer({
      orderId: parsed.data.orderId,
      razorpayOrderId: parsed.data.razorpayOrderId,
      razorpayPaymentId: parsed.data.razorpayPaymentId,
      razorpaySignature: signature,
    });

    if (!result.verified) {
      return NextResponse.json(
        { verified: false, error: result.reason || "Payment signature verification failed." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      verified: true,
      mode: isRazorpayLiveConfigured() ? "live" : "test_mode",
      message: "Payment cryptographically verified on server.",
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
