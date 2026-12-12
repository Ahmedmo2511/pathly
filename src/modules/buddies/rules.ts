/**
 * Extracts a single-use buddy invite token from either a pasted raw token
 * or a `/buddies?invite=...` URL.
 */
export function extractBuddyInviteToken(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (trimmed.includes("://") || trimmed.startsWith("/")) {
    try {
      const url = new URL(trimmed, "http://127.0.0.1");
      const token = url.searchParams.get("invite")?.trim() ?? "";
      return token && /^[A-Za-z0-9_-]{16,128}$/.test(token) ? token : null;
    } catch {
      return null;
    }
  }

  return /^[A-Za-z0-9_-]{16,128}$/.test(trimmed) ? trimmed : null;
}
