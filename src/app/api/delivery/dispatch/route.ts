import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireRole } from "@/lib/auth";
import { allocateAndDispatchDelivery, cancelActiveDelivery } from "@/lib/delivery/engine";

const dispatchSchema = z.object({
  orderId: z.string().min(3),
  preferredProviderCode: z
    .enum(["zomato", "swiggy", "shadowfax", "shiprocket_quick", "ondc", "foodnearme_own"])
    .optional(),
  dispatchMode: z.enum(["auto", "manual", "fallback"]).default("auto"),
  allowFallback: z.boolean().default(true),
  cancelExistingFirst: z.boolean().default(false),
});

export async function POST(request: Request) {
  try {
    const user = await requireRole(["admin", "chef"]);
    const body = await request.json();
    const parsed = dispatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid dispatch parameters." }, { status: 400 });
    }

    if (parsed.data.cancelExistingFirst) {
      await cancelActiveDelivery({
        orderId: parsed.data.orderId,
        reason: "Re-dispatched to alternate provider",
        actorUserId: user.id,
      });
    }

    const result = await allocateAndDispatchDelivery({
      orderId: parsed.data.orderId,
      preferredProviderCode: parsed.data.preferredProviderCode,
      dispatchMode: parsed.data.dispatchMode,
      allowFallback: parsed.data.allowFallback,
      actorUserId: user.id,
    });

    return NextResponse.json(result, { status: result.success ? 200 : 422 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
