"use client";
import { useEffect, useRef, useState } from "react";
import { ExternalLink, Flag, Play } from "lucide-react";
import type { Resource } from "./catalog";
import { ApiError, mutate } from "@/shared/mutate";
import { type Locale, words } from "@/shared/locale";

type Player = { destroy(): void };
type YouTube = {
  Player: new (element: HTMLElement, options: object) => Player;
};
declare global {
  interface Window {
    YT?: YouTube;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let loading: Promise<YouTube> | undefined;
function loadPlayer() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  return (loading ??= new Promise<YouTube>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    window.onYouTubeIframeAPIReady = () => {
      if (window.YT) resolve(window.YT);
    };
    script.onerror = () => {
      loading = undefined;
      script.remove();
      reject(new Error("Player unavailable"));
    };
    document.head.append(script);
  }));
}

export function LessonPlayer({
  resource,
  lang,
}: {
  resource: Resource;
  lang: Locale;
}) {
  const [playing, setPlaying] = useState(false),
    [failed, setFailed] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportStatus, setReportStatus] = useState("");
  const host = useRef<HTMLDivElement>(null);
  const t = (ar: string, en: string) => words(lang, ar, en);

  async function submitReport(e: React.FormEvent) {
    e.preventDefault();
    if (reportReason.trim().length < 3 || reportBusy) return;
    setReportBusy(true);
    setReportStatus("");
    try {
      await mutate(`resources/${resource.id}/report`, "POST", {
        reason: reportReason.trim(),
      });
      setReportReason("");
      setReporting(false);
      setReportStatus(
        t(
          "تم إرسال البلاغ لفريق مراجعة المحتوى. شكراً لمساعدتك.",
          "Issue reported to content curators. Thank you.",
        ),
      );
    } catch (err) {
      setReportStatus(
        err instanceof ApiError && err.serverMessage
          ? err.serverMessage
          : t("سجّل الدخول للإبلاغ عن رابط تالف.", "Sign in to report a broken video."),
      );
    } finally {
      setReportBusy(false);
    }
  }

  useEffect(() => {
    if (!playing || !host.current) return;
    let active = true,
      player: Player | undefined;
    const container = host.current;
    loadPlayer()
      .then((api) => {
        if (!active) return;
        const element = document.createElement("div");
        container.replaceChildren(element);
        player = new api.Player(element, {
          videoId: resource.youtube_id,
          width: "100%",
          height: "100%",
          playerVars: {
            origin: window.location.origin,
            controls: 1,
            playsinline: 1,
          },
          events: {
            onError: () => {
              if (active) setFailed(true);
            },
          },
        });
        const frame = container.querySelector("iframe");
        if (frame) frame.title = resource.title;
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      player?.destroy();
      container.replaceChildren();
    };
  }, [playing, resource]);

  const watchUrl =
    resource.source_url ||
    `https://www.youtube.com/watch?v=${resource.youtube_id}`;

  return (
    <section className="lesson">
      <div className="lesson-head">
        <h3 dir="auto">{resource.title}</h3>
        <div className="task-meta">
          <span className="badge">
            {resource.language === "ar"
              ? t("فيديو باللغة العربية", "Arabic video")
              : t("فيديو باللغة الإنجليزية", "English video")}
          </span>
          {resource.role === "alternate" && (
            <span className="badge">{t("مصدر بديل", "Alternate")}</span>
          )}
          <span className="badge">
            {resource.reviewed_at
              ? t("مُراجَع تحريرياً", "Editor reviewed")
              : resource.link_verified_at
                ? t("رابط مُتحقَّق منه", "Link verified")
                : t("بانتظار التحقق", "Unverified")}
          </span>
        </div>
      </div>
      <p dir="ltr">{resource.channel_name}</p>
      {!playing && (
        <button
          type="button"
          className="secondary"
          onClick={() => setPlaying(true)}
        >
          <Play size={16} />
          {t("تحميل مشغّل YouTube", "Load YouTube player")}
        </button>
      )}
      {playing && !failed && <div className="video" ref={host} />}
      {failed && (
        <p role="status">
          {t(
            "تعذّر تشغيل الدرس هنا. يمكنك فتحه على YouTube.",
            "Playback is unavailable here. Open the lesson on YouTube.",
          )}
        </p>
      )}
      <div className="lesson-actions">
        <a
          className="text-link"
          href={watchUrl}
          target="_blank"
          rel="noreferrer"
        >
          {t("فتح على YouTube", "Open on YouTube")}
          <ExternalLink size={14} />
        </a>
        <button
          type="button"
          className="quiet"
          onClick={() => setReporting((v) => !v)}
        >
          <Flag size={14} />
          {t("الإبلاغ عن مشكلة في الفيديو", "Report issue")}
        </button>
      </div>
      {reporting && (
        <form className="inline-report-form" onSubmit={(e) => void submitReport(e)}>
          <input
            dir="auto"
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            minLength={3}
            maxLength={500}
            required
            placeholder={t(
              "صف المشكلة (مثلاً: الفيديو غير متاح أو لا يعمل التضمين)...",
              "Describe the issue (e.g. broken link or embed disabled)...",
            )}
          />
          <button type="submit" className="secondary" disabled={reportBusy}>
            {t("إرسال البلاغ", "Submit report")}
          </button>
        </form>
      )}
      {reportStatus && <p role="status" className="personal-hint">{reportStatus}</p>}
    </section>
  );
}
