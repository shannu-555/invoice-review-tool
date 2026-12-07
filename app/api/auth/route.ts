import { NextResponse } from "next/server";
import {
  ACCESS_COOKIE_NAME,
  deriveAccessToken,
  isAccessGateEnabled,
  verifyAccessCode,
} from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isAccessGateEnabled()) {
    return NextResponse.json({ authenticated: true, gateEnabled: false });
  }

  const body = (await request.json().catch(() => null)) as {
    accessCode?: unknown;
  } | null;

  const candidate =
    typeof body?.accessCode === "string" ? body.accessCode : "";

  if (!candidate.trim()) {
    return NextResponse.json(
      { error: "Please enter the access code." },
      { status: 400 },
    );
  }

  const valid = await verifyAccessCode(candidate);
  if (!valid) {
    console.warn("[api/auth] invalid_access_code");
    return NextResponse.json(
      { error: "Incorrect access code." },
      { status: 401 },
    );
  }

  const configured = process.env.APP_ACCESS_CODE!.trim();
  const token = await deriveAccessToken(configured);

  const response = NextResponse.json({ authenticated: true });
  response.cookies.set(ACCESS_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7, // 7 days
  });
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ authenticated: false });
  response.cookies.set(ACCESS_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
