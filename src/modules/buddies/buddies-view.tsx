"use client";

import { useState } from "react";
import {
  Ban,
  Check,
  Copy,
  KeyRound,
  Lock,
  Scale,
  ShieldCheck,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";
import { ApiError, mutate } from "@/shared/mutate";
import { type Locale, words } from "@/shared/locale";
import { formatFocusMinutes } from "@/modules/rooms/rules";
import type { BuddiesState, BuddyComparison, BuddyItem } from "./server";

export function BuddiesView({
  initial,
  initialInviteToken = "",
  lang,
}: {
  initial: BuddiesState;
  initialInviteToken?: string;
  lang: Locale;
}) {
  const t = (ar: string, en: string) => words(lang, ar, en);

  const [state, setState] = useState<BuddiesState>(initial);
  const [inviteInput, setInviteInput] = useState(initialInviteToken);
  const [freshToken, setFreshToken] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const [comparison, setComparison] = useState<BuddyComparison | null>(null);
  const [compareBusy, setCompareBusy] = useState(false);

  async function reloadState() {
    const res = await fetch("/api/v1/buddies", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { data: BuddiesState };
      setState(json.data);
    }
  }

  async function handleCreateInvite() {
    setBusy(true);
    setNotice("");
    setErrorMsg("");
    try {
      const created = (await mutate("buddies/invites", "POST", {
        ttlHours: 72,
      })) as { id: string; inviteToken: string };
      setFreshToken(created.inviteToken);
      setNotice(
        t(
          "تم إنشاء دعوة لمرة واحدة (صالحة 72 ساعة). انسخ الرابط وشاركه مع صديقك.",
          "Created a single-use invite link (valid 72h). Share it privately with your study buddy.",
        ),
      );
      await reloadState();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("تعذّر إنشاء الدعوة.", "Could not create invite."),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeInvite(inviteId: string) {
    setBusy(true);
    setNotice("");
    setErrorMsg("");
    try {
      await mutate(`buddies/invites/${inviteId}`, "DELETE", {});
      setFreshToken("");
      await reloadState();
      setNotice(t("تم إلغاء الدعوة.", "Invite revoked."));
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("تعذّر إلغاء الدعوة.", "Could not revoke invite."),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleAcceptInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteInput.trim()) return;
    setBusy(true);
    setNotice("");
    setErrorMsg("");
    try {
      const res = (await mutate("buddies/invites/accept", "POST", {
        token: inviteInput.trim(),
      })) as { buddyName: string };
      setInviteInput("");
      await reloadState();
      setNotice(
        t(
          `أصبحت الآن رفيق دراسة مع ${res.buddyName}. المشاركة مغلقة افتراضياً ويمكنك تفعيلها لكل رفيق.`,
          `Connected with ${res.buddyName}. Progress sharing starts OFF by default until you opt in.`,
        ),
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("رمز الدعوة غير صالح أو منتهي الصلاحية.", "Invite token is invalid, expired, or used."),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleSharing(
    buddy: BuddyItem,
    field: "skills" | "time",
  ) {
    setBusy(true);
    setNotice("");
    setErrorMsg("");
    try {
      await mutate(`buddies/${buddy.friendshipId}/sharing`, "PATCH", {
        shareSkills: field === "skills" ? !buddy.myShareSkills : buddy.myShareSkills,
        shareTime: field === "time" ? !buddy.myShareTime : buddy.myShareTime,
      });
      await reloadState();
      if (comparison && comparison.friendshipId === buddy.friendshipId) {
        await handleCompare(buddy.friendshipId);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("تعذّر تحديث خيارات المشاركة.", "Could not update sharing preferences."),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCompare(friendshipId: string) {
    setCompareBusy(true);
    setErrorMsg("");
    try {
      const res = await fetch(`/api/v1/buddies/${friendshipId}/compare`, {
        cache: "no-store",
      });
      if (!res.ok) {
        setComparison(null);
        setErrorMsg(
          t("تعذّر تحميل المقارنة.", "Could not load buddy comparison."),
        );
        return;
      }
      const json = (await res.json()) as { data: BuddyComparison };
      setComparison(json.data);
    } finally {
      setCompareBusy(false);
    }
  }

  async function handleRemoveOrBlock(targetUserId: string, block: boolean) {
    setBusy(true);
    setNotice("");
    setErrorMsg("");
    try {
      await mutate("buddies/blocks", "POST", { targetUserId, block });
      if (comparison && comparison.buddyId === targetUserId) {
        setComparison(null);
      }
      await reloadState();
      setNotice(
        block
          ? t("تمت الإزالة والحظر فوراً.", "Buddy removed and blocked immediately.")
          : t("تمت إزالة رفيق الدراسة.", "Study buddy removed."),
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("تعذّر تنفيذ الإجراء.", "Action failed."),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleUnblock(targetUserId: string) {
    setBusy(true);
    setNotice("");
    setErrorMsg("");
    try {
      await mutate("buddies/blocks", "DELETE", { targetUserId });
      await reloadState();
      setNotice(t("تم رفع الحظر.", "User unblocked."));
    } finally {
      setBusy(false);
    }
  }

  async function copyFreshLink() {
    if (!freshToken) return;
    const url = `${window.location.origin}/buddies?invite=${encodeURIComponent(freshToken)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      /* ignore */
    }
  }

  function stateLabel(st: "not_started" | "in_progress" | "completed" | null) {
    if (st === null) return t("مخفي", "Private");
    if (st === "completed") return t("مكتمل", "Completed");
    if (st === "in_progress") return t("قيد التعلّم", "In progress");
    return t("لم يبدأ", "Not started");
  }

  return (
    <div className="buddies-shell">
      <div className="eyeline">
        <ShieldCheck size={16} />
        {t("خصوصية أولاً · مشاركة اختيارية بالكامل", "Privacy-first · explicit opt-in sharing")}
      </div>
      <h1>{t("رفقاء الدراسة", "Study buddies")}</h1>
      <p className="intro">
        {t(
          "تواصل عبر دعوة خاصة لمرة واحدة بدون بحث عام عن الحسابات. تظل المهام والملاحظات والخرائط الخاصة مخفية دائماً.",
          "Connect via single-use invite tokens with no public profile search. Tasks, notes, and private custom roadmaps are never exposed.",
        )}
      </p>

      {notice && (
        <p className="panel notice-panel" role="status">
          {notice}
        </p>
      )}
      {errorMsg && (
        <p className="panel notice-panel" role="alert">
          {errorMsg}
        </p>
      )}

      <div className="rooms-top-grid">
        <section className="panel studio-fields">
          <h2>
            <KeyRound size={18} />
            {t("إنشاء دعوة خاصة", "Create a single-use invite")}
          </h2>
          <p className="personal-hint">
            {t(
              "تُحفظ الدعوات مشفّرة بـ SHA-256 وتُستخدم مرة واحدة فقط.",
              "Tokens are stored SHA-256 hashed and expire after one use or 72 hours.",
            )}
          </p>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void handleCreateInvite()}
          >
            <UserPlus size={16} />
            {t("توليد رابط دعوة", "Generate buddy invite")}
          </button>

          {freshToken && (
            <div className="invite-inline-box">
              <code className="invite-code" dir="ltr">
                {freshToken}
              </code>
              <button
                type="button"
                className="secondary"
                onClick={() => void copyFreshLink()}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied
                  ? t("تم النسخ", "Copied link")
                  : t("نسخ الرابط", "Copy invite link")}
              </button>
            </div>
          )}

          {state.activeInvites.length > 0 && (
            <div className="active-invites-list">
              <h3>
                {t("دعوات نشطة", "Active unused invites")} ({state.activeInvites.length})
              </h3>
              {state.activeInvites.map((inv) => (
                <div key={inv.id} className="banned-row">
                  <span className="personal-hint" dir="ltr">
                    {t("تنتهي في ", "Expires ")}
                    {new Date(inv.expiresAt).toLocaleString(lang)}
                  </span>
                  <button
                    type="button"
                    className="quiet"
                    disabled={busy}
                    onClick={() => void handleRevokeInvite(inv.id)}
                  >
                    {t("إلغاء", "Revoke")}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <form className="panel studio-fields" onSubmit={handleAcceptInvite}>
          <h2>
            <Users size={18} />
            {t("قبول دعوة رفيق", "Redeem a buddy invite")}
          </h2>
          <p className="personal-hint">
            {t(
              "الصق رمز الدعوة أو رابط `/buddies?invite=...` للاتصال.",
              "Paste the invite code or link shared by your friend.",
            )}
          </p>
          <label>
            <span>{t("رمز أو رابط الدعوة", "Invite link or token")}</span>
            <input
              dir="ltr"
              value={inviteInput}
              onChange={(e) => setInviteInput(e.target.value)}
              placeholder="https://.../buddies?invite=..."
              required
            />
          </label>
          <button type="submit" className="primary" disabled={busy}>
            <Check size={16} />
            {t("ربط كرفيق دراسة", "Connect as buddy")}
          </button>
        </form>
      </div>

      <section className="panel">
        <div className="panel-title">
          <h2>{t("رفقاء الدراسة الحاليون", "Your study buddies")}</h2>
          <span className="count">{state.buddies.length}</span>
        </div>

        {state.buddies.length === 0 ? (
          <p className="empty">
            {t(
              "لم تتصل برفيق دراسة بعد. أنشئ دعوة أو الصق دعوة من زميلك.",
              "No study buddies yet. Generate an invite link or redeem one above.",
            )}
          </p>
        ) : (
          <div className="buddies-list">
            {state.buddies.map((b) => (
              <article key={b.friendshipId} className="buddy-card">
                <div className="buddy-head">
                  <div>
                    <strong dir="auto">
                      <bdi>{b.buddyName}</bdi>
                    </strong>
                    <p className="personal-hint">
                      {b.buddyShareSkills || b.buddyShareTime
                        ? t(
                            `يشارك معك: ${[
                              b.buddyShareSkills ? "تقدم المهارات" : "",
                              b.buddyShareTime ? "الوقت الأسبوعي" : "",
                            ]
                              .filter(Boolean)
                              .join("، ")}`,
                            `Shares with you: ${[
                              b.buddyShareSkills ? "canonical skills" : "",
                              b.buddyShareTime ? "weekly study time" : "",
                            ]
                              .filter(Boolean)
                              .join(", ")}`,
                          )
                        : t(
                            "لم يفعّل المشاركة معك بعد.",
                            "Has not opted in to share progress yet.",
                          )}
                    </p>
                  </div>
                  <div className="detail-actions">
                    <button
                      type="button"
                      className="secondary"
                      disabled={compareBusy}
                      onClick={() => void handleCompare(b.friendshipId)}
                    >
                      <Scale size={15} />
                      {t("مقارنة التقدّم", "Compare progress")}
                    </button>
                    <button
                      type="button"
                      className="quiet"
                      disabled={busy}
                      onClick={() => void handleRemoveOrBlock(b.buddyId, false)}
                    >
                      <UserMinus size={15} />
                      {t("إزالة", "Remove")}
                    </button>
                    <button
                      type="button"
                      className="quiet"
                      disabled={busy}
                      onClick={() => void handleRemoveOrBlock(b.buddyId, true)}
                    >
                      <Ban size={15} />
                      {t("حظر", "Block")}
                    </button>
                  </div>
                </div>

                <div className="buddy-consent-row">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={b.myShareSkills}
                      disabled={busy}
                      onChange={() => void handleToggleSharing(b, "skills")}
                    />
                    <span>
                      {t(
                        "شارك تقدّمي في المهارات الرسمية",
                        "Share my official skill progress",
                      )}
                    </span>
                  </label>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={b.myShareTime}
                      disabled={busy}
                      onChange={() => void handleToggleSharing(b, "time")}
                    />
                    <span>
                      {t(
                        "شارك مجموع وقت تركيزي الأسبوعي",
                        "Share my weekly study total",
                      )}
                    </span>
                  </label>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {comparison && (
        <section className="panel compare-panel">
          <div className="panel-title">
            <h2>
              <Scale size={18} />
              {t("مقارنة مع ", "Comparison with ")}
              <bdi>{comparison.buddyName}</bdi>
            </h2>
            <span className="badge" dir="ltr">
              {lang === "ar" ? comparison.track.titleAr : comparison.track.titleEn} · v
              {comparison.track.version}
            </span>
          </div>
          <p className="personal-hint">
            {t(
              `الأسبوع يبدأ ${comparison.period.weekStart} (${comparison.period.timezone}). تُقارَن فقط مهارات المسار الرسمي المنشور.`,
              `Week starting ${comparison.period.weekStart} (${comparison.period.timezone}). Compares only official published track skills.`,
            )}
          </p>

          <div className="compare-metrics">
            <div className="compare-stat">
              <span>{t("مهاراتك المطلوبة المكتملة", "Your completed required skills")}</span>
              <strong dir="ltr">
                {comparison.summary.myCompletedRequired} /{" "}
                {comparison.summary.requiredSkills}
              </strong>
            </div>
            <div className="compare-stat">
              <span>
                {t("مهارات رفيقك المكتملة", `${comparison.buddyName}'s completed required`)}
              </span>
              {comparison.consent.buddyShareSkills &&
              comparison.summary.buddyCompletedRequired !== null ? (
                <strong dir="ltr">
                  {comparison.summary.buddyCompletedRequired} /{" "}
                  {comparison.summary.requiredSkills}
                </strong>
              ) : (
                <span className="badge">
                  <Lock size={13} /> {t("غير مشارك", "Private")}
                </span>
              )}
            </div>
            <div className="compare-stat">
              <span>{t("تركيزك هذا الأسبوع", "Your focus this week")}</span>
              <strong dir="ltr">
                {formatFocusMinutes(comparison.summary.myWeekSeconds, lang)}
              </strong>
            </div>
            <div className="compare-stat">
              <span>{t("تركيز رفيقك هذا الأسبوع", `${comparison.buddyName}'s focus`)}</span>
              {comparison.consent.buddyShareTime &&
              comparison.summary.buddyWeekSeconds !== null ? (
                <strong dir="ltr">
                  {formatFocusMinutes(comparison.summary.buddyWeekSeconds, lang)}
                </strong>
              ) : (
                <span className="badge">
                  <Lock size={13} /> {t("غير مشارك", "Private")}
                </span>
              )}
            </div>
          </div>

          <ul className="compare-skills-list">
            {comparison.skills.map((sk) => (
              <li key={sk.skillId} className="compare-skill-row">
                <span dir="auto">
                  {lang === "ar" ? sk.titleAr : sk.titleEn}
                  {!sk.required && (
                    <em className="personal-hint"> ({t("اختياري", "optional")})</em>
                  )}
                </span>
                <div className="compare-skill-states">
                  <span className={`badge state-${sk.myState}`}>
                    {t("أنت", "You")}: {stateLabel(sk.myState)}
                  </span>
                  <span className="badge">
                    <bdi>{comparison.buddyName}</bdi>: {stateLabel(sk.buddyState)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {state.blocked.length > 0 && (
        <section className="panel">
          <h2>{t("الحسابات المحظورة", "Blocked users")}</h2>
          {state.blocked.map((blk) => (
            <div key={blk.userId} className="banned-row">
              <span dir="auto">{blk.displayName}</span>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void handleUnblock(blk.userId)}
              >
                {t("رفع الحظر", "Unblock")}
              </button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
