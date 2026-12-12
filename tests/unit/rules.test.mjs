import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, groupTasks } from "../../src/modules/planner/rules.ts";
import {
  elapsedSeconds,
  formatClock,
  FREE_CAP_SECONDS,
  guestElapsedSeconds,
  guestRemainingSeconds,
  isGuestTimerFinished,
  parseGuestTimer,
  pauseGuestTimer,
  remainingSeconds,
  resumeGuestTimer,
  startGuestTimer,
  streak,
} from "../../src/modules/focus/rules.ts";
import {
  autoLayoutNodes,
  hasCycle,
  parseYouTubeUrl,
} from "../../src/modules/learning/rules.ts";
import { computePersonalProgress } from "../../src/modules/learning/personal-rules.ts";
import {
  extractInviteToken,
  formatInitials,
  rankStandings,
  weekStartIso,
} from "../../src/modules/rooms/rules.ts";
import { extractBuddyInviteToken } from "../../src/modules/buddies/rules.ts";
import {
  dailyPlanCompletion,
  goalForDate,
  heatmapIntensity,
  streakWithGoalHistory,
  sumPeriodSeconds,
} from "../../src/modules/analytics/rules.ts";
import {
  MAX_AVATAR_BYTES,
  validateAndSanitizeAvatar,
} from "../../src/modules/identity/avatar.ts";
import { safeNextPath } from "../../src/modules/identity/rules.ts";

test("addDays handles leap days, month boundaries, and year rollovers", () => {
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addDays("2028-02-29", 1), "2028-03-01");
  assert.equal(addDays("2026-02-28", 1), "2026-03-01");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-01-01", -1), "2025-12-31");
});

test("groupTasks buckets and sorts overdue, today, and upcoming tasks", () => {
  const make = (id, due_date, sort_order, state = "open") => ({
    id,
    title: id,
    due_date,
    state,
    priority: 0,
    estimate_seconds: null,
    sort_order,
    skill_id: null,
    revision: 1,
  });

  const grouped = groupTasks(
    [
      make("u2", "2026-12-10", 2048),
      make("u1", "2026-12-09", 1024),
      make("t2", "2026-12-08", 2048, "completed"),
      make("t1", "2026-12-08", 1024),
      make("o_done", "2026-12-07", 1024, "completed"),
      make("o2", "2026-12-07", 2048),
      make("o1", "2026-12-06", 3072),
    ],
    "2026-12-08",
  );

  assert.deepEqual(
    grouped.overdue.map((t) => t.id),
    ["o1", "o2"],
  );
  assert.deepEqual(
    grouped.today.map((t) => t.id),
    ["t1", "t2"],
  );
  assert.deepEqual(
    grouped.upcoming.map((t) => t.id),
    ["u1", "u2"],
  );
});

test("streak counts consecutive days meeting goal and preserves streak while today is open", () => {
  const days = [
    { local_date: "2026-12-04", focus_seconds: 1600 },
    { local_date: "2026-12-05", focus_seconds: 1200 }, // gap
    { local_date: "2026-12-06", focus_seconds: 1500 },
    { local_date: "2026-12-07", focus_seconds: 1800 },
    { local_date: "2026-12-08", focus_seconds: 300 }, // today unmet
  ];
  assert.equal(streak(days, "2026-12-08"), 2);

  const todayMet = [
    ...days.slice(0, 4),
    { local_date: "2026-12-08", focus_seconds: 1500 },
  ];
  assert.equal(streak(todayMet, "2026-12-08"), 3);

  const yesterdayMissed = [
    { local_date: "2026-12-06", focus_seconds: 2000 },
    { local_date: "2026-12-07", focus_seconds: 0 },
    { local_date: "2026-12-08", focus_seconds: 1500 },
  ];
  assert.equal(streak(yesterdayMissed, "2026-12-08"), 1);
  assert.equal(streak([], "2026-12-08"), 0);
});

test("formatClock formats mm:ss and h:mm:ss", () => {
  assert.equal(formatClock(0), "00:00");
  assert.equal(formatClock(65), "01:05");
  assert.equal(formatClock(1500), "25:00");
  assert.equal(formatClock(3661), "1:01:01");
  assert.equal(formatClock(-5), "00:00");
});

