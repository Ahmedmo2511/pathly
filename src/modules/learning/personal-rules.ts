export type PersonalProgressNodeInput = {
  id: string;
  skillId: string | null;
  isCustom: boolean;
  required: boolean;
  hidden: boolean;
  state: string;
};

export type PersonalProgressSummary = {
  completed: number;
  total: number;
  percent: number;
};

/**
 * Counts visible, required steps only:
 * each distinct canonical skill once, and each custom step once.
 * An empty denominator yields 0%.
 */
export function computePersonalProgress(
  nodes: PersonalProgressNodeInput[],
): PersonalProgressSummary {
  const seenSkills = new Set<string>();
  let completed = 0;
  let total = 0;

  for (const node of nodes) {
    if (node.hidden || !node.required) continue;
    if (!node.isCustom && node.skillId) {
      if (seenSkills.has(node.skillId)) continue;
      seenSkills.add(node.skillId);
    }
    total += 1;
    if (node.state === "completed") {
      completed += 1;
    }
  }

  const percent = total === 0 ? 0 : Math.round((completed / total) * 100);
  return { completed, total, percent };
}
