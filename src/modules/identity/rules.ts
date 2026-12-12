/**
 * Sanitizes an optional post-auth redirect target to strictly allow
 * single-slash relative in-app paths (blocks open redirects like `//evil.com`).
 */
export function safeNextPath(raw: unknown): string {
  if (typeof raw !== "string") return "/";
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.length > 256 ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    /[\r\n]/.test(trimmed)
  ) {
    return "/";
  }
  return trimmed;
}
