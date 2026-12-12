const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function parseYouTubeUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (YT_ID_RE.test(trimmed)) return trimmed;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();

  if (host === "youtu.be") {
    const id = url.pathname.replace(/^\/+/, "").split("/")[0] ?? "";
    return YT_ID_RE.test(id) ? id : null;
  }

  if (
    host === "youtube.com" ||
    host === "www.youtube.com" ||
    host === "m.youtube.com"
  ) {
    if (url.pathname === "/watch") {
      const id = url.searchParams.get("v") ?? "";
      return YT_ID_RE.test(id) ? id : null;
    }
    const parts = url.pathname.split("/").filter(Boolean);
    if (
      parts.length >= 2 &&
      (parts[0] === "embed" || parts[0] === "shorts") &&
      YT_ID_RE.test(parts[1])
    ) {
      return parts[1];
    }
  }

  return null;
}

export function hasCycle(
  nodeIds: string[],
  edges: { source_id: string; target_id: string }[],
): boolean {
  const known = new Set(nodeIds);
  const indegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  for (const id of nodeIds) {
    indegree.set(id, 0);
    adj.set(id, []);
  }

  const seenEdges = new Set<string>();
  for (const edge of edges) {
    if (!known.has(edge.source_id) || !known.has(edge.target_id)) continue;
    if (edge.source_id === edge.target_id) return true;
    const key = edge.source_id + "->" + edge.target_id;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);
    adj.get(edge.source_id)!.push(edge.target_id);
    indegree.set(edge.target_id, (indegree.get(edge.target_id) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const [id, deg] of indegree.entries()) {
    if (deg === 0) queue.push(id);
  }

  let visited = 0;
  while (queue.length > 0) {
    const cur = queue.shift()!;
    visited += 1;
    for (const next of adj.get(cur) ?? []) {
      const deg = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, deg);
      if (deg === 0) queue.push(next);
    }
  }

  return visited !== nodeIds.length;
}

export function autoLayoutNodes(
  nodes: { id: string; sort_order: number }[],
  edges: { source_id: string; target_id: string }[],
): Record<string, { x: number; y: number }> {
  const sorted = [...nodes].sort((a, b) => a.sort_order - b.sort_order);
  const ids = sorted.map((n) => n.id);
  const known = new Set(ids);

  if (hasCycle(ids, edges)) {
    const out: Record<string, { x: number; y: number }> = {};
    sorted.forEach((n, i) => {
      out[n.id] = { x: i * 240, y: 100 };
    });
    return out;
  }

  const parents = new Map<string, string[]>();
  for (const id of ids) parents.set(id, []);
  for (const e of edges) {
    if (known.has(e.source_id) && known.has(e.target_id)) {
      parents.get(e.target_id)!.push(e.source_id);
    }
  }

  const depth = new Map<string, number>();
  function getDepth(id: string): number {
    const existing = depth.get(id);
    if (existing !== undefined) return existing;
    const ps = parents.get(id) ?? [];
    const d = ps.length === 0 ? 0 : Math.max(...ps.map(getDepth)) + 1;
    depth.set(id, d);
    return d;
  }

  const layers = new Map<number, string[]>();
  for (const n of sorted) {
    const d = getDepth(n.id);
    const bucket = layers.get(d) ?? [];
    bucket.push(n.id);
    layers.set(d, bucket);
  }

  const positions: Record<string, { x: number; y: number }> = {};
  for (const [d, bucket] of layers.entries()) {
    const offset = ((bucket.length - 1) * 120) / 2;
    bucket.forEach((id, idx) => {
      positions[id] = {
        x: d * 240,
        y: Math.round(100 + idx * 120 - offset),
      };
    });
  }

  return positions;
}
