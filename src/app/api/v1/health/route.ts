import { NextResponse } from "next/server";
import { config } from "@/infrastructure/supabase/config";
import { client } from "@/infrastructure/supabase/server";

export async function GET() {
  const configured = Boolean(config());
  let dbReachable = false;

  if (configured) {
    try {
      const db = await client();
      const { error } = await db.from("tracks").select("id").limit(1);
      dbReachable = !error;
    } catch {
      dbReachable = false;
    }
  }

  return NextResponse.json(
    {
      data: {
        status: configured && dbReachable ? "ok" : "degraded",
        configured,
        dbReachable,
        timestamp: new Date().toISOString(),
      },
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
