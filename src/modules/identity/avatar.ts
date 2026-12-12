export const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB
export const MIN_AVATAR_DIM = 16;
export const MAX_AVATAR_DIM = 4096;

export type AvatarMime = "image/jpeg" | "image/png" | "image/webp";

export type AvatarValidationResult =
  | {
      ok: true;
      mimeType: AvatarMime;
      sanitized: Uint8Array;
      width: number;
      height: number;
    }
  | {
      ok: false;
      status: 413 | 415 | 422;
      reason: string;
    };

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// Safe PNG chunks to retain (strips tEXt, zTXt, iTXt, eXIf, tIME metadata)
const SAFE_PNG_CHUNKS = new Set([
  "IHDR",
  "PLTE",
  "IDAT",
  "IEND",
  "tRNS",
  "gAMA",
  "cHRM",
  "sRGB",
  "pHYs",
]);

function readU32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0
  );
}

function readU16BE(buf: Uint8Array, offset: number): number {
  return (buf[offset] << 8) | buf[offset + 1];
}

function readU16LE(buf: Uint8Array, offset: number): number {
  return buf[offset] | (buf[offset + 1] << 8);
}

function ascii(buf: Uint8Array, start: number, len: number): string {
  let out = "";
  for (let i = 0; i < len; i++) {
    out += String.fromCharCode(buf[start + i]);
  }
  return out;
}

function validDims(w: number, h: number): boolean {
  return (
    w >= MIN_AVATAR_DIM &&
    h >= MIN_AVATAR_DIM &&
    w <= MAX_AVATAR_DIM &&
    h <= MAX_AVATAR_DIM
  );
}

function sanitizePng(bytes: Uint8Array): AvatarValidationResult {
  if (bytes.length < 33) {
    return { ok: false, status: 415, reason: "Malformed PNG image." };
  }
  const kept: Uint8Array[] = [bytes.slice(0, 8)];
  let pos = 8;
  let width = 0;
  let height = 0;
  let sawIend = false;

  while (pos + 12 <= bytes.length) {
    const length = readU32BE(bytes, pos);
    const type = ascii(bytes, pos + 4, 4);
    const chunkEnd = pos + 12 + length;
    if (chunkEnd > bytes.length) {
      return { ok: false, status: 415, reason: "Truncated PNG chunk." };
    }
    if (type === "IHDR") {
      if (length !== 13) {
        return { ok: false, status: 415, reason: "Invalid PNG header." };
      }
      width = readU32BE(bytes, pos + 8);
      height = readU32BE(bytes, pos + 12);
    }
    if (SAFE_PNG_CHUNKS.has(type)) {
      kept.push(bytes.slice(pos, chunkEnd));
    }
    pos = chunkEnd;
    if (type === "IEND") {
      sawIend = true;
      break;
    }
  }

  if (!sawIend || !validDims(width, height)) {
    return {
      ok: false,
      status: 422,
      reason: "PNG image must be valid and between 16x16 and 4096x4096 pixels.",
    };
  }

  const totalLen = kept.reduce((acc, c) => acc + c.length, 0);
  const sanitized = new Uint8Array(totalLen);
  let offset = 0;
  for (const part of kept) {
    sanitized.set(part, offset);
    offset += part.length;
  }

  return { ok: true, mimeType: "image/png", sanitized, width, height };
}

function sanitizeJpeg(bytes: Uint8Array): AvatarValidationResult {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return { ok: false, status: 415, reason: "Malformed JPEG image." };
  }

  const kept: Uint8Array[] = [new Uint8Array([0xff, 0xd8])];
  let pos = 2;
  let width = 0;
  let height = 0;
  let sawSos = false;

  while (pos + 1 < bytes.length) {
    if (bytes[pos] !== 0xff) {
      return { ok: false, status: 415, reason: "Invalid JPEG marker stream." };
    }
    while (pos < bytes.length && bytes[pos] === 0xff) pos++;
    if (pos >= bytes.length) break;
    const marker = bytes[pos++];

    if (marker === 0xd9) {
      // EOI
      kept.push(new Uint8Array([0xff, 0xd9]));
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      kept.push(new Uint8Array([0xff, marker]));
      continue;
    }

    if (pos + 2 > bytes.length) {
      return { ok: false, status: 415, reason: "Truncated JPEG segment." };
    }
    const segLen = readU16BE(bytes, pos);
    if (segLen < 2 || pos + segLen > bytes.length) {
      return { ok: false, status: 415, reason: "Invalid JPEG segment length." };
    }

    // Parse SOF0..SOF3 / SOF5..SOF7 / SOF9..SOF11 / SOF13..SOF15 for dimensions
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && segLen >= 7) {
      height = readU16BE(bytes, pos + 3);
      width = readU16BE(bytes, pos + 5);
    }

    // Strip EXIF/XMP/IPTC/ICC metadata (APP1..APP15) and COM (0xFE); keep JFIF APP0 (0xE0)
    const isMetadata =
      (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;

    if (marker === 0xda) {
      // SOS: keep header + entropy-coded image data through end of stream
      sawSos = true;
      kept.push(new Uint8Array([0xff, marker]));
      kept.push(bytes.slice(pos));
      break;
    }

    if (!isMetadata) {
      kept.push(new Uint8Array([0xff, marker]));
      kept.push(bytes.slice(pos, pos + segLen));
    }

    pos += segLen;
  }

  if (!sawSos || !validDims(width, height)) {
    return {
      ok: false,
      status: 422,
      reason: "JPEG image must be valid and between 16x16 and 4096x4096 pixels.",
    };
  }

  const totalLen = kept.reduce((acc, c) => acc + c.length, 0);
  const sanitized = new Uint8Array(totalLen);
  let offset = 0;
  for (const part of kept) {
    sanitized.set(part, offset);
    offset += part.length;
  }

  return { ok: true, mimeType: "image/jpeg", sanitized, width, height };
}

