"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  Archive,
  ArrowLeft,
  Award,
  Check,
  Copy,
  EyeOff,
  Flag,
  KeyRound,
  Lock,
  LogOut,
  MessageSquare,
  Pause,
  Play,
  RefreshCw,
  ScrollText,
  Send,
  Settings,
  Shield,
  Square,
  Timer,
  Trash2,
  Trophy,
  Users,
  VolumeX,
} from "lucide-react";
import { useFocus, type FocusPreset } from "@/modules/focus/focus-provider";
import {
  elapsedSeconds,
  formatClock,
  PRESETS,
  remainingSeconds,
} from "@/modules/focus/rules";
import { ApiError, mutate } from "@/shared/mutate";
import { type Locale, words } from "@/shared/locale";
import {
  formatFocusMinutes,
  formatInitials,
  ROOM_ACCENTS,
  ROOM_POLL_MS,
  type RoomAccent,
} from "./rules";
import type {
  RoomLeaderboard,
  RoomMessage,
  RoomReportItem,
  RoomSnapshot,
  WeeklyResult,
} from "./server";

export function RoomView({
  tasks,
  initialSnapshot,
  initialLeaderboard = null,
  initialResults = [],
  currentUserId,
  lang,
}: {
  tasks: { id: string; title: string }[];
  initialSnapshot: RoomSnapshot;
  initialLeaderboard?: RoomLeaderboard | null;
  initialResults?: WeeklyResult[];
  currentUserId: string;
  lang: Locale;
}) {
  const router = useRouter();
  const t = (ar: string, en: string) => words(lang, ar, en);

  const {
    session,
    guestTimer,
    receivedAtMs,
    preset,
    setPreset,
    busy: focusBusy,
    start,
    act,
    syncActive,
  } = useFocus();

  const [taskId, selectTask] = useState("");
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(
    initialSnapshot,
  );
  const [messages, setMessages] = useState<RoomMessage[]>(
    initialSnapshot.messages,
  );
  const [hasOlder, setHasOlder] = useState(initialSnapshot.hasOlderMessages);
  const [accessLost, setAccessLost] = useState(false);
  const [connState, setConnState] = useState<"live" | "reconnecting">("live");
  const [mobileTab, setMobileTab] = useState<"members" | "chat" | "standings">(
    "members",
  );
  const [showRules, setShowRules] = useState(false);
  const [showManage, setShowManage] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [boardTab, setBoardTab] = useState<"day" | "week" | "hof">("day");
  const [leaderboard, setLeaderboard] = useState<RoomLeaderboard | null>(
    initialLeaderboard,
  );
  const [weeklyResults, setWeeklyResults] =
    useState<WeeklyResult[]>(initialResults);
  const [boardBusy, setBoardBusy] = useState(false);
  const [rulesAcceptBusy, setRulesAcceptBusy] = useState(false);
  const [prefBusy, setPrefBusy] = useState(false);
  const [reports, setReports] = useState<RoomReportItem[]>([]);
  const [reportTargetMsg, setReportTargetMsg] = useState<RoomMessage | null>(
    null,
  );
  const [reportReason, setReportReason] = useState("");
  const [reportBusy, setReportBusy] = useState(false);

  // Stored locally in this browser tab only after room creation or rotate
  const [localInviteToken, setLocalInviteToken] = useState<string>(() => {
    try {
      return (
        window.sessionStorage.getItem(
          `pathly-room-invite-${initialSnapshot.room.id}`,
        ) ?? ""
      );
    } catch {
      return "";
    }
  });
  const [copiedInvite, setCopiedInvite] = useState(false);

  // Settings form state
  const [editName, setEditName] = useState(initialSnapshot.room.name);
  const [editDesc, setEditDesc] = useState(initialSnapshot.room.description);
  const [editRules, setEditRules] = useState(initialSnapshot.room.rulesText);
  const [editAccent, setEditAccent] = useState<RoomAccent>(
    initialSnapshot.room.accentColor,
  );
  const [editLeaderboardEnabled, setEditLeaderboardEnabled] = useState<boolean>(
    initialSnapshot.room.leaderboardEnabled ?? true,
  );
  const [manageBusy, setManageBusy] = useState(false);
  const [manageMsg, setManageMsg] = useState("");
  const [manageErr, setManageErr] = useState("");

  // Chat state
  const [draftMsg, setDraftMsg] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [chatErr, setChatErr] = useState("");
  const [olderBusy, setOlderBusy] = useState(false);
  const [focusNote, setFocusNote] = useState("");

  const roomId = initialSnapshot.room.id;

  const mergeMessages = useCallback(
    (incoming: RoomMessage[], mode: "tail" | "older") => {
      setMessages((prev) => {
        const byId = new Map<string, RoomMessage>();
        const ordered =
          mode === "older" ? [...incoming, ...prev] : [...prev, ...incoming];
        for (const msg of ordered) byId.set(msg.id, msg);
        return Array.from(byId.values()).sort((a, b) =>
          a.createdAt === b.createdAt
            ? a.id.localeCompare(b.id)
            : a.createdAt.localeCompare(b.createdAt),
        );
      });
    },
    [],
  );

  const fetchSnapshot = useCallback(async () => {
    if (accessLost) return;
    try {
      const response = await fetch(`/api/v1/rooms/${roomId}`, {
        cache: "no-store",
      });
      if (response.status === 404 || response.status === 403) {
        setAccessLost(true);
        setSnapshot(null);
        setMessages([]);
        await syncActive();
        return;
      }
      if (!response.ok) {
        setConnState("reconnecting");
        return;
      }
      const json = (await response.json()) as { data: RoomSnapshot };
      setSnapshot(json.data);
      mergeMessages(json.data.messages, "tail");
      setHasOlder((prev) => prev || json.data.hasOlderMessages);
      setConnState("live");
    } catch {
      setConnState("reconnecting");
    }
  }, [accessLost, mergeMessages, roomId, syncActive]);

  const fetchBoard = useCallback(
    async (tab: "day" | "week" | "hof") => {
      if (accessLost) return;
      setBoardBusy(true);
      try {
        if (tab === "hof") {
          const res = await fetch(`/api/v1/rooms/${roomId}/results`, {
            cache: "no-store",
          });
          if (res.ok) {
            const json = (await res.json()) as { data: WeeklyResult[] };
            setWeeklyResults(json.data ?? []);
          }
        } else {
          const res = await fetch(
            `/api/v1/rooms/${roomId}/leaderboard?period=${tab}`,
            { cache: "no-store" },
          );
          if (res.ok) {
            const json = (await res.json()) as { data: RoomLeaderboard };
            setLeaderboard(json.data);
          }
        }
      } finally {
        setBoardBusy(false);
      }
    },
    [accessLost, roomId],
  );

  useEffect(() => {
    if (accessLost) return;
    const poll = () => {
      if (document.visibilityState === "visible") {
        void fetchSnapshot();
      }
    };
    const interval = window.setInterval(poll, ROOM_POLL_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void fetchSnapshot();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [accessLost, fetchSnapshot]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  if (accessLost || !snapshot) {
    return (
      <section className="panel">
        <h1>
          {t("انتهت صلاحية الوصول إلى الغرفة", "Room access unavailable")}
        </h1>
        <p className="intro">
          {t(
            "لم تعد عضواً في هذه الغرفة أو تم إيقاف وصولك. إذا كنت تدير جلسة تركيز، فقد أُوقف احتساب وقت الغرفة لها.",
            "You are no longer an active member of this room. No post-removal time is credited to the room.",
          )}
        </p>
        <div className="detail-actions">
          <Link className="primary" href="/rooms">
            <ArrowLeft size={16} />
            {t("العودة إلى غرفي", "Back to My rooms")}
          </Link>
        </div>
      </section>
    );
  }

  const isModerator =
    snapshot.myRole === "owner" || snapshot.myRole === "admin";
  const isOwner = snapshot.myRole === "owner";

  const roomSessionActive = session?.roomId === roomId;
  const sessionElsewhere = Boolean(session && session.roomId !== roomId);
  const effectiveNow = Math.max(nowMs, receivedAtMs);

  let sessionClock: string | null = null;
  if (roomSessionActive && session) {
    sessionClock =
      session.mode === "countdown"
        ? formatClock(remainingSeconds(session, receivedAtMs, effectiveNow))
        : formatClock(elapsedSeconds(session, receivedAtMs, effectiveNow));
  }

  async function handleStartInRoom() {
    setFocusNote("");
    if (guestTimer) {
      setFocusNote(
        t(
          "أنهِ المؤقّت المحلي الحالي أولاً قبل بدء جلسة غرفة مُحتسَبة.",
          "Finish or stop your local guest timer first before starting a credited room session.",
        ),
      );
      return;
    }
    if (sessionElsewhere) {
      setFocusNote(
        t(
          "لديك جلسة تركيز مفتوحة بالفعل خارج هذه الغرفة. أوقفها أولاً من الشريط العلوي.",
          "You already have an active session elsewhere. Stop it from the header bar before starting in this room.",
        ),
      );
      return;
    }
    await start({ roomId, ...(taskId ? { taskId } : {}) });
    await fetchSnapshot();
    if (boardTab !== "hof") await fetchBoard(boardTab);
  }

  async function handleRoomFocusAction(action: "pause" | "resume" | "stop") {
    await act(action);
    await fetchSnapshot();
    if (boardTab !== "hof") await fetchBoard(boardTab);
  }

  async function handleAcceptUpdatedRules() {
    setRulesAcceptBusy(true);
    try {
      await mutate(`rooms/${roomId}/rules/accept`, "POST", {});
      await fetchSnapshot();
    } finally {
      setRulesAcceptBusy(false);
    }
  }

  async function handleToggleHideRank() {
    const next = !(snapshot?.myHideFromLeaderboard ?? false);
    setPrefBusy(true);
    try {
      await mutate(`rooms/${roomId}/preferences`, "PATCH", {
        hideFromLeaderboard: next,
      });
      await fetchSnapshot();
      if (boardTab !== "hof") await fetchBoard(boardTab);
    } finally {
      setPrefBusy(false);
    }
  }

  async function loadRoomReports() {
    try {
      const res = await fetch(`/api/v1/rooms/${roomId}/reports`, {
        cache: "no-store",
      });
      if (res.ok) {
        const json = (await res.json()) as { data: RoomReportItem[] };
        setReports(json.data ?? []);
      }
    } catch {
      /* ignore */
    }
  }

  async function handleDeleteMessage(messageId: string) {
    setChatErr("");
    try {
      await mutate(`rooms/${roomId}/messages/${messageId}`, "DELETE", {});
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
    } catch (err) {
      setChatErr(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("تعذّر حذف الرسالة.", "Could not delete message."),
      );
    }
  }

  async function handleMuteMember(targetUserId: string, minutes: number) {
    setManageBusy(true);
    setManageMsg("");
    setManageErr("");
    try {
      await mutate(`rooms/${roomId}/mute`, "POST", { targetUserId, minutes });
      await fetchSnapshot();
      setManageMsg(
        minutes > 0
          ? t("تم كتم العضو مؤقتاً في الدردشة.", "Member muted in chat.")
          : t("تم رفع الكتم عن العضو.", "Member unmuted."),
      );
    } catch (err) {
      setManageErr(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("تعذّر تحديث حالة الكتم.", "Could not update mute status."),
      );
    } finally {
      setManageBusy(false);
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!reportTargetMsg || reportReason.trim().length < 3) return;
    setReportBusy(true);
    setChatErr("");
    try {
      await mutate(`rooms/${roomId}/reports`, "POST", {
        reason: reportReason.trim(),
        messageId: reportTargetMsg.id,
        subjectUserId: reportTargetMsg.senderId ?? undefined,
      });
      setReportTargetMsg(null);
      setReportReason("");
      setManageMsg(
        t(
          "تم إرسال البلاغ لمشرفي الغرفة.",
          "Report submitted to room moderators.",
        ),
      );
    } catch (err) {
      setChatErr(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("تعذّر إرسال البلاغ.", "Could not submit report."),
      );
    } finally {
      setReportBusy(false);
    }
  }

  async function handleResolveReport(
    reportId: string,
    state: "resolved" | "dismissed",
  ) {
    setManageBusy(true);
    try {
      await mutate(`rooms/${roomId}/reports`, "PATCH", { reportId, state });
      await loadRoomReports();
    } finally {
      setManageBusy(false);
    }
  }

  async function handleArchiveRoom() {
    setManageBusy(true);
    setManageErr("");
    try {
      await mutate(`rooms/${roomId}/archive`, "POST", {});
      await syncActive();
      router.push("/rooms");
      router.refresh();
    } catch (err) {
      setManageErr(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("تعذّرت أرشفة الغرفة.", "Could not archive room."),
      );
      setManageBusy(false);
    }
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    const clean = draftMsg.trim();
    if (!clean || chatBusy) return;
    setChatBusy(true);
    setChatErr("");
    try {
      const saved = (await mutate(`rooms/${roomId}/messages`, "POST", {
        body: clean,
      })) as RoomMessage;
      mergeMessages([saved], "tail");
      setDraftMsg("");
    } catch (err) {
      setChatErr(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("تعذّر إرسال الرسالة.", "Could not send message."),
      );
    } finally {
      setChatBusy(false);
    }
  }

  async function handleLoadOlder() {
    if (!messages.length || olderBusy) return;
    const oldest = messages[0];
    setOlderBusy(true);
    try {
      const url = `/api/v1/rooms/${roomId}?limit=40&beforeCreatedAt=${encodeURIComponent(
        oldest.createdAt,
      )}&beforeId=${encodeURIComponent(oldest.id)}`;
      const res = await fetch(url, { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as { data: RoomSnapshot };
        mergeMessages(json.data.messages, "older");
        setHasOlder(json.data.hasOlderMessages);
      }
    } finally {
      setOlderBusy(false);
    }
  }

  async function handleInviteAction(action: "rotate" | "revoke") {
    setManageBusy(true);
    setManageMsg("");
    setManageErr("");
    try {
      const res = (await mutate(`rooms/${roomId}/invite`, "POST", {
        action,
      })) as { active: boolean; inviteToken?: string };
      if (res.active && res.inviteToken) {
        setLocalInviteToken(res.inviteToken);
        try {
          window.sessionStorage.setItem(
            `pathly-room-invite-${roomId}`,
            res.inviteToken,
          );
        } catch {
          /* ignore */
        }
        setManageMsg(
          t(
            "تم توليد رابط دعوة جديد وإلغاء القديم.",
            "New invite link created; previous invite revoked.",
          ),
        );
      } else {
        setLocalInviteToken("");
        try {
          window.sessionStorage.removeItem(`pathly-room-invite-${roomId}`);
        } catch {
          /* ignore */
        }
        setManageMsg(t("تم إلغاء رابط الدعوة.", "Invite link revoked."));
      }
      await fetchSnapshot();
    } catch (err) {
      setManageErr(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("تعذّر تحديث الدعوة.", "Could not update invite."),
      );
    } finally {
      setManageBusy(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setManageBusy(true);
    setManageMsg("");
    setManageErr("");
    try {
      const updated = (await mutate(`rooms/${roomId}`, "PATCH", {
        name: editName.trim(),
        description: editDesc.trim(),
        rulesText: editRules.trim(),
        accentColor: editAccent,
        leaderboardEnabled: editLeaderboardEnabled,
      })) as RoomSnapshot;
      setSnapshot(updated);
      if (boardTab !== "hof") await fetchBoard(boardTab);
      setManageMsg(t("تم حفظ إعدادات الغرفة.", "Room settings saved."));
    } catch (err) {
      setManageErr(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("تعذّر حفظ الإعدادات.", "Could not save settings."),
      );
    } finally {
      setManageBusy(false);
    }
  }

  async function handleMemberAction(
    action:
      | "leave"
      | "remove"
      | "ban"
      | "unban"
      | "promote_admin"
      | "demote_member"
      | "transfer_owner",
    targetUserId?: string,
  ) {
    setManageBusy(true);
    setManageMsg("");
    setManageErr("");
    try {
      await mutate(`rooms/${roomId}/members`, "POST", {
        action,
        ...(targetUserId ? { targetUserId } : {}),
      });
      if (action === "leave") {
        await syncActive();
        router.push("/rooms");
        router.refresh();
        return;
      }
      await fetchSnapshot();
      setManageMsg(t("تم تنفيذ الإجراء.", "Member updated."));
    } catch (err) {
      setManageErr(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("تعذّر تنفيذ الإجراء.", "Could not complete member action."),
      );
    } finally {
      setManageBusy(false);
    }
  }

  async function copyInviteLink() {
    if (!localInviteToken) return;
    const url = `${window.location.origin}/rooms?invite=${encodeURIComponent(
      localInviteToken,
    )}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2500);
    } catch {
      /* ignore clipboard refusal */
    }
  }

  function statusLabel(state: "studying" | "paused" | "not_studying"): string {
    if (state === "studying") return t("يدرس الآن", "Studying");
    if (state === "paused") return t("متوقف مؤقتاً", "Paused");
    return t("لا يدرس", "Not studying");
  }

  const studyingMembersCount = snapshot.members.filter(
    (m) => m.focusState === "studying",
  ).length;

  return (
    <div className="room-detail-shell">
      <div className="room-back-row">
        <Link className="quiet" href="/rooms">
          <ArrowLeft size={16} />
          {t("كل الغرف", "My rooms")}
        </Link>
        <span className="sync-status" role="status">
          {connState === "live"
            ? t("متزامن · تحديث تلقائي كل 2.5 ث", "Synced · updates every 2.5s")
            : t("إعادة الاتصال...", "Reconnecting...")}
        </span>
      </div>

      <header
        className={`panel room-header accent-${snapshot.room.accentColor}`}
      >
        <div className="room-header-main">
          <span
            className={`room-monogram large accent-${snapshot.room.accentColor}`}
          >
            {formatInitials(snapshot.room.name)}
          </span>
          <div>
            <div className="eyeline">
              <Lock size={14} />
              {t("غرفة خاصة", "Private room")} · {snapshot.members.length} /{" "}
              {snapshot.room.capacity} {t("عضو", "members")} ·{" "}
              {studyingMembersCount} {t("يدرسون", "studying")}
            </div>
            <h1 dir="auto">{snapshot.room.name}</h1>
            {snapshot.room.description && (
              <p className="intro" dir="auto">
                {snapshot.room.description}
              </p>
            )}
          </div>
        </div>

        <div className="room-header-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => setShowRules((v) => !v)}
          >
            <ScrollText size={16} />
            {t("القواعد", "Rules")}
          </button>
          {isModerator && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                const next = !showManage;
                setShowManage(next);
                if (next) void loadRoomReports();
              }}
            >
              <Settings size={16} />
              {t("الدعوة والإدارة", "Invite & settings")}
            </button>
          )}
          {!isOwner && (
            <button
              type="button"
              className="quiet"
              disabled={manageBusy}
              onClick={() => void handleMemberAction("leave")}
            >
              <LogOut size={16} />
              {t("مغادرة الغرفة", "Leave room")}
            </button>
          )}
        </div>
      </header>

      {snapshot.needsRulesAcceptance && (
        <section className="panel notice-panel" role="alert">
          <div className="panel-title">
            <h2>
              <ScrollText size={18} />
              {t("تم تحديث قواعد الغرفة", "Room rules have been updated")} (v
              {snapshot.room.rulesVersion})
            </h2>
          </div>
          <p dir="auto">
            {snapshot.room.rulesText ||
              t(
                "يرجى مراجعة القواعد والموافقة للمتابعة.",
                "Review and accept the updated rules to continue chatting or starting room sessions.",
              )}
          </p>
          <button
            type="button"
            className="primary"
            disabled={rulesAcceptBusy}
            onClick={() => void handleAcceptUpdatedRules()}
          >
            <Check size={16} />
            {t("أوافق على القواعد المحدّثة", "Accept updated rules")}
          </button>
        </section>
      )}

      {showRules && (
        <section className="panel room-subpanel">
          <h2>
            {t("قواعد الغرفة", "Room rules")} (v{snapshot.room.rulesVersion})
          </h2>
          <p dir="auto">
            {snapshot.room.rulesText ||
              t("لا توجد قواعد خاصة مسجلة.", "No custom rules specified.")}
          </p>
        </section>
      )}

      {showManage && isModerator && (
        <section className="panel room-subpanel">
          <div className="room-manage-grid">
            <div className="studio-fields">
              <h2>
                <KeyRound size={18} />
                {t("إدارة الدعوة", "Invite controls")}
              </h2>
              <p className="personal-hint">
                {snapshot.room.hasActiveInvite
                  ? t(
                      "توجد دعوة مفعّلة حالياً.",
                      "An active invite is currently enabled.",
                    )
                  : t(
                      "لا توجد دعوة مفعّلة حالياً.",
                      "Invite access is currently revoked.",
                    )}
              </p>
              {localInviteToken && (
                <div className="invite-inline-box">
                  <code className="invite-code" dir="ltr">
                    {localInviteToken}
                  </code>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => void copyInviteLink()}
                  >
                    {copiedInvite ? <Check size={15} /> : <Copy size={15} />}
                    {copiedInvite
                      ? t("تم النسخ", "Copied invite")
                      : t("نسخ رابط الدعوة", "Copy invite link")}
                  </button>
                </div>
              )}
              <div className="detail-actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={manageBusy}
                  onClick={() => void handleInviteAction("rotate")}
                >
                  <RefreshCw size={15} />
                  {t("تجديد رابط الدعوة", "Rotate invite")}
                </button>
                <button
                  type="button"
                  className="quiet"
                  disabled={manageBusy || !snapshot.room.hasActiveInvite}
                  onClick={() => void handleInviteAction("revoke")}
                >
                  {t("إلغاء الدعوة", "Revoke invite")}
                </button>
              </div>
            </div>

            <form className="studio-fields" onSubmit={handleSaveSettings}>
              <h2>
                <Shield size={18} />
                {t("إعدادات الغرفة", "Room settings")}
              </h2>
              <label>
                <span>{t("الاسم", "Name")}</span>
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                  maxLength={80}
                />
              </label>
              <label>
                <span>{t("الوصف", "Description")}</span>
                <input
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  maxLength={400}
                />
              </label>
              <label>
                <span>{t("القواعد", "Rules")}</span>
                <textarea
                  rows={2}
                  value={editRules}
                  onChange={(e) => setEditRules(e.target.value)}
                  maxLength={1200}
                />
              </label>
              <label>
                <span>{t("اللون", "Accent")}</span>
                <select
                  value={editAccent}
                  onChange={(e) => setEditAccent(e.target.value as RoomAccent)}
                >
                  {ROOM_ACCENTS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={editLeaderboardEnabled}
                  onChange={(e) => setEditLeaderboardEnabled(e.target.checked)}
                />
                <span>
                  {t(
                    "تفعيل لوحة الصدارة اليومية والأسبوعية",
                    "Enable daily & weekly standings leaderboard",
                  )}
                </span>
              </label>
              <button type="submit" className="primary" disabled={manageBusy}>
                {t("حفظ الإعدادات", "Save settings")}
              </button>
            </form>
          </div>

          {snapshot.bannedMembers.length > 0 && (
            <div className="banned-list">
              <h3>{t("الأعضاء المحظورون", "Banned accounts")}</h3>
              {snapshot.bannedMembers.map((b) => (
                <div key={b.userId} className="banned-row">
                  <span dir="auto">{b.displayName}</span>
                  <button
                    type="button"
                    className="secondary"
                    disabled={manageBusy}
                    onClick={() => void handleMemberAction("unban", b.userId)}
                  >
                    {t("رفع الحظر", "Unban")}
                  </button>
                </div>
              ))}
            </div>
          )}

          {reports.length > 0 && (
            <div className="banned-list">
              <h3>{t("بلاغات الغرفة", "Room reports")}</h3>
              {reports.map((rep) => (
                <div key={rep.id} className="banned-row">
                  <div>
                    <strong dir="auto">{rep.reason}</strong>
                    <div className="personal-hint">
                      {rep.reporterName}
                      {rep.subjectName ? ` → ${rep.subjectName}` : ""} ·{" "}
                      <span className="badge">{rep.state}</span>
                    </div>
                  </div>
                  {rep.state === "open" && (
                    <div className="detail-actions">
                      <button
                        type="button"
                        className="secondary"
                        disabled={manageBusy}
                        onClick={() =>
                          void handleResolveReport(rep.id, "resolved")
                        }
                      >
                        {t("تمت المعالجة", "Resolve")}
                      </button>
                      <button
                        type="button"
                        className="quiet"
                        disabled={manageBusy}
                        onClick={() =>
                          void handleResolveReport(rep.id, "dismissed")
                        }
                      >
                        {t("تجاهل", "Dismiss")}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {isOwner && (
            <div className="banned-list">
              <button
                type="button"
                className="quiet"
                disabled={manageBusy}
                onClick={() => void handleArchiveRoom()}
              >
                <Archive size={15} />
                {t("أرشفة الغرفة وإغلاقها نهائياً", "Archive room")}
              </button>
            </div>
          )}

          {manageMsg && <p role="status">{manageMsg}</p>}
          {manageErr && <p role="alert">{manageErr}</p>}
        </section>
      )}

      {/* Prominent Focus Card — stays mounted across mobile tab switches */}
      <section className="panel room-focus-card">
        <div className="room-focus-head">
          <div>
            <h2>{t("مؤقّت التركيز في الغرفة", "Room focus session")}</h2>
            <p className="personal-hint">
              {t(
                "جلسة واحدة مفعّلة في كل حساب؛ الوقت المحتسب يظهر في إحصائياتك مع حالة الغرفة.",
                "Room members can see your focus status. Task titles and notes stay private.",
              )}
            </p>
          </div>
          {roomSessionActive && session && sessionClock ? (
            <div className="room-focus-live">
              <span className="timer-clock" dir="ltr">
                {sessionClock}
              </span>
              <span className="badge">
                {session.state === "active"
                  ? t("يدرس", "Studying")
                  : t("متوقف مؤقتاً", "Paused")}
              </span>
              {session.state === "active" ? (
                <button
                  type="button"
                  className="secondary"
                  disabled={focusBusy}
                  onClick={() => void handleRoomFocusAction("pause")}
                >
                  <Pause size={16} />
                  {t("إيقاف مؤقت", "Pause room focus")}
                </button>
              ) : (
                <button
                  type="button"
                  className="primary"
                  disabled={focusBusy}
                  onClick={() => void handleRoomFocusAction("resume")}
                >
                  <Play size={16} />
                  {t("استئناف", "Resume room focus")}
                </button>
              )}
              <button
                type="button"
                className="secondary"
                disabled={focusBusy}
                onClick={() => void handleRoomFocusAction("stop")}
              >
                <Square size={16} />
                {t("إنهاء الجلسة", "Stop room focus")}
              </button>
            </div>
          ) : (
            <div className="room-focus-idle">
              {!!tasks.length && (
                <select
                  aria-label={t("مهمة خاصة", "Private task")}
                  value={taskId}
                  onChange={(e) => selectTask(e.target.value)}
                  disabled={focusBusy}
                >
                  <option value="">{t("اختر مهمة", "Choose a task")}</option>
                  {tasks.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.title}
                    </option>
                  ))}
                </select>
              )}
              <select
                aria-label={t("مدة التركيز في الغرفة", "Room focus preset")}
                value={preset}
                disabled={focusBusy}
                onChange={(e) => setPreset(e.target.value as FocusPreset)}
              >
                {preset !== "free" &&
                  !PRESETS.some((n) => String(n) === preset) && (
                    <option value={preset}>
                      {preset} {t("دقيقة", "min")}
                    </option>
                  )}
                {PRESETS.map((minutes) => (
                  <option key={minutes} value={String(minutes)}>
                    {minutes} {t("دقيقة", "min")}
                  </option>
                ))}
                <option value="free">{t("تركيز حر", "Free focus")}</option>
              </select>
              <button
                type="button"
                className="primary"
                disabled={focusBusy}
                onClick={() => void handleStartInRoom()}
              >
                <Timer size={16} />
                {t("ابدأ التركيز في الغرفة", "Start focus in room")}
              </button>
            </div>
          )}
        </div>
        {focusNote && <p role="alert">{focusNote}</p>}
      </section>

      {/* Mobile switcher for Members vs Chat */}
      <div
        className="room-mobile-tabs"
        role="tablist"
        aria-label={t("أقسام الغرفة", "Room sections")}
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "members"}
          className={mobileTab === "members" ? "primary" : "secondary"}
          onClick={() => setMobileTab("members")}
        >
          <Users size={15} />
          {t("الأعضاء", "Members")} ({snapshot.members.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "chat"}
          className={mobileTab === "chat" ? "primary" : "secondary"}
          onClick={() => setMobileTab("chat")}
        >
          <MessageSquare size={15} />
          {t("الدردشة", "Chat")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "standings"}
          className={mobileTab === "standings" ? "primary" : "secondary"}
          onClick={() => setMobileTab("standings")}
        >
          <Trophy size={15} />
          {t("الترتيب", "Standings")}
        </button>
      </div>

      <div className="room-layout">
        <section
          className={`panel room-members-panel ${
            mobileTab === "members" ? "mobile-show" : "mobile-hide"
          }`}
        >
          <div className="panel-title">
            <h2>{t("الأعضاء", "Members")}</h2>
            <span className="count">{snapshot.members.length}</span>
          </div>

          <div className="room-member-list">
            {snapshot.members.map((m) => {
              const canModerateTarget =
                m.userId !== currentUserId &&
                m.role !== "owner" &&
                (isOwner ||
                  (snapshot.myRole === "admin" && m.role === "member"));
              return (
                <article
                  key={m.userId}
                  className="room-member-tile"
                  data-testid={`member-tile-${m.userId}`}
                >
                  <div className="room-member-id">
                    {m.hasAvatar ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        className="room-mini-avatar-img"
                        src={`/api/v1/avatars/${m.userId}`}
                        alt={m.displayName}
                      />
                    ) : (
                      <span className="room-mini-avatar">
                        {formatInitials(m.displayName)}
                      </span>
                    )}
                    <div>
                      <strong dir="auto">
                        <bdi>{m.displayName}</bdi>
                      </strong>
                      <div className="task-meta">
                        <span className="badge">{m.role}</span>
                        {m.online && (
                          <span className="badge online-badge">
                            {t("متصل", "Online")}
                          </span>
                        )}
                        {m.mutedUntil && (
                          <span className="badge">{t("مكتوم", "Muted")}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="room-member-status">
                    <span className={`study-state-pill state-${m.focusState}`}>
                      {statusLabel(m.focusState)}
                    </span>
                    {typeof m.todaySeconds === "number" &&
                      m.todaySeconds > 0 && (
                        <span className="badge" dir="ltr">
                          {formatFocusMinutes(m.todaySeconds, lang)}
                        </span>
                      )}

                    {canModerateTarget && (
                      <div className="room-mod-actions">
                        {isOwner && m.role === "member" && (
                          <button
                            type="button"
                            className="quiet"
                            disabled={manageBusy}
                            onClick={() =>
                              void handleMemberAction("promote_admin", m.userId)
                            }
                          >
                            {t("ترقية", "Make admin")}
                          </button>
                        )}
                        {isOwner && m.role === "admin" && (
                          <button
                            type="button"
                            className="quiet"
                            disabled={manageBusy}
                            onClick={() =>
                              void handleMemberAction("demote_member", m.userId)
                            }
                          >
                            {t("تنزيل", "Demote")}
                          </button>
                        )}
                        {isOwner && (
                          <button
                            type="button"
                            className="quiet"
                            disabled={manageBusy}
                            onClick={() =>
                              void handleMemberAction(
                                "transfer_owner",
                                m.userId,
                              )
                            }
                          >
                            {t("نقل الملكية", "Make owner")}
                          </button>
                        )}
                        <button
                          type="button"
                          className="quiet"
                          disabled={manageBusy}
                          onClick={() =>
                            void handleMuteMember(
                              m.userId,
                              m.mutedUntil ? 0 : 15,
                            )
                          }
                        >
                          <VolumeX size={13} />
                          {m.mutedUntil
                            ? t("رفع الكتم", "Unmute")
                            : t("كتم 15د", "Mute 15m")}
                        </button>
                        <button
                          type="button"
                          className="quiet"
                          disabled={manageBusy}
                          aria-label={t(
                            `إزالة ${m.displayName}`,
                            `Remove ${m.displayName}`,
                          )}
                          onClick={() =>
                            void handleMemberAction("remove", m.userId)
                          }
                        >
                          {t("إزالة", "Remove")}
                        </button>
                        <button
                          type="button"
                          className="quiet"
                          disabled={manageBusy}
                          aria-label={t(
                            `حظر ${m.displayName}`,
                            `Ban ${m.displayName}`,
                          )}
                          onClick={() =>
                            void handleMemberAction("ban", m.userId)
                          }
                        >
                          {t("حظر", "Ban")}
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section
          className={`panel room-chat-panel ${
            mobileTab === "chat" ? "mobile-show" : "mobile-hide"
          }`}
        >
          <div className="panel-title">
            <h2>{t("دردشة الغرفة", "Room chat")}</h2>
            {hasOlder && (
              <button
                type="button"
                className="quiet"
                disabled={olderBusy}
                onClick={() => void handleLoadOlder()}
              >
                {t("تحميل الأقدم", "Load older")}
              </button>
            )}
          </div>

          <div className="room-chat-feed" aria-live="polite">
            {messages.length === 0 ? (
              <p className="empty">
                {t(
                  "لا توجد رسائل بعد. شارك المجموعة ما تدرسه الآن.",
                  "No messages yet. Say hello and share what you are focusing on.",
                )}
              </p>
            ) : (
              messages.map((msg) => (
                <article
                  key={msg.id}
                  className={
                    msg.kind === "system"
                      ? "room-chat-msg system-msg"
                      : "room-chat-msg"
                  }
                >
                  <div className="room-chat-meta">
                    <strong dir="auto">
                      {msg.kind === "system" ? (
                        <>
                          <Trophy size={14} />{" "}
                          {t("ملخص أسبوعي", "Weekly recap")}
                        </>
                      ) : (
                        <bdi>{msg.senderName}</bdi>
                      )}
                    </strong>
                    <div className="chat-msg-actions">
                      <time dateTime={msg.createdAt}>
                        {new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </time>
                      {msg.kind !== "system" &&
                        (msg.senderId === currentUserId || isModerator) && (
                          <button
                            type="button"
                            className="quiet icon-btn"
                            aria-label={t("حذف الرسالة", "Delete message")}
                            onClick={() => void handleDeleteMessage(msg.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      {msg.kind !== "system" &&
                        msg.senderId !== currentUserId && (
                          <button
                            type="button"
                            className="quiet icon-btn"
                            aria-label={t(
                              "الإبلاغ عن الرسالة",
                              "Report message",
                            )}
                            onClick={() => setReportTargetMsg(msg)}
                          >
                            <Flag size={13} />
                          </button>
                        )}
                    </div>
                  </div>
                  <p dir="auto">{msg.body}</p>
                </article>
              ))
            )}
          </div>

          {reportTargetMsg && (
            <form
              className="inline-report-form"
              onSubmit={(e) => void handleSubmitReport(e)}
            >
              <input
                dir="auto"
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                minLength={3}
                maxLength={500}
                required
                placeholder={t(
                  `سبب الإبلاغ عن رسالة ${reportTargetMsg.senderName}...`,
                  `Reason for reporting ${reportTargetMsg.senderName}'s message...`,
                )}
              />
              <button type="submit" className="secondary" disabled={reportBusy}>
                {t("إرسال", "Report")}
              </button>
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  setReportTargetMsg(null);
                  setReportReason("");
                }}
              >
                {t("إلغاء", "Cancel")}
              </button>
            </form>
          )}

          {snapshot.myMutedUntil && (
            <p className="personal-hint" role="status">
              {t(
                "أنت مكتوم مؤقتاً من إرسال رسائل في هذه الغرفة.",
                "You are temporarily muted from posting in this room.",
              )}
            </p>
          )}

          <form className="room-chat-composer" onSubmit={handleSendMessage}>
            <input
              dir="auto"
              value={draftMsg}
              onChange={(e) => setDraftMsg(e.target.value)}
              maxLength={1000}
              aria-label={t("اكتب رسالة", "Message to room")}
              placeholder={t(
                "اكتب رسالة لأعضاء الغرفة...",
                "Send a message to the room...",
              )}
            />
            <button type="submit" className="primary" disabled={chatBusy}>
              <Send size={15} />
              {t("إرسال", "Send")}
            </button>
          </form>
          {chatErr && <p role="alert">{chatErr}</p>}
        </section>
      </div>

      {/* Standings & Hall of Fame */}
      <section
        className={`panel room-standings-panel ${
          mobileTab === "standings" ? "mobile-show" : ""
        }`}
      >
        <div className="panel-title">
          <h2>
            <Trophy size={18} />
            {t("الترتيب وقاعة التقدير", "Standings & Hall of Fame")}
          </h2>
          <div className="standings-controls">
            <div
              className="segmented"
              role="tablist"
              aria-label={t("نطاق الترتيب", "Standings period")}
            >
              <button
                type="button"
                role="tab"
                aria-selected={boardTab === "day"}
                className={boardTab === "day" ? "primary" : "quiet"}
                onClick={() => {
                  setBoardTab("day");
                  void fetchBoard("day");
                }}
              >
                {t("اليوم", "Today")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={boardTab === "week"}
                className={boardTab === "week" ? "primary" : "quiet"}
                onClick={() => {
                  setBoardTab("week");
                  void fetchBoard("week");
                }}
              >
                {t("هذا الأسبوع", "This week")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={boardTab === "hof"}
                className={boardTab === "hof" ? "primary" : "quiet"}
                onClick={() => {
                  setBoardTab("hof");
                  void fetchBoard("hof");
                }}
              >
                <Award size={14} />
                {t("قاعة التقدير", "Hall of Fame")}
              </button>
            </div>
            <button
              type="button"
              className="quiet"
              disabled={prefBusy}
              onClick={() => void handleToggleHideRank()}
            >
              <EyeOff size={14} />
              {snapshot.myHideFromLeaderboard
                ? t("إظهار ترتيبي", "Show my rank")
                : t("إخفاء ترتيبي", "Hide my rank")}
            </button>
          </div>
        </div>

        <p className="personal-hint">
          {t(
            `المنطقة الزمنية للغرفة: ${snapshot.room.timezone}. يحتفي الترتيب بالالتزام والجهد وليس بالمقارنة؛ خذ استراحة عندما تحتاج.`,
            `Days reset at midnight in ${snapshot.room.timezone}. Take breaks when you need them.`,
          )}
        </p>

        {boardBusy && (
          <p className="personal-hint" role="status">
            {t("جارٍ التحديث...", "Refreshing...")}
          </p>
        )}

        {boardTab !== "hof" ? (
          leaderboard && !leaderboard.enabled ? (
            <p className="empty">
              {t(
                "قام المشرفون بإخفاء لوحة الصدارة لهذه الغرفة.",
                "Room moderators have disabled standings for this room.",
              )}
            </p>
          ) : leaderboard && leaderboard.entries.length > 0 ? (
            <ol className="leaderboard-list">
              {leaderboard.entries.map((entry) => (
                <li
                  key={entry.userId}
                  className={`leaderboard-row ${
                    entry.userId === currentUserId ? "is-self" : ""
                  } ${entry.rank !== null && entry.rank <= 3 ? `rank-top-${entry.rank}` : ""}`}
                >
                  <span className="leaderboard-rank" dir="ltr">
                    {entry.rank !== null ? `#${entry.rank}` : "—"}
                  </span>
                  <span className="leaderboard-name" dir="auto">
                    <bdi>{entry.displayName}</bdi>
                  </span>
                  <span className="leaderboard-time" dir="ltr">
                    {formatFocusMinutes(entry.focusSeconds, lang)}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="empty">
              {t(
                "لا توجد دقائق تركيز مسجلة في هذه الفترة بعد.",
                "No room focus sessions recorded for this period yet.",
              )}
            </p>
          )
        ) : weeklyResults.length === 0 ? (
          <p className="empty">
            {t(
              "لم يُغلق أي أسبوع بعد. تُنشر النتائج الأسبوعية تلقائياً بعد نهاية الأسبوع.",
              "No completed weeks yet. Finalized weekly snapshots appear here after each week closes.",
            )}
          </p>
        ) : (
          <div className="hof-list">
            {weeklyResults.map((res) => (
              <article key={res.id} className="hof-card">
                <div className="hof-head">
                  <strong dir="ltr">{res.weekStart}</strong>
                  <span className="badge" dir="ltr">
                    {formatFocusMinutes(res.totalSeconds, lang)} ·{" "}
                    {res.activeCount} {t("نشط", "active")}
                  </span>
                </div>
                {res.entries.length === 0 ? (
                  <p className="personal-hint">
                    {t(
                      "أسبوع هادئ بلا دقائق مسجلة.",
                      "Quiet week with no logged minutes.",
                    )}
                  </p>
                ) : (
                  <ol className="leaderboard-list compact">
                    {res.entries
                      .filter((e) => e.rank <= 3)
                      .map((e) => (
                        <li key={e.memberKey} className="leaderboard-row">
                          <span className="leaderboard-rank" dir="ltr">
                            #{e.rank}
                          </span>
                          <span className="leaderboard-name" dir="auto">
                            <bdi>{e.displayName}</bdi>
                          </span>
                          <span className="leaderboard-time" dir="ltr">
                            {formatFocusMinutes(e.focusSeconds, lang)}
                          </span>
                        </li>
                      ))}
                  </ol>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
