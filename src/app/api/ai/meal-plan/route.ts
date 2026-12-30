import { NextResponse } from "next/server";
import { generateAiMealPlan } from "@/lib/ai";
import { checkRateLimit } from "@/lib/security";
import type { Language } from "@/lib/types";

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for") || "local";
  if (!checkRateLimit(`ai-plan:${ip}`, 25, 60_000).allowed) {
    return NextResponse.json({ error: "Rate limit reached." }, { status: 429 });
  }

  const body = (await request.json()) as {
    days?: number;
    dietaryPreference?: string;
    spicePreference?: string;
    budgetPerDay?: number;
    language?: Language;
  };

  const result = await generateAiMealPlan({
    days: Number(body.days || 5),
    dietaryPreference: body.dietaryPreference || "veg",
    spicePreference: body.spicePreference || "medium",
    budgetPerDay: Number(body.budgetPerDay || 450),
    language: body.language || "en",
  });

  return NextResponse.json(result);
}
