import { NextResponse } from "next/server";
import { runSmartFoodSearch } from "@/lib/ai";
import { checkRateLimit } from "@/lib/security";
import type { Language } from "@/lib/types";

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for") || "local";
  if (!checkRateLimit(`ai-search:${ip}`, 40, 60_000).allowed) {
    return NextResponse.json({ error: "Too many AI search requests. Wait a moment." }, { status: 429 });
  }

  const body = (await request.json()) as {
    query?: string;
    dietaryPreference?: string;
    spicePreference?: string;
    maxPrice?: number;
    language?: Language;
  };

  if (!body.query || body.query.trim().length < 2) {
    return NextResponse.json({ error: "Enter a search prompt (e.g. 'light spicy Telugu lunch under ₹180')." }, { status: 400 });
  }

  const result = await runSmartFoodSearch({
    query: body.query.trim(),
    dietaryPreference: body.dietaryPreference,
    spicePreference: body.spicePreference,
    maxPrice: body.maxPrice,
    language: body.language || "en",
  });

  return NextResponse.json(result);
}
