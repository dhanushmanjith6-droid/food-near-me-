import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import {
  generateTestModePaymentSignature,
  isRazorpayLiveConfigured,
} from "@/lib/payments";
import { verifyAndFinalizeCheckoutSession } from "@/lib/checkout";
import { isProductionRuntimeEnv } from "@/lib/env";

const verifySchema = z.object({
  checkoutSessionId: z.string().min(3),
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

    let signature = parsed.data.razorpaySignature || "";
    // Strictly block test-mode client signature helper in production or when live keys exist
    if (
      parsed.data.useTestModeCheckout &&
      !isRazorpayLiveConfigured() &&
      !isProductionRuntimeEnv()
    ) {
      signature = generateTestModePaymentSignature(
        parsed.data.razorpayOrderId,
        parsed.data.razorpayPaymentId
      );
    }

    const result = await verifyAndFinalizeCheckoutSession({
      checkoutSessionId: parsed.data.checkoutSessionId,
      customerId: user.id,
      isAdmin: user.role === "admin",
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
      orderId: result.orderId,
      orderNumber: result.orderNumber,
      alreadyConverted: result.alreadyConverted,
      mode: isRazorpayLiveConfigured() ? "live" : "test_mode",
      message: "Payment cryptographically verified and order atomically confirmed.",
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
