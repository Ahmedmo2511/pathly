import Link from "next/link";
import { loadFocusStats } from "@/modules/focus/stats";
import { dayInZone } from "@/modules/planner/plan";
import { duration } from "@/modules/analytics/duration";
import { locale, workspace } from "@/modules/identity/session";
import { words } from "@/shared/locale";
import { ProfileForm } from "./profile-form";
export default async function Settings() {
  const { profile, db, user } = await workspace(),
    lang = await locale();
  const stats = await loadFocusStats(
    db,
    dayInZone(profile.timezone),
    profile.id,
  );
  const t = (ar: string, en: string) => words(lang, ar, en);
  return (
    <>
      <h1>{words(lang, "حسابي", "My profile")}</h1>
      <section className="panel profile-summary">
        <h2>
          <bdi>{profile.display_name}</bdi>
        </h2>
        {profile.bio && <p dir="auto">{profile.bio}</p>}
        <small>
          {t("عضو منذ", "Joined")}{" "}
          {new Intl.DateTimeFormat(lang, {
            month: "long",
            year: "numeric",
          }).format(new Date(user.created_at))}
        </small>
        <div className="detail-actions">
          <Link href="/analytics" className="secondary">
            {duration(
              stats.week.reduce((sum, x) => sum + x.focus_seconds, 0),
              lang,
            )}{" "}
            · {t("آخر ٧ أيام", "Last 7 days")}
          </Link>
          <Link href="/achievements" className="secondary">
            {stats.streak} · {t("أيام متتالية", "Day streak")}
          </Link>
        </div>
      </section>
      <ProfileForm profile={profile} lang={lang} />
    </>
  );
}
