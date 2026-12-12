import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/infrastructure/supabase/database.types";

export type ValidationIssue = {
  code: string;
  message: string;
  nodeId?: string;
  moduleId?: string;
  skillSlug?: string;
  field?: string;
};

export type ValidationResult = {
  valid: boolean;
  errors: ValidationIssue[];
};

export type StudioReleaseSummary = {
  id: string;
  track_id: string;
  version: number;
  state: string;
  revision: number;
  source_release_id: string | null;
  summary_en: string;
  summary_ar: string;
  created_by: string | null;
  submitted_by: string | null;
  submitted_at: string | null;
  published_by: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
};

export type StudioTrackOverview = {
  id: string;
  slug: string;
  title: string;
  title_en: string;
  description: string;
  description_en: string;
  current_release_id: string | null;
  releases: StudioReleaseSummary[];
};

export type StudioAuditEntry = {
  id: string;
  actor_id: string | null;
  track_id: string | null;
  release_id: string | null;
  action: string;
  metadata: unknown;
  created_at: string;
};

export type DraftModule = {
  id: string;
  slug: string;
  title_en: string;
  title_ar: string;
  summary_en: string;
  summary_ar: string;
  sort_order: number;
};

export type DraftResource = {
  youtube_id: string;
  title: string;
  channel_name: string;
  language: "ar" | "en";
  role: "primary" | "alternate";
  source_url: string;
  state: string;
  link_verified_at: string | null;
  reviewed_at: string | null;
  sort_order: number;
};

export type DraftNode = {
  id: string;
  skill_id: string;
  slug: string;
  module_slug: string;
  required: boolean;
  pos_x: number;
  pos_y: number;
  sort_order: number;
  title_en: string;
  title_ar: string;
  description_en: string;
  description_ar: string;
  outcome_en: string;
  outcome_ar: string;
  exercise_en: string;
  exercise_ar: string;
  answer_check_en: string;
  answer_check_ar: string;
  is_capstone: boolean;
  dataset_downloadable: boolean;
  resources: DraftResource[];
};

export type DraftEdge = {
  id: string;
  source_slug: string;
  target_slug: string;
};

export type DraftBundle = {
  track: {
    id: string;
    slug: string;
    title: string;
    title_en: string;
    description: string;
    description_en: string;
    current_release_id: string | null;
  };
  release: StudioReleaseSummary;
  modules: DraftModule[];
  nodes: DraftNode[];
  edges: DraftEdge[];
  validation: ValidationResult;
};

export async function loadStudioOverview(db: SupabaseClient<Database>): Promise<{
  tracks: StudioTrackOverview[];
  audit: StudioAuditEntry[];
}> {
  const [tracksRes, releasesRes, auditRes] = await Promise.all([
    db
      .from("tracks")
      .select(
        "id,slug,title,title_en,description,description_en,current_release_id",
      )
      .order("slug"),
    db
      .from("roadmap_releases")
      .select(
        "id,track_id,version,state,revision,source_release_id,summary_en,summary_ar,created_by,submitted_by,submitted_at,published_by,published_at,created_at,updated_at",
      )
      .order("version", { ascending: false }),
    db
      .from("editorial_audit")
      .select("id,actor_id,track_id,release_id,action,metadata,created_at")
      .order("created_at", { ascending: false })
      .limit(25),
  ]);

  for (const res of [tracksRes, releasesRes, auditRes]) {
    if (res.error) throw res.error;
  }

  const byTrack = new Map<string, StudioReleaseSummary[]>();
  for (const rel of releasesRes.data!) {
    const list = byTrack.get(rel.track_id) ?? [];
    list.push(rel);
    byTrack.set(rel.track_id, list);
  }

  return {
    tracks: tracksRes.data!.map((t) => ({
      ...t,
      releases: byTrack.get(t.id) ?? [],
    })),
    audit: auditRes.data!,
  };
}