test("elapsedSeconds and remainingSeconds clamp to session limit and freeze when paused", () => {
  const base = {
    id: "s1",
    state: "active",
    mode: "countdown",
    targetSeconds: 1500,
    taskId: null,
    taskTitle: null,
    skillId: null,
    skillTitle: null,
    revision: 1,
    startedAt: "2026-12-08T08:00:00Z",
    endedAt: null,
    leaseUntil: "2026-12-08T08:01:30Z",
    serverNow: "2026-12-08T08:20:00Z",
    deadline: "2026-12-08T08:25:00Z",
    focusedSeconds: 1200,
  };

  assert.equal(elapsedSeconds(base, 1000, 11500), 1210);
  assert.equal(remainingSeconds(base, 1000, 11500), 290);
  assert.equal(elapsedSeconds(base, 1000, 600000), 1500);
  assert.equal(remainingSeconds(base, 1000, 600000), 0);

  const paused = { ...base, state: "paused" };
  assert.equal(elapsedSeconds(paused, 1000, 600000), 1200);

  const free = {
    ...base,
    mode: "free",
    targetSeconds: null,
    focusedSeconds: 14395,
  };
  assert.equal(elapsedSeconds(free, 1000, 20000), FREE_CAP_SECONDS);
});

test("guest timer supports start, pause, resume, deadline completion, and safe parsing", () => {
  const timer = startGuestTimer("countdown", 1500, "  SQL tables  ", 1000);
  assert.equal(timer.label, "SQL tables");
  assert.equal(timer.deadlineMs, 1501000);
  assert.equal(guestRemainingSeconds(timer, 1000), 1500);
  assert.equal(guestElapsedSeconds(timer, 61000), 60);
  assert.equal(guestRemainingSeconds(timer, 61000), 1440);
  assert.equal(isGuestTimerFinished(timer, 1500999), false);
  assert.equal(isGuestTimerFinished(timer, 1501000), true);

  const paused = pauseGuestTimer(timer, 61000);
  assert.equal(paused.state, "paused");
  assert.equal(paused.deadlineMs, null);
  assert.equal(guestElapsedSeconds(paused, 200000), 60);
  assert.equal(isGuestTimerFinished(paused, 9999999), false);

  const resumed = resumeGuestTimer(paused, 200000);
  assert.ok(resumed);
  assert.equal(resumed.state, "active");
  assert.equal(resumed.deadlineMs, 200000 + 1440000);
  assert.equal(guestRemainingSeconds(resumed, 210000), 1430);

  const finished = pauseGuestTimer(timer, 1501000);
  assert.equal(resumeGuestTimer(finished, 1600000), null);

  const roundTrip = parseGuestTimer(JSON.stringify(resumed));
  assert.deepEqual(roundTrip, resumed);
  assert.equal(parseGuestTimer("not json"), null);
  assert.equal(
    parseGuestTimer(JSON.stringify({ ...resumed, mode: "invalid" })),
    null,
  );
  assert.equal(
    parseGuestTimer(JSON.stringify({ ...resumed, targetSeconds: 10 })),
    null,
  );
});

test("parseYouTubeUrl accepts allowlisted YouTube URLs/IDs and rejects unsafe inputs", () => {
  assert.equal(parseYouTubeUrl("7F_4DYQG6LM"), "7F_4DYQG6LM");
  assert.equal(
    parseYouTubeUrl("https://www.youtube.com/watch?v=7F_4DYQG6LM&t=42s"),
    "7F_4DYQG6LM",
  );
  assert.equal(
    parseYouTubeUrl("https://m.youtube.com/watch?v=JCjGtiKCYO4"),
    "JCjGtiKCYO4",
  );
  assert.equal(
    parseYouTubeUrl("https://youtu.be/vYkNQmwGTpQ?si=abc"),
    "vYkNQmwGTpQ",
  );
  assert.equal(
    parseYouTubeUrl("https://www.youtube.com/embed/6TFJs9uzEjI"),
    "6TFJs9uzEjI",
  );
  assert.equal(parseYouTubeUrl("<iframe src='x'></iframe>"), null);
  assert.equal(parseYouTubeUrl("https://evil.example/watch?v=7F_4DYQG6LM"), null);
  assert.equal(parseYouTubeUrl("javascript:alert(1)"), null);
  assert.equal(parseYouTubeUrl("short"), null);
});

