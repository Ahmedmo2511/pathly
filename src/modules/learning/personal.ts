import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/infrastructure/supabase/database.types";
import { locale } from "@/modules/identity/session";
import type { Locale } from "@/shared/locale";
import type { ModuleInfo } from "./catalog";
import {
  computePersonalProgress,
  type PersonalProgressSummary,
} from "./personal-rules";

export type PersonalRoadmapSummary = {
  id: string;
  title: string;
  trackId: string;
  trackSlug: string;
  trackTitle: string;
  sourceReleaseId: string;
  sourceVersion: number;
  updatedAt: string;
};

export type PersonalResource = {
  id: string;
  isPersonal: boolean;
  title: string;
  youtube_id: string;
  channel_name: string;
  language: string;
  source_url: string;
  role: "primary" | "alternate";
  link_verified_at: string | null;
  reviewed_at: string | null;
};

export type PersonalNode = {
  id: string;
  originNodeId: string | null;
  skillId: string | null;
  skillSlug: string | null;
  moduleId: string | null;
  isCustom: boolean;
  officialTitle: string;
  titleOverride: string | null;
  title: string;
  officialDescription: string;
  descriptionOverride: string | null;
  description: string;
  outcome: string;
  exercise: string;
  answerCheck: string;
  isCapstone: boolean;
  datasetDownloadable: boolean;
  required: boolean;
  hidden: boolean;
  sortOrder: number;
  x: number;
  y: number;
  state: string;
  resources: PersonalResource[];
  note: string;
};

export type PersonalEdge = {
  id: string;
  source_id: string;
  target_id: string;
};

export type PersonalRoadmap = {
  id: string;
  title: string;
  revision: number;
  sourceReleaseId: string;
  sourceVersion: number;
  trackId: string;
  trackSlug: string;
  trackTitle: string;
  trackDescription: string;
  modules: ModuleInfo[];
  nodes: PersonalNode[];
  edges: PersonalEdge[];
  progress: PersonalProgressSummary;
};

function pickText(lang: Locale, en: string, ar: string, fallback = ""): string {
  if (lang === "en") return en.trim() || ar.trim() || fallback;
  return ar.trim() || en.trim() || fallback;
}

export async function listPersonalRoadmaps(
  db: SupabaseClient<Database>,
  userId: string,
  langOverride?: Locale,
): Promise<PersonalRoadmapSummary[]> {
  const [{ data, error }, activeLang] = await Promise.all([
    db
      .from("personal_roadmaps")
      .select(
        "id,title,track_id,source_release_id,source_version,updated_at,tracks!inner(slug,title,title_en)",
      )
      .eq("owner_id", userId)
      .order("updated_at", { ascending: false }),
    langOverride ? Promise.resolve(langOverride) : locale(),
  ]);
  if (error) throw error;

  return (data ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    trackId: row.track_id,
    trackSlug: row.tracks.slug,
    trackTitle: pickText(activeLang, row.tracks.title_en, row.tracks.title),
    sourceReleaseId: row.source_release_id,
    sourceVersion: row.source_version,
    updatedAt: row.updated_at,
  }));
}

