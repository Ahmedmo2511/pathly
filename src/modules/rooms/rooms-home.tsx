"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, Copy, KeyRound, Lock, Plus, Users } from "lucide-react";
import { ApiError, mutate } from "@/shared/mutate";
import { type Locale, words } from "@/shared/locale";
import {
  extractInviteToken,
  formatInitials,
  ROOM_ACCENTS,
  type RoomAccent,
} from "./rules";
import type { InvitePreview, RoomCard } from "./server";

export function RoomsHome({
  authenticated,
  initialRooms,
  initialInvite,
  initialPreview = null,
  initialJoinErr = "",
  defaultTimezone,
  lang,
}: {
  authenticated: boolean;
  initialRooms: RoomCard[];
  initialInvite?: string;
  initialPreview?: InvitePreview | null;
  initialJoinErr?: string;
  defaultTimezone: string;
  lang: Locale;
}) {
  const router = useRouter();
  const t = (ar: string, en: string) => words(lang, ar, en);

  const [search, find] = useState("");
  const [onlyActive, filterActive] = useState(false);
  const [rooms, setRooms] = useState<RoomCard[]>(initialRooms);
  const [panel, setPanel] = useState<"none" | "create" | "join">(
    initialInvite ? "join" : "none",
  );

  // Create room state
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [rulesText, setRulesText] = useState("");
  const [timezone, setTimezone] = useState(defaultTimezone || "UTC");
  const [accentColor, setAccentColor] = useState<RoomAccent>("forest");
  const [createBusy, setCreateBusy] = useState(false);
  const [createErr, setCreateErr] = useState("");
  const [createdInfo, setCreatedInfo] = useState<{
    roomId: string;
    name: string;
    inviteToken: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<"link" | "code" | null>(null);

  // Join room state
  const [inviteInput, setInviteInput] = useState(initialInvite ?? "");
  const [preview, setPreview] = useState<InvitePreview | null>(initialPreview);
  const [acceptedRules, setAcceptedRules] = useState(false);
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinErr, setJoinErr] = useState(initialJoinErr);

  async function runPreview(rawValue: string) {
    const token = extractInviteToken(rawValue);
    if (!token) {
      setJoinErr(
        t(
          "أدخل رابط دعوة أو رمز دعوة صحيحاً.",
          "Enter a valid room invite link or code.",
        ),
      );
      return;
    }
    setJoinBusy(true);
    setJoinErr("");
    setAcceptedRules(false);
    try {
      const data = (await mutate("rooms/invites/preview", "POST", {
        invite: rawValue,
      })) as InvitePreview;
      setPreview(data);
    } catch (err) {
      setPreview(null);
      setJoinErr(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("الدعوة غير صالحة أو أُلغيت.", "Invite not found or revoked."),
      );
    } finally {
      setJoinBusy(false);
    }
  }

  if (!authenticated) {
    return (
      <section className="panel rooms-guest">
        <div className="eyeline">
          <Lock size={16} />
          {t("غرف دراسة خاصة", "Private study rooms")}
        </div>
        <h1>
          {t("ادرس مع أصدقائك في غرف خاصة", "Study together in private rooms")}
        </h1>
        <p className="intro">
          {t(
            "غرف الدراسة متاحة بدعوة فقط للمتعلّمين المسجّلين (حتى 50 عضواً). يمكنك متابعة استكشاف المسارات واستخدام المؤقّت المحلي كزائر في أي وقت.",
            "Study rooms are invite-only spaces (up to 50 members) for signed-in learners. Guest roadmap browsing and the local Pomodoro timer stay available without an account.",
          )}
        </p>
        <div className="detail-actions">
          <Link className="primary" href="/sign-in">
            {t("تسجيل الدخول", "Sign in")}
          </Link>
          <Link className="secondary" href="/sign-in?mode=signup">
            {t("إنشاء حساب", "Create account")}
          </Link>
          <Link className="quiet" href="/roadmap">
            {t("استكشف المسارات", "Explore roadmaps")}
          </Link>
        </div>
      </section>
    );
  }

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    if (createBusy) return;
    setCreateBusy(true);
    setCreateErr("");
    try {
      const created = (await mutate("rooms", "POST", {
        name: name.trim(),
        description: description.trim(),
        rulesText: rulesText.trim(),
        timezone: timezone.trim() || "UTC",
        accentColor,
      })) as {
        roomId: string;
        room: { name: string; accent_color: RoomAccent; capacity: number };
        inviteToken: string;
      };

      try {
        window.sessionStorage.setItem(
          `pathly-room-invite-${created.roomId}`,
          created.inviteToken,
        );
      } catch {
        /* ignore sessionStorage availability issues */
      }

      setCreatedInfo({
        roomId: created.roomId,
        name: created.room.name,
        inviteToken: created.inviteToken,
      });

      const refreshed = await fetch("/api/v1/rooms", { cache: "no-store" });
      if (refreshed.ok) {
        const json = (await refreshed.json()) as { data: RoomCard[] };
        setRooms(json.data);
      }

      setName("");
      setDescription("");
      setRulesText("");
      setPanel("none");
      router.refresh();
    } catch (err) {
      setCreateErr(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("تعذّر إنشاء الغرفة. راجع البيانات.", "Could not create room."),
      );
    } finally {
      setCreateBusy(false);
    }
  }

  async function handleJoinRoom(e: React.FormEvent) {
    e.preventDefault();
    if (!preview || joinBusy) return;
    if (preview.rulesText && !acceptedRules) {
      setJoinErr(
        t(
          "يُرجى تأكيد الموافقة على قواعد الغرفة للمتابعة.",
          "Please accept the room rules before joining.",
        ),
      );
      return;
    }
    setJoinBusy(true);
    setJoinErr("");
    try {
      const res = (await mutate("rooms/invites/join", "POST", {
        invite: inviteInput,
        acceptedRulesVersion: preview.rulesVersion,
      })) as { roomId: string };
      router.push(`/rooms/${res.roomId}`);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setJoinErr(
          err.serverMessage ||
            t(
              "تحدّثت القواعد أو امتلأت الغرفة.",
              "Room state changed; review updated details.",
            ),
        );
        await runPreview(inviteInput);
      } else {
        setJoinErr(
          err instanceof ApiError && err.serverMessage
            ? err.serverMessage
            : t("تعذّر الانضمام إلى الغرفة.", "Could not join room."),
        );
      }
    } finally {
      setJoinBusy(false);
    }
  }

  async function copyCreatedInvite(mode: "link" | "code") {
    if (!createdInfo) return;
    const text =
      mode === "link"
        ? `${window.location.origin}/rooms?invite=${encodeURIComponent(createdInfo.inviteToken)}`
        : createdInfo.inviteToken;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(mode);
      window.setTimeout(() => setCopiedKey(null), 2500);
    } catch {
      /* clipboard may be blocked in some browsers */
    }
  }

  return (
    <div className="rooms-shell">
      <div className="roadmap-title-row">
        <div>
          <div className="eyeline">
            <Users size={16} />
            {t("مساحات دراسة بدعوة خاصة", "Invite-only study groups")}
          </div>
          <h1>{t("غرف الدراسة", "Study rooms")}</h1>
          <p className="intro">
            {t(
              "ادرس في جلسات تركيز مشتركة مع مجموعتك وتابع حالة التركيز والمحادثة الخاصة بالغرفة.",
              "Join peers for synchronized focus sessions, clear presence status, and persistent room chat.",
            )}
          </p>
        </div>

        <div className="roadmap-fork-actions">
          <button
            type="button"
            className="primary"
            onClick={() => {
              setPanel((cur) => (cur === "create" ? "none" : "create"));
              setCreateErr("");
            }}
          >
            <Plus size={16} />
            {t("إنشاء غرفة", "Create room")}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setPanel((cur) => (cur === "join" ? "none" : "join"));
              setJoinErr("");
            }}
          >
            <KeyRound size={16} />
            {t("الانضمام بدعوة", "Join with invite")}
          </button>
        </div>
      </div>

      {createdInfo && (
        <section className="panel room-invite-banner" role="status">
          <div>
            <h2>
              {t("تم إنشاء الغرفة:", "Room created:")}{" "}
              <span dir="auto">{createdInfo.name}</span>
            </h2>
            <p className="personal-hint">
              {t(
                "انسخ رابط الدعوة أو الرمز وشاركه مع أعضاء مجموعتك.",
                "Share this private invite link or code with people you want to invite.",
              )}
            </p>
            <code
              className="invite-code"
              dir="ltr"
              data-testid="created-invite-code"
            >
              {createdInfo.inviteToken}
            </code>
          </div>
          <div className="detail-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => void copyCreatedInvite("link")}
            >
              {copiedKey === "link" ? <Check size={15} /> : <Copy size={15} />}
              {copiedKey === "link"
                ? t("تم النسخ", "Copied link")
                : t("نسخ رابط الدعوة", "Copy invite link")}
            </button>
            <Link className="primary" href={`/rooms/${createdInfo.roomId}`}>
              {t("افتح الغرفة", "Open room")}
            </Link>
          </div>
        </section>
      )}

      {panel === "create" && (
        <form className="panel room-form-panel" onSubmit={handleCreateRoom}>
          <h2>{t("إنشاء غرفة دراسة جديدة", "Create a private study room")}</h2>
          <div className="studio-fields">
            <label>
              <span>{t("اسم الغرفة", "Room name")}</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={80}
                placeholder={t("مثال: نادي SQL الدراسي", "e.g. SQL Study Club")}
              />
            </label>
            <label>
              <span>
                {t("وصف قصير (اختياري)", "Short description (optional)")}
              </span>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={400}
                placeholder={t(
                  "مراجعة يومية لتمارين SQL وبناء خط البيانات",
                  "Daily SQL practice and orders pipeline sprints",
                )}
              />
            </label>
            <label>
              <span>
                {t("قواعد الغرفة (اختياري)", "Room rules (optional)")}
              </span>
              <textarea
                rows={3}
                value={rulesText}
                onChange={(e) => setRulesText(e.target.value)}
                maxLength={1200}
                placeholder={t(
                  "مثال: نحافظ على الهدوء أثناء الجلسات ونشارك التقدّم باحترام.",
                  "e.g. Keep chat constructive and stay focused during 25-minute blocks.",
                )}
              />
            </label>
            <div className="personal-inline-grid">
              <label>
                <span>{t("اللون المميّز", "Accent identity")}</span>
                <select
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value as RoomAccent)}
                >
                  {ROOM_ACCENTS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t("المنطقة الزمنية", "Room timezone (IANA)")}</span>
                <input
                  dir="ltr"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  required
                />
              </label>
            </div>
          </div>
          {createErr && <p role="alert">{createErr}</p>}
          <div className="detail-actions">
            <button type="submit" className="primary" disabled={createBusy}>
              {t("إنشاء الغرفة", "Create room")}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setPanel("none")}
            >
              {t("إلغاء", "Cancel")}
            </button>
          </div>
        </form>
      )}

      {panel === "join" && (
        <section className="panel room-form-panel">
          <h2>{t("الانضمام عبر دعوة", "Join a room with an invite")}</h2>
          <form
            className="studio-fields"
            onSubmit={(e) => {
              e.preventDefault();
              void runPreview(inviteInput);
            }}
          >
            <label>
              <span>{t("رابط الدعوة أو الرمز", "Invite link or code")}</span>
              <input
                dir="ltr"
                value={inviteInput}
                onChange={(e) => setInviteInput(e.target.value)}
                required
                placeholder="https://.../rooms?invite=... or invite code"
              />
            </label>
            <div className="detail-actions">
              <button type="submit" className="secondary" disabled={joinBusy}>
                {t("معاينة الدعوة", "Preview invite")}
              </button>
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  setPanel("none");
                  setPreview(null);
                  setJoinErr("");
                }}
              >
                {t("إغلاق", "Close")}
              </button>
            </div>
          </form>

          {joinErr && <p role="alert">{joinErr}</p>}

          {preview && (
            <form className="invite-preview-box" onSubmit={handleJoinRoom}>
              <div className="invite-preview-head">
                <span className={`room-monogram accent-${preview.accentColor}`}>
                  {formatInitials(preview.name)}
                </span>
                <div>
                  <h3 dir="auto">{preview.name}</h3>
                  <p className="personal-hint">
                    {preview.activeMemberCount} / {preview.capacity}{" "}
                    {t("عضو", "members")} · {t("نسخة القواعد", "Rules version")}{" "}
                    v{preview.rulesVersion}
                  </p>
                </div>
              </div>
              {preview.description && <p dir="auto">{preview.description}</p>}
              <div className="rules-box">
                <strong>{t("قواعد الغرفة", "Room rules")}</strong>
                <p dir="auto">
                  {preview.rulesText ||
                    t(
                      "لا توجد قواعد إضافية محددة.",
                      "No custom rules specified.",
                    )}
                </p>
              </div>
              {preview.rulesText && (
                <label className="studio-checkbox">
                  <input
                    type="checkbox"
                    checked={acceptedRules}
                    onChange={(e) => setAcceptedRules(e.target.checked)}
                  />
                  <span>
                    {t(
                      "قرأت قواعد الغرفة وأوافق عليها",
                      "I have reviewed and accept the room rules",
                    )}
                  </span>
                </label>
              )}
              <button type="submit" className="primary" disabled={joinBusy}>
                {preview.alreadyMember
                  ? t("افتح الغرفة", "Open room")
                  : t("انضمام إلى الغرفة", "Join room")}
              </button>
            </form>
          )}
        </section>
      )}

      <section className="rooms-list-section">
        <div className="panel-title">
          <h2>{t("غرفي", "My rooms")}</h2>
          <span className="count">{rooms.length}</span>
        </div>

        {rooms.length === 0 ? (
          <div className="panel empty-card">
            <p>
              {t(
                "لست عضواً في أي غرفة دراسة بعد. أنشئ غرفة جديدة لدعوة زملائك أو انضم برمز دعوة.",
                "You are not in any study rooms yet. Create a room for your study group or join one using an invite.",
              )}
            </p>
            <div className="detail-actions">
              <button
                type="button"
                className="primary"
                onClick={() => setPanel("create")}
              >
                <Plus size={16} />
                {t("إنشاء غرفة", "Create room")}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => setPanel("join")}
              >
                <KeyRound size={16} />
                {t("الانضمام بدعوة", "Join with invite")}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="planner-tools">
              <input
                className="field"
                type="search"
                value={search}
                aria-label={t("بحث في الغرف", "Search rooms")}
                placeholder={t(
                  "ابحث باسم الغرفة أو الوصف",
                  "Search by room name or description",
                )}
                onChange={(e) => find(e.target.value)}
              />
              <button
                className={onlyActive ? "primary" : "secondary"}
                aria-pressed={onlyActive}
                onClick={() => filterActive(!onlyActive)}
              >
                {t("نشطة الآن", "Focusing now")}
              </button>
            </div>
            <div className="rooms-grid">
              {rooms
                .filter(
                  (r) =>
                    (!onlyActive || r.studyingCount > 0) &&
                    (r.name + " " + r.description)
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                )
                .map((room) => (
                  <article
                    key={room.id}
                    className={`panel room-card accent-${room.accentColor}`}
                  >
                    <div className="room-art" aria-hidden="true" />
                    <div className="room-card-head">
                      <span
                        className={`room-monogram accent-${room.accentColor}`}
                      >
                        {formatInitials(room.name)}
                      </span>
                      <div className="room-card-meta">
                        <h3 dir="auto">{room.name}</h3>
                        <span className="badge">
                          <Lock size={12} />
                          {room.myRole}
                        </span>
                      </div>
                    </div>

                    {room.description && (
                      <p className="room-card-desc" dir="auto">
                        {room.description}
                      </p>
                    )}

                    <div className="room-card-stats">
                      <span>
                        {room.memberCount} / {room.capacity}{" "}
                        {t("أعضاء", "members")}
                      </span>
                      <span className="studying-pill">
                        {room.studyingCount} {t("يدرسون الآن", "studying")}
                      </span>
                    </div>

                    <div className="room-card-footer">
                      <div className="room-avatar-stack">
                        {room.memberPreviews.map((m) => (
                          <span
                            key={m.userId}
                            className="room-mini-avatar"
                            title={m.displayName}
                          >
                            {formatInitials(m.displayName)}
                          </span>
                        ))}
                      </div>
                      <Link className="primary" href={`/rooms/${room.id}`}>
                        {t("دخول الغرفة", "Open room")}
                      </Link>
                    </div>
                  </article>
                ))}
              <p className="empty no-matches">
                {t("لا توجد غرف مطابقة.", "No rooms match these filters.")}
              </p>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
