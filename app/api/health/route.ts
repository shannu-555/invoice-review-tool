import { NextResponse } from "next/server";
import { checkDatabaseHealth } from "@/lib/db";
import { getConfiguredGeminiModels, testGeminiConnection } from "@/lib/gemini";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const env = {
    GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY?.trim()),
    GEMINI_MODEL: Boolean(process.env.GEMINI_MODEL?.trim()),
    GEMINI_FALLBACK_MODEL: Boolean(process.env.GEMINI_FALLBACK_MODEL?.trim()),
    ENABLE_SECOND_OPINION: Boolean(
      process.env.ENABLE_SECOND_OPINION?.trim().toLowerCase() === "true",
    ),
    DATABASE_URL: Boolean(process.env.DATABASE_URL?.trim()),
    BANK_HASH_PEPPER: Boolean(process.env.BANK_HASH_PEPPER?.trim()),
    APP_ACCESS_CODE: Boolean(process.env.APP_ACCESS_CODE?.trim()),
  };

  const models = getConfiguredGeminiModels();

  const [database, gemini] = await Promise.all([
    checkDatabaseHealth(),
    testGeminiConnection(),
  ]);

  return NextResponse.json({
    ok: gemini.ok,
    env,
    models: {
      primary: models.primary,
      fallback: models.fallback,
    },
    database,
    gemini,
    checkedAt: new Date().toISOString(),
  });
}
