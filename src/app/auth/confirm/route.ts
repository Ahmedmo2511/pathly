import { client } from "@/infrastructure/supabase/server";
export async function GET(request: Request) {
  const url = new URL(request.url);
  const token_hash = url.searchParams.get("token_hash");
  if (token_hash && url.searchParams.get("type") === "email") {
    const db = await client();
    const { error } = await db.auth.verifyOtp({ token_hash, type: "email" });
    if (!error) return new Response(null, { status: 303, headers: { Location: "/" } });
  }
  return new Response(null, { status: 303, headers: { Location: "/sign-in?confirmation=expired" } });
}