test("hasCycle and autoLayoutNodes handle valid DAGs and cycles cleanly", () => {
  assert.equal(
    hasCycle(
      ["a", "b", "c"],
      [
        { source_id: "a", target_id: "b" },
        { source_id: "b", target_id: "c" },
      ],
    ),
    false,
  );
  assert.equal(
    hasCycle(
      ["a", "b"],
      [
        { source_id: "a", target_id: "b" },
        { source_id: "b", target_id: "a" },
      ],
    ),
    true,
  );
  assert.equal(
    hasCycle(["a"], [{ source_id: "a", target_id: "a" }]),
    true,
  );

  const layout = autoLayoutNodes(
    [
      { id: "a", sort_order: 1 },
      { id: "b", sort_order: 2 },
      { id: "c", sort_order: 3 },
      { id: "d", sort_order: 4 },
    ],
    [
      { source_id: "a", target_id: "b" },
      { source_id: "a", target_id: "c" },
      { source_id: "b", target_id: "d" },
      { source_id: "c", target_id: "d" },
    ],
  );
  assert.ok(layout.a.x < layout.b.x);
  assert.equal(layout.b.x, layout.c.x);
  assert.ok(layout.b.x < layout.d.x);
});

test("computePersonalProgress counts visible required distinct canonical skills and custom steps", () => {
  assert.deepEqual(computePersonalProgress([]), {
    completed: 0,
    total: 0,
    percent: 0,
  });

  const summary = computePersonalProgress([
    {
      id: "n1",
      skillId: "s1",
      isCustom: false,
      required: true,
      hidden: false,
      state: "completed",
    },
    {
      id: "n1-dup",
      skillId: "s1",
      isCustom: false,
      required: true,
      hidden: false,
      state: "completed",
    },
    {
      id: "n2-hidden",
      skillId: "s2",
      isCustom: false,
      required: true,
      hidden: true,
      state: "completed",
    },
    {
      id: "n3-opt",
      skillId: null,
      isCustom: true,
      required: false,
      hidden: false,
      state: "completed",
    },
    {
      id: "n4-custom",
      skillId: null,
      isCustom: true,
      required: true,
      hidden: false,
      state: "not_started",
    },
  ]);

  assert.deepEqual(summary, {
    completed: 1,
    total: 2,
    percent: 50,
  });
});

test("extractInviteToken and formatInitials handle URLs, raw tokens, and RTL/LTR names", () => {
  assert.equal(
    extractInviteToken("AbCdEfGhIjKlMnOpQrStUvWxYz12"),
    "AbCdEfGhIjKlMnOpQrStUvWxYz12",
  );
  assert.equal(
    extractInviteToken("https://pathly.local/rooms?invite=AbCdEfGhIjKlMnOpQrStUvWxYz12"),
    "AbCdEfGhIjKlMnOpQrStUvWxYz12",
  );
  assert.equal(
    extractInviteToken("/rooms?invite=AbCdEfGhIjKlMnOpQrStUvWxYz12"),
    "AbCdEfGhIjKlMnOpQrStUvWxYz12",
  );
  assert.equal(extractInviteToken("too-short"), null);
  assert.equal(extractInviteToken("javascript:alert(1)"), null);

  assert.equal(formatInitials("Alice Smith"), "AS");
  assert.equal(formatInitials("SQL Study Club"), "SC");
  assert.equal(formatInitials("سارة"), "سا");
});


test("rankStandings applies competition ranking (1, 1, 3), deterministic userId ties, and unranked zero-time", () => {
  const ranked = rankStandings([
    { userId: "u-zero", displayName: "Zero", focusSeconds: 0 },
    { userId: "u-b", displayName: "Beta", focusSeconds: 3600 },
    { userId: "u-a", displayName: "Alpha", focusSeconds: 3600 },
    { userId: "u-c", displayName: "Gamma", focusSeconds: 1800 },
    { userId: "u-d", displayName: "Delta", focusSeconds: 900 },
  ]);

  assert.deepEqual(
    ranked.map((r) => [r.userId, r.rank, r.focusSeconds]),
    [
      ["u-a", 1, 3600],
      ["u-b", 1, 3600],
      ["u-c", 3, 1800],
      ["u-d", 4, 900],
      ["u-zero", null, 0],
    ],
  );
});

