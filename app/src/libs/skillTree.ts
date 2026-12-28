import type { SkillTree, SkillTreeFolder, UserSkill } from "@/drizzle/schema";

/** Count progress in the visible catalog. An inactive special unlock counts only toward the total. */
export const getSkillFolderStats = (
  folders: Pick<SkillTreeFolder, "id" | "name" | "image">[],
  skills: Pick<SkillTree, "id" | "folderId" | "skillType">[],
  userSkills: Pick<UserSkill, "skillId" | "activated">[],
) => {
  const activations = new Map(userSkills.map((row) => [row.skillId, row.activated]));
  const stats = folders.map((folder) => ({
    folderId: folder.id,
    folderName: folder.name,
    folderImage: folder.image,
    totalSkills: 0,
    ownedSkills: 0,
  }));
  const byFolder = new Map(stats.map((row) => [row.folderId, row]));
  const unassigned = {
    folderId: "",
    folderName: "Uncategorized",
    folderImage: "",
    totalSkills: 0,
    ownedSkills: 0,
  };
  for (const skill of skills) {
    const activated = activations.get(skill.id);
    if (skill.skillType === "SPECIAL" && activated === undefined) continue;
    const row = skill.folderId ? byFolder.get(skill.folderId) : unassigned;
    if (!row) continue;
    row.totalSkills++;
    if (activated) row.ownedSkills++;
  }
  if (unassigned.totalSkills) stats.push(unassigned);
  return stats;
};
