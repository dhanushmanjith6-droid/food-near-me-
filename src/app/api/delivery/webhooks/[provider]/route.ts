import { NextResponse } from "next/server";
import { processDeliveryWebhook } from "@/lib/delivery/engine";
import { checkRateLimit } from "@/lib/security";
import type { DeliveryProviderCode } from "@/lib/types";

const VALID_PROVIDERS = new Set<DeliveryProviderCode>([
  "zomato",
  "swiggy",
  "shadowfax",
  "shiprocket_quick",
  "ondc",
  "foodnearme_own",
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> }
) {
  const { provider } = await context.params;
  if (!VALID_PROVIDERS.has(provider as DeliveryProviderCode)) {
    return NextResponse.json({ error: "Unknown delivery provider webhook." }, { status: 404 });
  }

  const ip = request.headers.get("x-forwarded-for") || "webhook";
  const rl = checkRateLimit(`wh:${provider}:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Webhook rate limit exceeded." }, { status: 429 });
  }

  const rawBody = await request.text();
  const signatureHeader =
    request.headers.get("x-foodnearme-signature") ||
    request.headers.get("x-webhook-signature") ||
    request.headers.get("x-signature");

  const result = await processDeliveryWebhook({
    providerCode: provider as DeliveryProviderCode,
    rawBody,
    signatureHeader,
    autoFallbackOnFailure: true,
  });

  return NextResponse.json(result, { status: result.httpStatus });
}
