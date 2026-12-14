import { loadPlan, dayInZone } from "@/modules/planner/plan";
import Link from "next/link";
import { locale, workspace } from "@/modules/identity/session";
import {
  loadRoomLeaderboard,
  loadRoomSnapshot,
  loadRoomWeeklyResults,
} from "@/modules/rooms/server";
import { RoomView } from "@/modules/rooms/room-view";
import { uuid } from "@/shared/api";
import { words } from "@/shared/locale";

export default async function RoomDetailPage({
  params,
}: PageProps<"/rooms/[roomId]">) {
  const [{ db, profile }, lang, { roomId }] = await Promise.all([
    workspace(),
    locale(),
    params,
  ]);
  const t = (ar: string, en: string) => words(lang, ar, en);

  if (!uuid(roomId)) {
    return (
      <section className="panel">
        <h1>{t("الغرفة غير متاحة", "Room unavailable")}</h1>
        <p className="intro">
          {t(
            "هذه الغرفة غير موجودة أو لا تملك صلاحية الانضمام إليها.",
            "This private study room does not exist or you do not have access.",
          )}
        </p>
        <Link className="secondary" href="/rooms">
          {t("العودة إلى الغرف", "Back to My rooms")}
        </Link>
      </section>
    );
  }

  const [snapshot, initialLeaderboard, initialResults] = await Promise.all([
    loadRoomSnapshot(db, roomId),
    loadRoomLeaderboard(db, roomId, "day"),
    loadRoomWeeklyResults(db, roomId, 12),
  ]);
  if (!snapshot) {
    return (
      <section className="panel">
        <h1>{t("الغرفة غير متاحة", "Room unavailable")}</h1>
        <p className="intro">
          {t(
            "اطلب الانضمام من قائمة الغرف أو استخدم دعوة سارية.",
            "Request access from the room directory or use a valid invite.",
          )}
        </p>
        <Link className="secondary" href="/rooms">
          {t("العودة إلى الغرف", "Back to My rooms")}
        </Link>
      </section>
    );
  }

  const myTasks = await loadPlan(db, profile.id, dayInZone(profile.timezone));
  return (
    <RoomView
      tasks={myTasks
        .filter((x) => x.state === "open")
        .map(({ id, title }) => ({ id, title }))}
      initialSnapshot={snapshot}
      initialLeaderboard={initialLeaderboard}
      initialResults={initialResults ?? []}
      currentUserId={profile.id}
      lang={lang}
    />
  );
}
