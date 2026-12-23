"use client";

import type React from "react";
import { useId } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import Image from "@/layout/Image";
import Modal from "@/layout/Modal";
import { parseHtml } from "@/utils/parse";

type UserSkills = RouterOutputs["skillTree"]["getUserSkills"];
type OwnedSkill = UserSkills["skills"][number];

interface ActivatedSkillsModalProps {
  isOpen: boolean;
  setIsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  userSkills: UserSkills;
  totalSkillPoints: number;
  returnFocusRef: React.RefObject<HTMLElement | null>;
}

/** Read-only overview of the player's activated skills and what each one does. */
export const ActivatedSkillsModal: React.FC<ActivatedSkillsModalProps> = ({
  isOpen,
  setIsOpen,
  userSkills,
  totalSkillPoints,
  returnFocusRef,
}) => {
  const { skills, activatedSkillCount, usedSkillPoints } = userSkills;
  const activated = skills.filter((entry) => entry.activated);
  // The count and points include hidden skills, whose details the server withholds.
  const hiddenCount = activatedSkillCount - activated.length;

  return (
    <Modal
      title="Activated Skills"
      isOpen={isOpen}
      setIsOpen={setIsOpen}
      className="max-w-2xl"
      bodyClassName="space-y-6"
      returnFocusRef={returnFocusRef}
    >
      <p className="text-muted-foreground text-sm">
        {`${activatedSkillCount} ${activatedSkillCount === 1 ? "skill" : "skills"} activated · ${usedSkillPoints} of ${totalSkillPoints} SP used`}
      </p>
      {groupByPath(activated).map((group) => (
        <SkillPath key={group.id} {...group} />
      ))}
      {activatedSkillCount === 0 && (
        <p className="text-muted-foreground py-8 text-center">
          You have not activated any skills yet. Open a path on the Skills tab to spend
          your skill points.
        </p>
      )}
      {hiddenCount > 0 && (
        <p className="text-muted-foreground text-sm">
          {hiddenCount === 1
            ? "1 activated skill is hidden, so its details are not shown."
            : `${hiddenCount} activated skills are hidden, so their details are not shown.`}
        </p>
      )}
    </Modal>
  );
};

/** One skill path with its activated skills. */
const SkillPath: React.FC<SkillPathGroup> = ({ name, skills }) => {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId} className="mb-2 text-sm font-semibold">
        {name}
      </h3>
      <ul className="bg-card divide-y rounded-lg border">
        {skills.map(({ skillId, skill }) => (
          <li key={skillId} className="flex items-start gap-3 p-3">
            <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full">
              <Image
                src={skill.image}
                alt=""
                fill
                className="object-cover"
                sizes="48px"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span data-skill-name="" className="text-sm font-medium">
                  {skill.name}
                </span>
                <Badge variant="secondary">Tier {skill.tier}</Badge>
                <Badge variant="outline">{skill.costSkillPoints} SP</Badge>
              </div>
              <div className="text-muted-foreground mt-1 text-sm">
                {parseHtml(skill.description)}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};

/** Group skills by folder in the skill tree's order, each sorted by tier and name. */
const groupByPath = (activated: OwnedSkill[]): SkillPathGroup[] => {
  const groups = new Map<string, SkillPathGroup>();
  const sorted = [...activated].sort(
    (a, b) => a.skill.tier - b.skill.tier || a.skill.name.localeCompare(b.skill.name),
  );
  for (const entry of sorted) {
    const { folder } = entry.skill;
    const id = folder?.id ?? "";
    const group = groups.get(id) ?? {
      id,
      name: folder?.name ?? "Other skills",
      order: folder?.order ?? Number.POSITIVE_INFINITY,
      skills: [],
    };
    group.skills.push(entry);
    groups.set(id, group);
  }
  return [...groups.values()].sort((a, b) =>
    a.order === b.order ? a.name.localeCompare(b.name) : a.order - b.order,
  );
};

type SkillPathGroup = {
  id: string;
  name: string;
  order: number;
  skills: OwnedSkill[];
};
