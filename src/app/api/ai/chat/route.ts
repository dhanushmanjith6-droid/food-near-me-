import { NextResponse } from "next/server";
import { answerSupportChat } from "@/lib/ai";
import { checkRateLimit } from "@/lib/security";
import type { Language } from "@/lib/types";

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for") || "local";
  if (!checkRateLimit(`ai-chat:${ip}`, 40, 60_000).allowed) {
    return NextResponse.json({ error: "Rate limit reached." }, { status: 429 });
  }

  const body = (await request.json()) as {
    message?: string;
    language?: Language;
    recentOrderNumber?: string;
  };
  if (!body.message || !body.message.trim()) {
    return NextResponse.json({ error: "Message is required." }, { status: 400 });
  }

  const result = await answerSupportChat({
    message: body.message.trim(),
    language: body.language || "en",
    recentOrderNumber: body.recentOrderNumber,
  });

  return NextResponse.json(result);
}
