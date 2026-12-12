import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/infrastructure/supabase/database.types";
import { locale } from "@/modules/identity/session";
import type { Locale } from "@/shared/locale";

export type Resource = {
  id: string;
  title: string;
  youtube_id: string;
  channel_name: string;
  language: string;
  role: "primary" | "alternate";
  source_url: string;
  link_verified_at: string | null;
  reviewed_at: string | null;
};

export type ModuleInfo = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  sortOrder: number;
};

export type Topic = {
  id: string;
  slug: string;
  nodeId: string;
  moduleId: string | null;
  title: string;
  description: string;
  outcome: string;
  exercise: string;
  answerCheck: string;
  required: boolean;
  isCapstone: boolean;
  datasetDownloadable: boolean;
  sortOrder: number;
  x: number;
  y: number;
  resources: Resource[];
  state: string;
};

export type Track = {
  id: string;
  slug: string;
  title: string;
  description: string;
  current_release_id: string;
};

export type Roadmap = {
  track: Track;
  releaseId: string;
  version: number;
  state: string;
  modules: ModuleInfo[];
  topics: Topic[];
  edges: { id: string; source_id: string; target_id: string }[];
};

function pickText(lang: Locale, en: string, ar: string, fallback = ""): string {
  if (lang === "en") return en.trim() || ar.trim() || fallback;
  return ar.trim() || en.trim() || fallback;
}

export async function tracks(
  db: SupabaseClient<Database>,
  langOverride?: Locale,
): Promise<Track[]> {
  const [{ data, error }, activeLang] = await Promise.all([
    db
      .from("tracks")
      .select("id,slug,title,description,title_en,description_en,current_release_id")
      .order("slug"),
    langOverride ? Promise.resolve(langOverride) : locale(),
  ]);
  if (error) throw error;
  return data.flatMap((track) =>
    track.current_release_id
      ? [
          {
            id: track.id,
            slug: track.slug,
            title: pickText(activeLang, track.title_en, track.title),
            description: pickText(
              activeLang,
              track.description_en,
              track.description,
            ),
            current_release_id: track.current_release_id,
          },
        ]
      : [],
  );
}

export async function loadRoadmap(
  db: SupabaseClient<Database>,
  track: Track,
  userId: string | null,
  options?: { releaseId?: string; lang?: Locale },
): Promise<Roadmap> {
  const release = options?.releaseId ?? track.current_release_id;
  const activeLang = options?.lang ?? (await locale());

  const [versionRes, modulesRes, nodesRes, nodeResourcesRes, edgesRes, progressRes] =
    await Promise.all([
      db
        .from("roadmap_releases")
        .select("version,state")
        .eq("id", release)
        .single(),
      db
        .from("release_modules")
        .select("id,slug,title_en,title_ar,summary_en,summary_ar,sort_order")
        .eq("release_id", release)
        .order("sort_order"),
      db
        .from("official_nodes")
        .select(
          "id,skill_id,module_id,required,pos_x,pos_y,sort_order,title_en,title_ar,description_en,description_ar,outcome_en,outcome_ar,exercise_en,exercise_ar,answer_check_en,answer_check_ar,is_capstone,dataset_downloadable,skills!inner(id,slug,title,description,exercise)",
        )
        .eq("release_id", release)
        .order("sort_order"),
      db
        .from("official_node_resources")
        .select(
          "node_id,role,label_override,sort_order,resources!inner(id,title,youtube_id,channel_name,language,source_url,link_verified_at,reviewed_at)",
        )
        .eq("release_id", release)
        .order("sort_order"),
      db
        .from("official_edges")
        .select("id,source_id,target_id")
        .eq("release_id", release),
      userId
        ? db.from("skill_progress").select("skill_id,state").eq("user_id", userId)
        : Promise.resolve({
            data: [] as { skill_id: string; state: string }[],
            error: null,
          }),
    ]);

  for (const result of [
    versionRes,
    modulesRes,
    nodesRes,
    nodeResourcesRes,
    edgesRes,
    progressRes,
  ]) {
    if (result.error) throw result.error;
  }

  const states = new Map(progressRes.data!.map((p) => [p.skill_id, p.state]));

  const resourcesByNode = new Map<string, Resource[]>();
  for (const row of nodeResourcesRes.data!) {
    const res = row.resources;
    const list = resourcesByNode.get(row.node_id) ?? [];
    list.push({
      id: res.id,
      title: row.label_override?.trim() || res.title,
      youtube_id: res.youtube_id,
      channel_name: res.channel_name,
      language: res.language,
      role: row.role === "alternate" ? "alternate" : "primary",
      source_url:
        res.source_url || `https://www.youtube.com/watch?v=${res.youtube_id}`,
      link_verified_at: res.link_verified_at,
      reviewed_at: res.reviewed_at,
    });
    resourcesByNode.set(row.node_id, list);
  }

  const modules: ModuleInfo[] = modulesRes.data!.map((m) => ({
    id: m.id,
    slug: m.slug,
    title: pickText(activeLang, m.title_en, m.title_ar, m.slug),
    summary: pickText(activeLang, m.summary_en, m.summary_ar),
    sortOrder: m.sort_order,
  }));

  const topics: Topic[] = nodesRes.data!.map((n) => {
    const skill = n.skills;
    return {
      id: skill.id,
      slug: skill.slug,
      nodeId: n.id,
      moduleId: n.module_id,
      title: pickText(activeLang, n.title_en, n.title_ar, skill.title),
      description: pickText(
        activeLang,
        n.description_en,
        n.description_ar,
        skill.description,
      ),
      outcome: pickText(activeLang, n.outcome_en, n.outcome_ar),
      exercise: pickText(
        activeLang,
        n.exercise_en,
        n.exercise_ar,
        skill.exercise,
      ),
      answerCheck: pickText(activeLang, n.answer_check_en, n.answer_check_ar),
      required: n.required,
      isCapstone: n.is_capstone,
      datasetDownloadable: n.dataset_downloadable,
      sortOrder: n.sort_order,
      x: n.pos_x,
      y: n.pos_y,
      state: states.get(skill.id) ?? "not_started",
      resources: resourcesByNode.get(n.id) ?? [],
    };
  });

  return {
    track,
    releaseId: release,
    version: versionRes.data!.version,
    state: versionRes.data!.state,
    modules,
    topics,
    edges: edgesRes.data!,
  };
}
