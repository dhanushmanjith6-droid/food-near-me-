import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getPersonalizedRecommendations } from "@/lib/ai";
import type { Language } from "@/lib/types";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  const { searchParams } = new URL(request.url);
  const langParam = searchParams.get("lang");
  const language: Language =
    langParam === "te" || user?.preferredLanguage === "te" ? "te" : "en";

  const result = await getPersonalizedRecommendations({
    userId: user?.id ?? null,
    language,
  });

  return NextResponse.json(result);
}