export async function loadDraftBundle(
  db: SupabaseClient<Database>,
  releaseId: string,
): Promise<DraftBundle | null> {
  const { data: release, error: relErr } = await db
    .from("roadmap_releases")
    .select(
      "id,track_id,version,state,revision,source_release_id,summary_en,summary_ar,created_by,submitted_by,submitted_at,published_by,published_at,created_at,updated_at",
    )
    .eq("id", releaseId)
    .maybeSingle();

  if (relErr) throw relErr;
  if (!release) return null;

  const [trackRes, modsRes, nodesRes, resRes, edgesRes, valRes] =
    await Promise.all([
      db
        .from("tracks")
        .select(
          "id,slug,title,title_en,description,description_en,current_release_id",
        )
        .eq("id", release.track_id)
        .single(),
      db
        .from("release_modules")
        .select("id,slug,title_en,title_ar,summary_en,summary_ar,sort_order")
        .eq("release_id", releaseId)
        .order("sort_order"),
      db
        .from("official_nodes")
        .select(
          "id,skill_id,module_id,required,pos_x,pos_y,sort_order,title_en,title_ar,description_en,description_ar,outcome_en,outcome_ar,exercise_en,exercise_ar,answer_check_en,answer_check_ar,is_capstone,dataset_downloadable,skills!inner(slug)",
        )
        .eq("release_id", releaseId)
        .order("sort_order"),
      db
        .from("official_node_resources")
        .select(
          "node_id,role,label_override,sort_order,resources!inner(youtube_id,title,channel_name,language,state,source_url,link_verified_at,reviewed_at)",
        )
        .eq("release_id", releaseId)
        .order("sort_order"),
      db
        .from("official_edges")
        .select("id,source_id,target_id")
        .eq("release_id", releaseId),
      db.rpc("validate_release", { p_release: releaseId }),
    ]);

  for (const res of [trackRes, modsRes, nodesRes, resRes, edgesRes, valRes]) {
    if (res.error) throw res.error;
  }

  const modSlugById = new Map(modsRes.data!.map((m) => [m.id, m.slug]));
  const slugByNodeId = new Map(
    nodesRes.data!.map((n) => [n.id, n.skills.slug]),
  );

  const resByNode = new Map<string, DraftResource[]>();
  for (const row of resRes.data!) {
    const r = row.resources;
    const list = resByNode.get(row.node_id) ?? [];
    list.push({
      youtube_id: r.youtube_id,
      title: row.label_override?.trim() || r.title,
      channel_name: r.channel_name,
      language: r.language === "en" ? "en" : "ar",
      role: row.role === "alternate" ? "alternate" : "primary",
      source_url:
        r.source_url || `https://www.youtube.com/watch?v=${r.youtube_id}`,
      state: r.state,
      link_verified_at: r.link_verified_at,
      reviewed_at: r.reviewed_at,
      sort_order: row.sort_order,
    });
    resByNode.set(row.node_id, list);
  }

  const nodes: DraftNode[] = nodesRes.data!.map((n) => ({
    id: n.id,
    skill_id: n.skill_id,
    slug: n.skills.slug,
    module_slug: n.module_id ? (modSlugById.get(n.module_id) ?? "") : "",
    required: n.required,
    pos_x: n.pos_x,
    pos_y: n.pos_y,
    sort_order: n.sort_order,
    title_en: n.title_en,
    title_ar: n.title_ar,
    description_en: n.description_en,
    description_ar: n.description_ar,
    outcome_en: n.outcome_en,
    outcome_ar: n.outcome_ar,
    exercise_en: n.exercise_en,
    exercise_ar: n.exercise_ar,
    answer_check_en: n.answer_check_en,
    answer_check_ar: n.answer_check_ar,
    is_capstone: n.is_capstone,
    dataset_downloadable: n.dataset_downloadable,
    resources: resByNode.get(n.id) ?? [],
  }));

  const edges: DraftEdge[] = edgesRes.data!.flatMap((e) => {
    const src = slugByNodeId.get(e.source_id);
    const tgt = slugByNodeId.get(e.target_id);
    return src && tgt ? [{ id: e.id, source_slug: src, target_slug: tgt }] : [];
  });

  return {
    track: trackRes.data!,
    release,
    modules: modsRes.data!,
    nodes,
    edges,
    validation: valRes.data as ValidationResult,
  };
}
