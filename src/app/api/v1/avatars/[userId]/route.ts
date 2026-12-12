import { NextResponse } from "next/server";
import { identity } from "@/modules/identity/session";
import { uuid } from "@/shared/api";

export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/v1/avatars/[userId]">,
) {
  const session = await identity();
  if (!session) {
    return NextResponse.json(
      { error: { code: "unauthenticated", message: "Sign in required." } },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const { userId } = await ctx.params;
  if (!uuid(userId)) {
    return NextResponse.json(
      { error: { code: "not_found", message: "Avatar unavailable." } },
      { status: 404, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const { data, error } = await session.db.rpc("get_visible_avatar", {
    p_user: userId,
  });
  if (error || !data || typeof data !== "object") {
    return NextResponse.json(
      { error: { code: "not_found", message: "Avatar unavailable." } },
      { status: 404, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const payload = data as { mimeType: string; dataBase64: string };
  const bytes = Buffer.from(payload.dataBase64, "base64");

  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": payload.mimeType,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
