"use server";
import { identity } from "@/modules/identity/session";

export async function directory(room?: string) {
  const session = await identity();
  if (!session) return null;
  const { data, error } = await session.db.rpc(
    "room_directory",
    room ? { p_room: room } : {},
  );
  return error ? null : data;
}
export async function applyToRoom(
  room: string,
  action: string,
  target?: string,
  version?: number,
) {
  const session = await identity();
  if (!session) return "error";
  const { data, error } = await session.db.rpc("room_application", {
    p_room: room,
    p_action: action,
    p_target: target,
    p_version: version,
  });
  return error ? "error" : data;
}
