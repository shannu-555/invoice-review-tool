import { describe, expect, it } from "vitest";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

describe("rate limiter", () => {
  it("allows up to limit requests and blocks the next within the window", () => {
    const store = new Map();
    const baseNow = 1_700_000_000_000;

    for (let i = 0; i < 20; i += 1) {
      const res = checkRateLimit("192.0.2.1", {
        limit: 20,
        windowMs: 3_600_000,
        now: baseNow + i * 1000,
        storeMap: store,
      });
      expect(res.allowed).toBe(true);
      expect(res.remaining).toBe(20 - (i + 1));
    }

    const blocked = checkRateLimit("192.0.2.1", {
      limit: 20,
      windowMs: 3_600_000,
      now: baseNow + 25_000,
      storeMap: store,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("resets after the window elapses and isolates separate keys", () => {
    const store = new Map();
    const baseNow = 1_700_000_000_000;

    checkRateLimit("ip-a", { limit: 1, windowMs: 10_000, now: baseNow, storeMap: store });
    expect(
      checkRateLimit("ip-a", { limit: 1, windowMs: 10_000, now: baseNow + 1000, storeMap: store })
        .allowed,
    ).toBe(false);
    expect(
      checkRateLimit("ip-b", { limit: 1, windowMs: 10_000, now: baseNow + 1000, storeMap: store })
        .allowed,
    ).toBe(true);
    expect(
      checkRateLimit("ip-a", { limit: 1, windowMs: 10_000, now: baseNow + 10_001, storeMap: store })
        .allowed,
    ).toBe(true);
  });

  it("extracts client IP from x-forwarded-for", () => {
    const req = new Request("https://example.com/api/extract", {
      headers: { "x-forwarded-for": "203.0.113.5, 10.0.0.1" },
    });
    expect(getClientIp(req)).toBe("203.0.113.5");
  });
});
