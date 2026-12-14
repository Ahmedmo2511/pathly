import { locale } from "@/modules/identity/session";
import { Brand } from "@/shared/brand";
import { Recovery } from "../sign-in/recovery";
export default async function Reset({
  searchParams,
}: PageProps<"/reset-password">) {
  const { code } = await searchParams;
  return (
    <main className="splash">
      <Brand />
      <Recovery
        lang={await locale()}
        code={typeof code === "string" ? code : ""}
      />
    </main>
  );
}
