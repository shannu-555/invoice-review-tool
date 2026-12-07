export const ACCESS_COOKIE_NAME = "council_access_token";

const TOKEN_SALT = "council-invoice-triage-access-v1";

export function isAccessGateEnabled(): boolean {
  return Boolean(process.env.APP_ACCESS_CODE?.trim());
}

/**
 * Derives a deterministic SHA-256 hex token from the configured APP_ACCESS_CODE
 * using Web Crypto so it works in both Edge Middleware and Node route handlers.
 */
export async function deriveAccessToken(accessCode: string): Promise<string> {
  const data = new TextEncoder().encode(`${TOKEN_SALT}:${accessCode}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyAccessCode(candidate: string): Promise<boolean> {
  const configured = process.env.APP_ACCESS_CODE?.trim();
  if (!configured) return true;
  const candidateToken = await deriveAccessToken(candidate.trim());
  const expectedToken = await deriveAccessToken(configured);
  return constantTimeEqual(candidateToken, expectedToken);
}

export async function verifyAccessCookie(
  cookieValue: string | undefined,
): Promise<boolean> {
  const configured = process.env.APP_ACCESS_CODE?.trim();
  if (!configured) return true;
  if (!cookieValue) return false;
  const expectedToken = await deriveAccessToken(configured);
  return constantTimeEqual(cookieValue, expectedToken);
}

export function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return "/";
  }
  return trimmed;
}
