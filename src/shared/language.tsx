import { Languages } from "lucide-react";
import { rememberLanguage } from "@/modules/identity/actions";
import type { Locale } from "./locale";
export function Language({ lang }: { lang: Locale }) {
  const next = lang === "ar" ? "en" : "ar";
  return (
    <form action={rememberLanguage.bind(null, next)}>
      <button className="quiet language" lang={next}>
        <Languages size={17} />
        {next === "en" ? "English" : "العربية"}
      </button>
    </form>
  );
}
