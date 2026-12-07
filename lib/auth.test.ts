import { afterEach, describe, expect, it } from "vitest";
import {
  deriveAccessToken,
  isAccessGateEnabled,
  sanitizeNextPath,
  verifyAccessCode,
  verifyAccessCookie,
} from "@/lib/auth";

describe("access gate auth helpers", () => {
  const originalCode = process.env.APP_ACCESS_CODE;

  afterEach(() => {
    if (originalCode === undefined) {
      delete process.env.APP_ACCESS_CODE;
    } else {
      process.env.APP_ACCESS_CODE = originalCode;
    }
  });

  it("skips gate when APP_ACCESS_CODE is unset", async () => {
    delete process.env.APP_ACCESS_CODE;
    expect(isAccessGateEnabled()).toBe(false);
    expect(await verifyAccessCode("anything")).toBe(true);
    expect(await verifyAccessCookie(undefined)).toBe(true);
  });

  it("verifies access code and derived cookie when APP_ACCESS_CODE is set", async () => {
    process.env.APP_ACCESS_CODE = "council-secret-2025";
    expect(isAccessGateEnabled()).toBe(true);
    expect(await verifyAccessCode("council-secret-2025")).toBe(true);
    expect(await verifyAccessCode("wrong-code")).toBe(false);

    const token = await deriveAccessToken("council-secret-2025");
    expect(await verifyAccessCookie(token)).toBe(true);
    expect(await verifyAccessCookie("tampered-token")).toBe(false);
    expect(await verifyAccessCookie(undefined)).toBe(false);
  });

  it("prevents open redirects in sanitizeNextPath", () => {
    expect(sanitizeNextPath("/history")).toBe("/history");
    expect(sanitizeNextPath("//evil.example")).toBe("/");
    expect(sanitizeNextPath("https://evil.example")).toBe("/");
    expect(sanitizeNextPath(null)).toBe("/");
  });
});