function sanitizeWebp(bytes: Uint8Array): AvatarValidationResult {
  if (
    bytes.length < 30 ||
    ascii(bytes, 0, 4) !== "RIFF" ||
    ascii(bytes, 8, 4) !== "WEBP"
  ) {
    return { ok: false, status: 415, reason: "Malformed WebP image." };
  }

  const chunk = ascii(bytes, 12, 4);
  let width = 0;
  let height = 0;

  if (chunk === "VP8 " && bytes.length >= 30) {
    width = readU16LE(bytes, 26) & 0x3fff;
    height = readU16LE(bytes, 28) & 0x3fff;
  } else if (chunk === "VP8L" && bytes.length >= 25) {
    const bits =
      bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
    width = (bits & 0x3fff) + 1;
    height = ((bits >> 14) & 0x3fff) + 1;
  } else if (chunk === "VP8X" && bytes.length >= 30) {
    width = (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)) + 1;
    height = (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) + 1;
  } else {
    return { ok: false, status: 415, reason: "Unsupported WebP variant." };
  }

  if (!validDims(width, height)) {
    return {
      ok: false,
      status: 422,
      reason: "WebP image must be between 16x16 and 4096x4096 pixels.",
    };
  }

  // Strip EXIF/XMP chunks if present in extended WebP containers
  const keptChunks: Uint8Array[] = [];
  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const fourcc = ascii(bytes, pos, 4);
    const size =
      (bytes[pos + 4] |
        (bytes[pos + 5] << 8) |
        (bytes[pos + 6] << 16) |
        (bytes[pos + 7] << 24)) >>>
      0;
    const paddedSize = size + (size % 2);
    const end = pos + 8 + paddedSize;
    if (end > bytes.length) {
      return { ok: false, status: 415, reason: "Truncated WebP chunk." };
    }
    if (fourcc !== "EXIF" && fourcc !== "XMP ") {
      keptChunks.push(bytes.slice(pos, end));
    }
    pos = end;
  }

  const payloadLen = 4 + keptChunks.reduce((acc, c) => acc + c.length, 0);
  const sanitized = new Uint8Array(8 + payloadLen);
  sanitized.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  sanitized[4] = payloadLen & 0xff;
  sanitized[5] = (payloadLen >> 8) & 0xff;
  sanitized[6] = (payloadLen >> 16) & 0xff;
  sanitized[7] = (payloadLen >> 24) & 0xff;
  sanitized.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  let offset = 12;
  for (const part of keptChunks) {
    sanitized.set(part, offset);
    offset += part.length;
  }

  return { ok: true, mimeType: "image/webp", sanitized, width, height };
}

/**
 * Validates raw uploaded avatar bytes against JPEG/PNG/WebP magic bytes,
 * enforces the 2 MB size cap and safe dimensions, and strips EXIF/metadata.
 */
export function validateAndSanitizeAvatar(
  bytes: Uint8Array,
): AvatarValidationResult {
  if (bytes.length === 0) {
    return { ok: false, status: 422, reason: "Empty file." };
  }
  if (bytes.length > MAX_AVATAR_BYTES) {
    return {
      ok: false,
      status: 413,
      reason: "Avatar image exceeds the 2 MB limit.",
    };
  }

  const isPng =
    bytes.length >= 8 && PNG_SIG.every((b, idx) => bytes[idx] === b);
  if (isPng) return sanitizePng(bytes);

  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
  if (isJpeg) return sanitizeJpeg(bytes);

  const isWebp =
    bytes.length >= 12 &&
    ascii(bytes, 0, 4) === "RIFF" &&
    ascii(bytes, 8, 4) === "WEBP";
  if (isWebp) return sanitizeWebp(bytes);

  return {
    ok: false,
    status: 415,
    reason: "Only JPEG, PNG, and WebP images are supported.",
  };
}