export async function loadPersonalRoadmap(
  db: SupabaseClient<Database>,
  roadmapId: string,
  userId: string,
  langOverride?: Locale,
): Promise<PersonalRoadmap | null> {
  const activeLang = langOverride ?? (await locale());

  const { data: mapRow, error: mapErr } = await db
    .from("personal_roadmaps")
    .select(
      "id,title,revision,track_id,source_release_id,source_version,tracks!inner(id,slug,title,description,title_en,description_en)",
    )
    .eq("id", roadmapId)
    .eq("owner_id", userId)
    .maybeSingle();

  if (mapErr) throw mapErr;
  if (!mapRow) return null;

  const [
    nodesRes,
    edgesRes,
    personalResRes,
    notesRes,
    modulesRes,
    officialNodesRes,
    officialResRes,
    progressRes,
  ] = await Promise.all([
    db
      .from("personal_nodes")
      .select(
        "id,origin_node_id,skill_id,module_id,is_custom,title_override,description_override,required,hidden,sort_order,pos_x,pos_y,custom_state",
      )
      .eq("roadmap_id", mapRow.id)
      .eq("owner_id", userId)
      .order("sort_order"),
    db
      .from("personal_edges")
      .select("id,source_node_id,target_node_id")
      .eq("roadmap_id", mapRow.id)
      .eq("owner_id", userId),
    db
      .from("personal_node_resources")
      .select("id,node_id,title,youtube_id,source_url,channel_name,language,sort_order")
      .eq("roadmap_id", mapRow.id)
      .eq("owner_id", userId)
      .order("sort_order"),
    db
      .from("personal_node_notes")
      .select("node_id,body")
      .eq("roadmap_id", mapRow.id)
      .eq("owner_id", userId),
    db
      .from("release_modules")
      .select("id,slug,title_en,title_ar,summary_en,summary_ar,sort_order")
      .eq("release_id", mapRow.source_release_id)
      .order("sort_order"),
    db
      .from("official_nodes")
      .select(
        "id,skill_id,title_en,title_ar,description_en,description_ar,outcome_en,outcome_ar,exercise_en,exercise_ar,answer_check_en,answer_check_ar,is_capstone,dataset_downloadable,skills!inner(id,slug,title,description,exercise)",
      )
      .eq("release_id", mapRow.source_release_id),
    db
      .from("official_node_resources")
      .select(
        "node_id,role,label_override,sort_order,resources!inner(id,title,youtube_id,channel_name,language,source_url,link_verified_at,reviewed_at)",
      )
      .eq("release_id", mapRow.source_release_id)
      .order("sort_order"),
    db
      .from("skill_progress")
      .select("skill_id,state")
      .eq("user_id", userId),
  ]);

  for (const res of [
    nodesRes,
    edgesRes,
    personalResRes,
    notesRes,
    modulesRes,
    officialNodesRes,
    officialResRes,
    progressRes,
  ]) {
    if (res.error) throw res.error;
  }

  const officialById = new Map(
    (officialNodesRes.data ?? []).map((n) => [n.id, n]),
  );
  const officialResByNode = new Map<string, PersonalResource[]>();
  for (const row of officialResRes.data ?? []) {
    const r = row.resources;
    const list = officialResByNode.get(row.node_id) ?? [];
    list.push({
      id: r.id,
      isPersonal: false,
      title: row.label_override?.trim() || r.title,
      youtube_id: r.youtube_id,
      channel_name: r.channel_name,
      language: r.language,
      source_url:
        r.source_url || `https://www.youtube.com/watch?v=${r.youtube_id}`,
      role: row.role === "alternate" ? "alternate" : "primary",
      link_verified_at: r.link_verified_at,
      reviewed_at: r.reviewed_at,
    });
    officialResByNode.set(row.node_id, list);
  }

  const personalResByNode = new Map<string, PersonalResource[]>();
  for (const row of personalResRes.data ?? []) {
    const list = personalResByNode.get(row.node_id) ?? [];
    list.push({
      id: row.id,
      isPersonal: true,
      title: row.title,
      youtube_id: row.youtube_id,
      channel_name: row.channel_name || "YouTube",
      language: row.language,
      source_url:
        row.source_url || `https://www.youtube.com/watch?v=${row.youtube_id}`,
      role: "primary",
      link_verified_at: null,
      reviewed_at: null,
    });
    personalResByNode.set(row.node_id, list);
  }

  const notesByNode = new Map(
    (notesRes.data ?? []).map((n) => [n.node_id, n.body]),
  );
  const canonicalProgress = new Map(
    (progressRes.data ?? []).map((p) => [p.skill_id, p.state]),
  );

  const modules: ModuleInfo[] = (modulesRes.data ?? []).map((m) => ({
    id: m.id,
    slug: m.slug,
    title: pickText(activeLang, m.title_en, m.title_ar, m.slug),
    summary: pickText(activeLang, m.summary_en, m.summary_ar),
    sortOrder: m.sort_order,
  }));

  const nodes: PersonalNode[] = (nodesRes.data ?? []).map((n) => {
    const off = n.origin_node_id ? officialById.get(n.origin_node_id) : undefined;
    const skill = off?.skills;
    const officialTitle = off
      ? pickText(activeLang, off.title_en, off.title_ar, skill?.title ?? "")
      : "";
    const officialDescription = off
      ? pickText(
          activeLang,
          off.description_en,
          off.description_ar,
          skill?.description ?? "",
        )
      : "";

    const title = n.title_override?.trim() || officialTitle || "Untitled step";
    const description =
      n.description_override !== null && n.description_override !== undefined
        ? n.description_override
        : officialDescription;

    const officialResources = n.origin_node_id
      ? (officialResByNode.get(n.origin_node_id) ?? [])
      : [];
    const personalResources = personalResByNode.get(n.id) ?? [];

    const state = n.is_custom
      ? n.custom_state
      : ((n.skill_id ? canonicalProgress.get(n.skill_id) : undefined) ??
          "not_started");

    return {
      id: n.id,
      originNodeId: n.origin_node_id,
      skillId: n.skill_id,
      skillSlug: skill?.slug ?? null,
      moduleId: n.module_id,
      isCustom: n.is_custom,
      officialTitle,
      titleOverride: n.title_override,
      title,
      officialDescription,
      descriptionOverride: n.description_override,
      description,
      outcome: off ? pickText(activeLang, off.outcome_en, off.outcome_ar) : "",
      exercise: off
        ? pickText(
            activeLang,
            off.exercise_en,
            off.exercise_ar,
            skill?.exercise ?? "",
          )
        : "",
      answerCheck: off
        ? pickText(activeLang, off.answer_check_en, off.answer_check_ar)
        : "",
      isCapstone: off?.is_capstone ?? false,
      datasetDownloadable: off?.dataset_downloadable ?? false,
      required: n.required,
      hidden: n.hidden,
      sortOrder: n.sort_order,
      x: n.pos_x,
      y: n.pos_y,
      state,
      resources: [...personalResources, ...officialResources],
      note: notesByNode.get(n.id) ?? "",
    };
  });

  const edges: PersonalEdge[] = (edgesRes.data ?? []).map((e) => ({
    id: e.id,
    source_id: e.source_node_id,
    target_id: e.target_node_id,
  }));

  const progress = computePersonalProgress(nodes);

  return {
    id: mapRow.id,
    title: mapRow.title,
    revision: mapRow.revision,
    sourceReleaseId: mapRow.source_release_id,
    sourceVersion: mapRow.source_version,
    trackId: mapRow.tracks.id,
    trackSlug: mapRow.tracks.slug,
    trackTitle: pickText(
      activeLang,
      mapRow.tracks.title_en,
      mapRow.tracks.title,
    ),
    trackDescription: pickText(
      activeLang,
      mapRow.tracks.description_en,
      mapRow.tracks.description,
    ),
    modules,
    nodes,
    edges,
    progress,
  };
}
