import Link from "next/link";
import { Brand } from "@/shared/brand";
import { locale } from "@/modules/identity/session";
import { words } from "@/shared/locale";
export default async function Missing() {
  const lang = await locale();
  return (
    <main className="splash">
      <Brand />
      <h1>404</h1>
      <p>
        {words(
          lang,
          "لم نتمكن من العثور على هذه الصفحة.",
          "We couldn’t find this page.",
        )}
      </p>
      <Link className="primary" href="/">
        {words(lang, "الرئيسية", "Back to home")}
      </Link>
    </main>
  );
}
