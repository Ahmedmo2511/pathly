import "server-only";
import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { config } from "@/infrastructure/supabase/config";
import { client } from "@/infrastructure/supabase/server";
import type { Database } from "@/infrastructure/supabase/database.types";
import { identity, type StaffRole } from "@/modules/identity/session";

type Session = NonNullable<Awaited<ReturnType<typeof identity>>>;
type StaffSession = Session & { roles: StaffRole[] };
type PublicContext = { db: SupabaseClient<Database>; user: User | null };

export class Failure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const invalid = () =>
  new Failure(422, "invalid_input", "Check the submitted values.");
export const uuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export const isoDate = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;

export async function body(request: Request): Promise<Record<string, unknown>> {
  let value;
  try {
    value = await request.json();
  } catch {
    throw new Failure(400, "invalid_json", "Expected a JSON object.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw invalid();
  return value;
}

function checkSameOrigin(request: Request) {
  if (request.method === "GET") return;
  const url = new URL(request.url);
  const origin =
    process.env.PATHLY_APP_ORIGIN ||
    url.protocol + "//" + (request.headers.get("host") || url.host);
  if (request.headers.get("origin") !== origin) {
    throw new Failure(403, "invalid_origin", "Same-origin request required.");
  }
}

function errorResponse(
  error: unknown,
  request: Request,
  requestId: string,
  headers: Record<string, string>,
) {
  let problem: Failure;
  if (error instanceof Failure) problem = error;
  else {
    const code =
      error && typeof error === "object" && "code" in error
        ? String(error.code)
        : "";
    const rawMsg =
      error && typeof error === "object" && "message" in error
        ? String(error.message)
        : "";
    if (code === "PT409")
      problem = new Failure(
        409,
        "conflict",
        rawMsg || "Refresh and try again.",
      );
    else if (code === "PT429")
      problem = new Failure(
        429,
        "rate_limited",
        rawMsg || "Too many requests. Please wait a moment.",
      );
    else if (code === "PT404" || code === "PGRST116")
      problem = new Failure(404, "not_found", "Record unavailable.");
    else if (code === "42501")
      problem = new Failure(403, "forbidden", "Access denied.");
    else if (code === "PT422")
      problem = new Failure(
        422,
        "validation_failed",
        rawMsg || "Release validation failed.",
      );
    else if (["22023", "23514", "23502"].includes(code)) problem = invalid();
    else {
      console.error("Pathly request failed", {
        requestId,
        method: request.method,
        code,
      });
      problem = new Failure(503, "unavailable", "Please try again shortly.");
    }
  }
  return NextResponse.json(
    { error: { code: problem.code, message: problem.message, requestId } },
    { status: problem.status, headers },
  );
}

export async function endpoint(
  request: Request,
  action: (s: Session) => Promise<unknown>,
  status = 200,
) {
  const requestId = crypto.randomUUID();
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Request-Id": requestId,
  };
  try {
    checkSameOrigin(request);
    const session = await identity();
    if (!session)
      throw new Failure(401, "unauthenticated", "Sign in to continue.");
    return NextResponse.json(
      { data: await action(session), meta: { requestId } },
      { status, headers },
    );
  } catch (error) {
    return errorResponse(error, request, requestId, headers);
  }
}

export async function staffEndpoint(
  request: Request,
  action: (s: StaffSession) => Promise<unknown>,
  options?: { adminOnly?: boolean; status?: number },
) {
  const requestId = crypto.randomUUID();
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Request-Id": requestId,
  };
  try {
    checkSameOrigin(request);
    const session = await identity();
    if (!session)
      throw new Failure(401, "unauthenticated", "Sign in to continue.");

    const { data, error } = await session.db
      .from("platform_roles")
      .select("role")
      .eq("user_id", session.user.id);
    if (error) throw error;

    const roles = (data ?? []).flatMap((r) =>
      r.role === "curator" || r.role === "admin" ? [r.role] : [],
    ) as StaffRole[];

    const allowed = options?.adminOnly
      ? roles.includes("admin")
      : roles.length > 0;
    if (!allowed) {
      throw new Failure(
        403,
        "forbidden",
        options?.adminOnly
          ? "Admin role required to publish."
          : "Editorial access required.",
      );
    }

    return NextResponse.json(
      { data: await action({ ...session, roles }), meta: { requestId } },
      { status: options?.status ?? 200, headers },
    );
  } catch (error) {
    return errorResponse(error, request, requestId, headers);
  }
}

export async function publicEndpoint(
  request: Request,
  action: (ctx: PublicContext) => Promise<unknown>,
) {
  const requestId = crypto.randomUUID();
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Request-Id": requestId,
  };
  try {
    const session = await identity();
    if (session) {
      return NextResponse.json(
        {
          data: await action({ db: session.db, user: session.user }),
          meta: { requestId },
        },
        { status: 200, headers },
      );
    }
    if (!config()) {
      throw new Failure(503, "unavailable", "Service configuration missing.");
    }
    const db = await client();
    return NextResponse.json(
      { data: await action({ db, user: null }), meta: { requestId } },
      { status: 200, headers },
    );
  } catch (error) {
    return errorResponse(error, request, requestId, headers);
  }
}
