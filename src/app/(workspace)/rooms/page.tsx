import { locale, optionalWorkspace } from "@/modules/identity/session";
import { extractInviteToken } from "@/modules/rooms/rules";
import {
  hashInviteToken,
  loadMyRooms,
  type InvitePreview,
} from "@/modules/rooms/server";
import { RoomsHome } from "@/modules/rooms/rooms-home";

export default async function RoomsPage({
  searchParams,
}: PageProps<"/rooms">) {
  const [{ db, profile }, lang, query] = await Promise.all([
    optionalWorkspace(),
    locale(),
    searchParams,
  ]);

  const initialInvite =
    typeof query.invite === "string" && query.invite.trim()
      ? query.invite.trim()
      : undefined;

  if (!db || !profile) {
    return (
      <RoomsHome
        authenticated={false}
        initialRooms={[]}
        initialInvite={initialInvite}
        defaultTimezone="UTC"
        lang={lang}
      />
    );
  }

  let initialPreview: InvitePreview | null = null;
  let initialJoinErr = "";
  const roomsPromise = loadMyRooms(db);

  if (initialInvite) {
    const token = extractInviteToken(initialInvite);
    if (!token) {
      initialJoinErr = "Enter a valid room invite link or code.";
    } else {
      const { data, error } = await db.rpc("preview_room_invite", {
        p_token_hash: hashInviteToken(token),
      });
      if (error) {
        initialJoinErr = error.message || "Invite not found or revoked.";
      } else {
        initialPreview = data as unknown as InvitePreview;
      }
    }
  }

  const rooms = await roomsPromise;

  return (
    <RoomsHome
      authenticated
      initialRooms={rooms}
      initialInvite={initialInvite}
      initialPreview={initialPreview}
      initialJoinErr={initialJoinErr}
      defaultTimezone={profile.timezone}
      lang={lang}
    />
  );
}