test("weekStartIso resolves Monday-based and Sunday-based week boundaries across month rollovers", () => {
  assert.equal(weekStartIso("2026-12-11", 1), "2026-12-07"); // Friday -> Monday
  assert.equal(weekStartIso("2026-12-07", 1), "2026-12-07"); // Monday -> Monday
  assert.equal(weekStartIso("2026-12-06", 1), "2026-11-30"); // Sunday -> prior Monday across month
  assert.equal(weekStartIso("2026-12-06", 0), "2026-12-06"); // Sunday with Sunday start
});

test("extractBuddyInviteToken accepts raw tokens and invite URLs and rejects invalid values", () => {
  const token = "BuddyToken_AbCdEf0123456789";
  assert.equal(extractBuddyInviteToken(token), token);
  assert.equal(
    extractBuddyInviteToken(`https://pathly.app/buddies?invite=${token}`),
    token,
  );
  assert.equal(extractBuddyInviteToken("short"), null);
  assert.equal(extractBuddyInviteToken("https://pathly.app/buddies"), null);
});

test("effective-dated goal history preserves historical streak thresholds when today's goal changes", () => {
  const history = [
    { effective_date: "2026-12-01", goal_seconds: 1500 },
    { effective_date: "2026-12-11", goal_seconds: 3600 }, // raised today to 60m
  ];
  assert.equal(goalForDate("2026-12-09", history), 1500);
  assert.equal(goalForDate("2026-12-11", history), 3600);

  const days = [
    { local_date: "2026-12-09", focus_seconds: 1800 }, // >= 1500 (met historical goal)
    { local_date: "2026-12-10", focus_seconds: 2000 }, // >= 1500 (met historical goal)
    { local_date: "2026-12-11", focus_seconds: 1800 }, // < 3600 (today open, not yet met)
  ];
  assert.equal(streakWithGoalHistory(days, "2026-12-11", history), 2);

  const todayMet = [
    ...days.slice(0, 2),
    { local_date: "2026-12-11", focus_seconds: 3600 },
  ];
  assert.equal(streakWithGoalHistory(todayMet, "2026-12-11", history), 3);
});

test("dailyPlanCompletion, heatmapIntensity, and sumPeriodSeconds follow Section 15 rules", () => {
  // Zero scheduled tasks = null ("no plan"), NEVER 100%
  assert.equal(dailyPlanCompletion(0, 0), null);
  assert.equal(dailyPlanCompletion(2, 4), 50);
  assert.equal(dailyPlanCompletion(3, 3), 100);

  assert.equal(heatmapIntensity(0, 1500), 0);
  assert.equal(heatmapIntensity(600, 1500), 1);
  assert.equal(heatmapIntensity(1000, 1500), 2);
  assert.equal(heatmapIntensity(1500, 1500), 3);
  assert.equal(heatmapIntensity(3000, 1500), 4);

  const total = sumPeriodSeconds(
    [
      { local_date: "2026-12-05", focus_seconds: 90 },
      { local_date: "2026-12-06", focus_seconds: 90 },
      { local_date: "2026-12-07", focus_seconds: 300 },
    ],
    "2026-12-05",
    "2026-12-06",
  );
  // 90 + 90 = 180s (3m), not floor(90/60)+floor(90/60)=2m
  assert.equal(total, 180);
});


function makePngChunk(type, data) {
  const buf = new Uint8Array(12 + data.length);
  const len = data.length;
  buf[0] = (len >>> 24) & 0xff;
  buf[1] = (len >>> 16) & 0xff;
  buf[2] = (len >>> 8) & 0xff;
  buf[3] = len & 0xff;
  for (let i = 0; i < 4; i++) buf[4 + i] = type.charCodeAt(i);
  buf.set(data, 8);
  // 4 trailing CRC bytes (zeroed for structural parser test)
  return buf;
}

