type SkillLinks = {
  id: string;
  requiredSkillIds: string[];
  restrictedSkillIds: string[];
};

export const SKILL_RESET_WARNING =
  "Resetting removes all special skill unlocks, including inactive ones.";

/** Every skill and all its prerequisites must be able to coexist, including across branches. */
export const hasSkillPathConflict = (skills: SkillLinks[], draft: SkillLinks) => {
  const nodes = new Map(skills.map((skill) => [skill.id, skill]));
  nodes.set(draft.id, draft);
  for (const root of nodes.values()) {
    const path = new Set([root.id]);
    // Set iteration visits newly added prerequisites once, even for shared ancestors.
    for (const id of path) {
      for (const required of nodes.get(id)?.requiredSkillIds ?? []) path.add(required);
    }
    if (!path.has(draft.id)) continue;
    for (const id of path) {
      if (nodes.get(id)?.restrictedSkillIds.some((other) => path.has(other)))
        return true;
    }
  }
  return false;
};

/** A restriction on either endpoint excludes the pair in both purchase orders. */
export const skillsConflict = (
  a: { id: string; restrictedSkillIds: string[] },
  b: { id: string; restrictedSkillIds: string[] },
) => a.restrictedSkillIds?.includes(b.id) || b.restrictedSkillIds?.includes(a.id);

/** A use requirement refers to an activated SkillTree entry, independent of its effects. */
export type SkillRequirement = { requiredSkillId?: string | null };

export type SkillRequirementUser = {
  activeSkillIds?: string[];
  userSkills?: { skillId?: string; activated?: boolean }[];
};

export const hasRequiredSkill = (
  content: SkillRequirement,
  user: SkillRequirementUser,
): boolean =>
  !content.requiredSkillId ||
  !!user.activeSkillIds?.includes(content.requiredSkillId) ||
  !!user.userSkills?.some(
    (owned) => owned.skillId === content.requiredSkillId && owned.activated === true,
  );

/** Hide skills whose own entry or containing folder is hidden unless hidden content is requested. */
export const isSkillVisible = (
  skill: { hidden: boolean; folder: { hidden: boolean } | null },
  includeHidden: boolean,
) => includeHidden || (!skill.hidden && !skill.folder?.hidden);
