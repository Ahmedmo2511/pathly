import { locale, workspace } from "@/modules/identity/session";
import { words } from "@/shared/locale";
import { ProfileForm } from "./profile-form";
export default async function Settings() {
  const { profile } = await workspace(),
    lang = await locale();
  return (
    <>
      <h1>{words(lang, "حسابي", "My profile")}</h1>
      <ProfileForm profile={profile} lang={lang} />
    </>
  );
}