function makeTestPng(width, height, withTextChunk = false) {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = new Uint8Array(13);
  ihdrData[0] = (width >>> 24) & 0xff;
  ihdrData[1] = (width >>> 16) & 0xff;
  ihdrData[2] = (width >>> 8) & 0xff;
  ihdrData[3] = width & 0xff;
  ihdrData[4] = (height >>> 24) & 0xff;
  ihdrData[5] = (height >>> 16) & 0xff;
  ihdrData[6] = (height >>> 8) & 0xff;
  ihdrData[7] = height & 0xff;
  const parts = [sig, makePngChunk("IHDR", ihdrData)];
  if (withTextChunk) {
    parts.push(
      makePngChunk("tEXt", new TextEncoder().encode("Comment\0SecretEXIF")),
    );
  }
  parts.push(makePngChunk("IDAT", new Uint8Array([1, 2, 3, 4])));
  parts.push(makePngChunk("IEND", new Uint8Array(0)));
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function makeTestJpeg(width, height, withExif = false) {
  const chunks = [new Uint8Array([0xff, 0xd8])]; // SOI
  if (withExif) {
    const exif = new TextEncoder().encode("Exif\0\0GPS_SECRET");
    const seg = new Uint8Array(4 + exif.length);
    seg[0] = 0xff;
    seg[1] = 0xe1; // APP1
    const segLen = 2 + exif.length;
    seg[2] = (segLen >> 8) & 0xff;
    seg[3] = segLen & 0xff;
    seg.set(exif, 4);
    chunks.push(seg);
  }
  // SOF0 marker with dimensions
  const sof = new Uint8Array([
    0xff,
    0xc0,
    0x00,
    0x0b,
    8,
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    1,
    1,
    0x11,
    0,
  ]);
  chunks.push(sof);
  // SOS + minimal payload + EOI
  chunks.push(new Uint8Array([0xff, 0xda, 0x00, 0x04, 0x00, 0x00, 0xaa, 0xff, 0xd9]));
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

test("validateAndSanitizeAvatar strips EXIF/tEXt metadata and rejects SVG, oversized, and tiny images", () => {
  // Valid PNG with tEXt -> accepted and tEXt stripped
  const pngWithMeta = makeTestPng(128, 128, true);
  const pngRes = validateAndSanitizeAvatar(pngWithMeta);
  assert.equal(pngRes.ok, true);
  assert.equal(pngRes.mimeType, "image/png");
  assert.equal(new TextDecoder().decode(pngRes.sanitized).includes("SecretEXIF"), false);

  // Valid JPEG with APP1 EXIF -> accepted and EXIF stripped
  const jpgWithExif = makeTestJpeg(256, 256, true);
  const jpgRes = validateAndSanitizeAvatar(jpgWithExif);
  assert.equal(jpgRes.ok, true);
  assert.equal(jpgRes.mimeType, "image/jpeg");
  assert.equal(new TextDecoder().decode(jpgRes.sanitized).includes("GPS_SECRET"), false);

  // Disguised SVG/HTML rejected with 415
  const svgRes = validateAndSanitizeAvatar(
    new TextEncoder().encode("<svg><script>alert(1)</script></svg>"),
  );
  assert.equal(svgRes.ok, false);
  assert.equal(svgRes.status, 415);

  // Oversized (> 2 MB) rejected with 413
  const bigRes = validateAndSanitizeAvatar(new Uint8Array(MAX_AVATAR_BYTES + 1));
  assert.equal(bigRes.ok, false);
  assert.equal(bigRes.status, 413);

  // Tiny 1x1 PNG rejected with 422
  const tinyRes = validateAndSanitizeAvatar(makeTestPng(1, 1, false));
  assert.equal(tinyRes.ok, false);
  assert.equal(tinyRes.status, 422);
});


test("safeNextPath allows safe relative paths and blocks open-redirect vectors", () => {
  assert.equal(safeNextPath("/buddies?invite=abc123"), "/buddies?invite=abc123");
  assert.equal(safeNextPath("/analytics"), "/analytics");
  assert.equal(safeNextPath("//evil.com/phish"), "/");
  assert.equal(safeNextPath("https://evil.com"), "/");
  assert.equal(safeNextPath("/\\evil.com"), "/");
  assert.equal(safeNextPath("/ok\r\nSet-Cookie: bad=1"), "/");
  assert.equal(safeNextPath(undefined), "/");
});
