import { expect, it } from "bun:test";
import { getSkillFolderStats } from "@/libs/skillTree";

it("counts visible choices, unlocked specials and uncategorized skills in catalog order", () => {
  const folders = [
    { id: "empty", name: "Empty", image: "" },
    { id: "path", name: "Path", image: "cover" },
  ];
  const stats = getSkillFolderStats(
    folders,
    [
      { id: "ordinary", folderId: "path", skillType: "DEFAULT" },
      { id: "locked", folderId: "path", skillType: "SPECIAL" },
      { id: "unlocked", folderId: "path", skillType: "SPECIAL" },
      { id: "active", folderId: "path", skillType: "SPECIAL" },
      { id: "loose", folderId: null, skillType: "DEFAULT" },
    ],
    [
      { skillId: "unlocked", activated: false },
      { skillId: "active", activated: true },
      { skillId: "loose", activated: true },
      { skillId: "hidden", activated: true },
    ],
  );
  expect(stats).toEqual([
    {
      folderId: "empty",
      folderName: "Empty",
      folderImage: "",
      totalSkills: 0,
      ownedSkills: 0,
    },
    {
      folderId: "path",
      folderName: "Path",
      folderImage: "cover",
      totalSkills: 3,
      ownedSkills: 1,
    },
    {
      folderId: "",
      folderName: "Uncategorized",
      folderImage: "",
      totalSkills: 1,
      ownedSkills: 1,
    },
  ]);
});
