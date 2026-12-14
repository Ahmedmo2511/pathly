"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Download, Trash2, Upload } from "lucide-react";
import { ApiError, mutate } from "@/shared/mutate";
import { rememberLanguage } from "@/modules/identity/actions";
import { type Profile } from "@/modules/identity/session";
import { type Locale, words } from "@/shared/locale";

export function ProfileForm({
  profile,
  lang,
}: {
  profile: Profile;
  lang: Locale;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"saved" | "error" | null>(null);

  const [hasAvatar, setHasAvatar] = useState(profile.has_avatar);
  const [avatarBust, setAvatarBust] = useState(0);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarMsg, setAvatarMsg] = useState("");
  const [avatarErr, setAvatarErr] = useState("");

  const [exportBusy, setExportBusy] = useState(false);
  const [exportMsg, setExportMsg] = useState("");

  const [deletePhrase, setDeletePhrase] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteErr, setDeleteErr] = useState("");

  const t = (ar: string, en: string) => words(lang, ar, en);

  async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarBusy(true);
    setAvatarMsg("");
    setAvatarErr("");
    try {
      const form = new FormData();
      form.append("avatar", file);
      const res = await fetch("/api/v1/me/avatar", {
        method: "POST",
        body: form,
      });
      const json = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setAvatarErr(
          json?.error?.message ??
            t("تعذّر رفع الصورة.", "Could not upload avatar."),
        );
        return;
      }
      setHasAvatar(true);
      setAvatarBust((n) => n + 1);
      setAvatarMsg(
        t(
          "تم حفظ الصورة الشخصية وتجريد بيانات EXIF.",
          "Avatar updated (EXIF metadata stripped).",
        ),
      );
      router.refresh();
    } catch {
      setAvatarErr(t("تعذّر رفع الصورة.", "Could not upload avatar."));
    } finally {
      setAvatarBusy(false);
      e.target.value = "";
    }
  }

  async function handleRemoveAvatar() {
    setAvatarBusy(true);
    setAvatarMsg("");
    setAvatarErr("");
    try {
      await mutate("me/avatar", "DELETE", {});
      setHasAvatar(false);
      setAvatarMsg(t("تمت إزالة الصورة الشخصية.", "Avatar removed."));
      router.refresh();
    } catch {
      setAvatarErr(t("تعذّر إزالة الصورة.", "Could not remove avatar."));
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleExport() {
    setExportBusy(true);
    setExportMsg("");
    try {
      const res = await fetch("/api/v1/me/export", { cache: "no-store" });
      if (!res.ok) throw new Error("export failed");
      const json = (await res.json()) as { data: unknown };
      const blob = new Blob([JSON.stringify(json.data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `focuzzz-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setExportMsg(
        t("تم تنزيل نسخة بياناتك بنجاح.", "Personal data archive downloaded."),
      );
    } catch {
      setExportMsg(t("تعذّر تصدير البيانات.", "Could not export data."));
    } finally {
      setExportBusy(false);
    }
  }

  async function handleDeleteAccount(e: React.FormEvent) {
    e.preventDefault();
    if (deletePhrase.trim() !== "DELETE") {
      setDeleteErr(
        t("اكتب DELETE للتأكيد.", "Type DELETE to confirm account deletion."),
      );
      return;
    }
    setDeleteBusy(true);
    setDeleteErr("");
    try {
      await mutate("me/delete", "POST", { confirmPhrase: "DELETE" });
      router.push("/");
      router.refresh();
    } catch (err) {
      setDeleteErr(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("تعذّر حذف الحساب.", "Could not delete account."),
      );
      setDeleteBusy(false);
    }
  }

  return (
    <div className="settings-stack">
      <section className="panel settings">
        <h2>{t("الصورة الشخصية", "Profile photo")}</h2>
        <p className="personal-hint">
          {t(
            "JPEG أو PNG أو WebP فقط بحد أقصى 2 ميجابايت. تُحذف بيانات EXIF تلقائياً وتظهر فقط لك ولأعضاء غرفك ورفقائك.",
            "JPEG, PNG, or WebP up to 2 MB. EXIF metadata is stripped automatically and visibility is restricted to you, your rooms, and your buddies.",
          )}
        </p>
        <div className="avatar-upload-row">
          {hasAvatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className="avatar-img large"
              src={`/api/v1/avatars/${profile.id}?v=${avatarBust}`}
              alt={profile.display_name}
            />
          ) : (
            <span className="avatar large" aria-hidden="true">
              {Array.from(profile.display_name)[0]}
            </span>
          )}
          <div className="detail-actions">
            <label className="secondary upload-label">
              <Upload size={15} />
              <span>{t("رفع صورة", "Upload photo")}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={avatarBusy}
                onChange={(e) => void handleAvatarUpload(e)}
                hidden
              />
            </label>
            {hasAvatar && (
              <button
                type="button"
                className="quiet"
                disabled={avatarBusy}
                onClick={() => void handleRemoveAvatar()}
              >
                <Trash2 size={15} />
                {t("إزالة", "Remove")}
              </button>
            )}
          </div>
        </div>
        {avatarMsg && <p role="status">{avatarMsg}</p>}
        {avatarErr && <p role="alert">{avatarErr}</p>}
      </section>

      <form
        className="panel fields settings"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setStatus(null);
          const form = new FormData(e.currentTarget),
            choice = form.get("locale") as Locale;
          try {
            await mutate("me", "PATCH", Object.fromEntries(form));
            await rememberLanguage(choice);
            setStatus("saved");
            router.refresh();
          } catch {
            setStatus("error");
          } finally {
            setBusy(false);
          }
        }}
      >
        <h2>{t("معلومات الحساب", "Account details")}</h2>
        <label>
          {t("اسم العرض", "Display name")}
          <input
            name="display_name"
            required
            maxLength={80}
            defaultValue={profile.display_name}
          />
        </label>
        <label>
          {t("نبذة مختصرة (اختياري)", "Short bio (optional)")}
          <textarea
            name="bio"
            rows={2}
            maxLength={240}
            defaultValue={profile.bio}
          />
        </label>
        <label>
          {t("المنطقة الزمنية", "Time zone")}
          <input
            name="timezone"
            required
            dir="ltr"
            list="zones"
            defaultValue={profile.timezone}
          />
          <datalist id="zones">
            {[
              ...new Set([
                "UTC",
                profile.timezone,
                ...Intl.supportedValuesOf("timeZone"),
              ]),
            ].map((z) => (
              <option key={z} value={z} />
            ))}
          </datalist>
        </label>
        <label>
          {t("اللغة", "Language")}
          <select name="locale" defaultValue={profile.locale}>
            <option value="en">English</option>
            <option value="ar">العربية</option>
          </select>
        </label>
        <button className="primary" disabled={busy}>
          {t("حفظ التغييرات", "Save changes")}
        </button>
        {status && (
          <p role="status">
            {status === "saved"
              ? t("تم حفظ التغييرات.", "Changes saved.")
              : t(
                  "تعذّر الحفظ. تحقّق من المنطقة الزمنية.",
                  "Could not save. Check your time zone.",
                )}
          </p>
        )}
      </form>

      <section className="panel settings">
        <h2>{t("تصدير بياناتي", "Export my data")}</h2>
        <p className="personal-hint">
          {t(
            "احصل على نسخة JSON من ملفك الشخصي ومهامك وملاحظاتك وسجل التركيز وتقدّم المهارات.",
            "Download a JSON archive of your profile, tasks, notes, focus ledger, and skill progress.",
          )}
        </p>
        <button
          type="button"
          className="secondary"
          disabled={exportBusy}
          onClick={() => void handleExport()}
        >
          <Download size={16} />
          {t("تنزيل بياناتي (JSON)", "Download data export (JSON)")}
        </button>
        {exportMsg && <p role="status">{exportMsg}</p>}
      </section>

      <form
        className="panel settings danger-panel studio-fields"
        onSubmit={(e) => void handleDeleteAccount(e)}
      >
        <h2>{t("حذف الحساب ومسح البيانات", "Delete account & erase data")}</h2>
        <p className="personal-hint">
          {t(
            "سيتم مسح مهامك وملاحظاتك وخرائطك الخاصة وصورتك وسجل تركيزك، مع إخفاء هويتك في النتائج الأسبوعية المؤرشفة. إذا كنت مالكاً لغرفة بها أعضاء آخرون، انقل الملكية أو أرشف الغرفة أولاً.",
            "Permanently removes your tasks, notes, private roadmaps, avatar, and focus history, and anonymizes historical room snapshots. If you own a room with other active members, transfer ownership or archive it first.",
          )}
        </p>
        <label>
          <span>{t("اكتب DELETE للتأكيد", "Type DELETE to confirm")}</span>
          <input
            dir="ltr"
            value={deletePhrase}
            onChange={(e) => setDeletePhrase(e.target.value)}
            placeholder="DELETE"
            required
          />
        </label>
        <button
          type="submit"
          className="secondary"
          disabled={deleteBusy || deletePhrase !== "DELETE"}
        >
          <Trash2 size={15} />
          {t("حذف حسابي نهائياً", "Permanently delete my account")}
        </button>
        {deleteErr && <p role="alert">{deleteErr}</p>}
      </form>
    </div>
  );
}
