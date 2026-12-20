"use client";

import { useState } from "react";
import { api } from "@/app/_trpc/client";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  type BasicElement,
  BasicElementName,
  ELEMENTAL_MASTERY_BOOST,
  ELEMENTAL_MASTERY_CAP,
} from "@/drizzle/constants";
import Link from "@/layout/Link";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { activeTrainedElement, providedElements } from "@/libs/elementalMastery";
import { showMutationToast } from "@/libs/toast";
import { useRequiredUserData } from "@/utils/UserContext";
import type { UserDeltaResponse } from "@/validators/userCache";

/** Settings section for choosing the active trained element. */
export const ElementalMastery = () => {
  const { data: user, prepareUserUpdate, updateUser } = useRequiredUserData();
  const utils = api.useUtils();
  const [message, setMessage] = useState("");
  const onSuccess = async (
    result: UserDeltaResponse,
    _variables: unknown,
    revision: number | undefined,
  ) => {
    setMessage(result.message);
    showMutationToast(result, { hideSuccess: true, hideError: true });
    await Promise.all([
      updateUser(result, { revision }),
      utils.profile.getPublicUser.invalidate(),
    ]);
  };
  const onError = () => {
    setMessage("Could not save. Please try again.");
    void utils.profile.getUser.invalidate();
  };
  const select = api.train.selectTrainedElement.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess,
    onError,
  });
  const isPending = select.isPending;
  if (!user) return null;
  const active = activeTrainedElement(user);
  const blocked = providedElements(user);
  const unlocked = BasicElementName.filter(
    (element) =>
      (user.elementalMastery[element] ?? 0) >= ELEMENTAL_MASTERY_CAP &&
      !blocked.includes(element),
  );

  return (
    <section
      aria-labelledby="elemental-mastery-heading"
      className="border-border/20 space-y-3 border-t pt-5"
    >
      <h3 id="elemental-mastery-heading" className="text-base font-semibold">
        Elemental Mastery
      </h3>
      <p className="text-muted-foreground text-sm">
        Train an element to {ELEMENTAL_MASTERY_CAP.toLocaleString()} mastery for a{" "}
        {ELEMENTAL_MASTERY_BOOST}% damage bonus. You can activate one trained element
        outside your innate or bloodline elements. Training grants no character XP.
      </p>
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      <div className="space-y-2">
        <label htmlFor="active-trained-element" className="block text-sm font-medium">
          Active trained element
        </label>
        <Select
          value={active ?? "none"}
          disabled={isPending || !canAttemptAwakeAction(user)}
          onValueChange={(value) =>
            select.mutate({
              element: value === "none" ? null : (value as BasicElement),
            })
          }
        >
          <SelectTrigger id="active-trained-element">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">None</SelectItem>
            {unlocked.map((element) => (
              <SelectItem key={element} value={element}>
                {element} (+{ELEMENTAL_MASTERY_BOOST}% damage)
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {user.activeTrainedElement && !active && (
          <p className="text-sm">
            Your innate elements or bloodline now provide this element. Choose another.
          </p>
        )}
        {unlocked.length === 0 && (
          <p className="text-sm">
            Unlock elements at the{" "}
            <Link href="/traininggrounds" className="underline">
              Training Grounds
            </Link>
            .
          </p>
        )}
      </div>
    </section>
  );
};
