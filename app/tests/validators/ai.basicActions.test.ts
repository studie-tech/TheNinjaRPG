import { describe, expect, it } from "bun:test";
import { getDefaultBasicActions } from "@/libs/combat/actions";
import {
  ActionUseBasicAction,
  AI_BASIC_ACTIONS,
  AiActionTypes,
  updateAiProfileSchema,
} from "@/validators/ai";
import { petAiProfileSchema } from "@/validators/pets";

const profileWith = (action: unknown) => ({
  id: "profile",
  includeDefaultRules: false,
  rules: [{ conditions: [], action }],
});

describe("use_basic_action AI rules", () => {
  it("is offered as a rule action", () => {
    expect(AiActionTypes).toContain("use_basic_action");
  });

  it("names real basic actions with their in-battle names", () => {
    const basics = Object.values(getDefaultBasicActions(undefined));
    for (const entry of AI_BASIC_ACTIONS) {
      const basic = basics.find((action) => action.id === entry.id);
      expect(basic?.name).toBe(entry.name);
      expect(basic?.target === "SELF").toBe(entry.selfTarget);
    }
  });

  it("accepts every allow-listed basic action", () => {
    for (const { id } of AI_BASIC_ACTIONS) {
      const parsed = updateAiProfileSchema.safeParse(
        profileWith({ type: "use_basic_action", actionId: id }),
      );
      expect(parsed.success).toBe(true);
    }
  });

  it.each(["flee", "wait", "move", "j-some-jutsu", ""])(
    "rejects %p, which is not an allow-listed basic action",
    (actionId) => {
      expect(
        updateAiProfileSchema.safeParse(
          profileWith({ type: "use_basic_action", actionId }),
        ).success,
      ).toBe(false);
    },
  );

  it("defaults to Offensive Stance on the actor", () => {
    expect(ActionUseBasicAction.parse({})).toMatchObject({
      actionId: "offensiveStance",
      target: "SELF",
    });
  });

  it("stays out of pet AI profiles", () => {
    expect(
      petAiProfileSchema.safeParse({
        rules: [{ conditions: [], action: ActionUseBasicAction.parse({}) }],
        includeDefaultRules: false,
      }).success,
    ).toBe(false);
  });
});
