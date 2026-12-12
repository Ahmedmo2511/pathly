import { endpoint, Failure } from "@/shared/api";
import {
  MAX_AVATAR_BYTES,
  validateAndSanitizeAvatar,
} from "@/modules/identity/avatar";

export const POST = (request: Request) =>
  endpoint(request, async ({ db }) => {
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.includes("multipart/form-data")) {
      throw new Failure(415, "unsupported_media_type", "Upload an image file.");
    }

    const form = await request.formData();
    const file = form.get("avatar");
    if (!(file instanceof File)) {
      throw new Failure(422, "invalid_input", "Choose an image file to upload.");
    }
    if (file.size > MAX_AVATAR_BYTES) {
      throw new Failure(
        413,
        "payload_too_large",
        "Avatar image exceeds the 2 MB limit.",
      );
    }

    const raw = new Uint8Array(await file.arrayBuffer());
    const result = validateAndSanitizeAvatar(raw);
    if (!result.ok) {
      throw new Failure(
        result.status,
        result.status === 413
          ? "payload_too_large"
          : result.status === 415
            ? "unsupported_media_type"
            : "invalid_input",
        result.reason,
      );
    }

    const base64 = Buffer.from(result.sanitized).toString("base64");
    const { data, error } = await db.rpc("set_my_avatar", {
      p_mime_type: result.mimeType,
      p_byte_size: result.sanitized.byteLength,
      p_data_base64: base64,
    });
    if (error) throw error;
    return data;
  });

export const DELETE = (request: Request) =>
  endpoint(request, async ({ db }) => {
    const { data, error } = await db.rpc("delete_my_avatar");
    if (error) throw error;
    return data;
  });
