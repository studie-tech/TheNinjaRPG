"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Palette } from "lucide-react";
import type React from "react";
import { useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { COST_RESKIN_JUTSU, RESKIN_LIMIT } from "@/drizzle/constants";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import type { JutsuActions } from "@/hooks/useJutsuActions";
import AvatarImage from "@/layout/Avatar";
import Confirm from "@/layout/Confirm";
import { CardActionButton } from "@/layout/items/CardAction";
import { LazyUploadButton } from "@/layout/LazyUploadButton";
import Modal from "@/layout/Modal";
import { canReskinJutsu } from "@/libs/jutsu";
import type { UserWithRelations } from "@/routers/profile";
import { canReskinFreely } from "@/utils/permissions";
import { readUploadResult, showUploadError } from "@/utils/uploadResult";
import type { JutsuReskinCreateSchema } from "@/validators/jutsu";
import { jutsuReskinCreateSchema } from "@/validators/jutsu";

/**
 * Gives the opened jutsu a name, texts and picture of the player's own, in two steps: the
 * form with its rules, then the question what it costs, which leads back to the form when it
 * is closed or refused. Closing the form forgets the draft.
 */
export function JutsuReskinDialog(props: JutsuReskinProps) {
  const [isOpen, setIsOpen] = useState(!!props.startsOpen);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <CardActionButton
        ref={triggerRef}
        icon={Palette}
        label="Reskin"
        aria-haspopup="dialog"
        disabled={props.isDisabled || !canReskinJutsu(props.userJutsu.jutsu)}
        onClick={() => setIsOpen(true)}
      />
      {isOpen && (
        <ReskinSteps
          {...props}
          onClose={() => setIsOpen(false)}
          triggerRef={triggerRef}
        />
      )}
    </>
  );
}

/** Puts the original name, texts and picture back, after asking. */
export function JutsuRemoveReskinDialog({
  userJutsuId,
  removeReskin,
  isDisabled,
}: {
  userJutsuId: string;
  removeReskin: JutsuActions["removeReskin"];
  isDisabled: boolean;
}) {
  return (
    <Confirm
      title="Remove Reskin"
      triggerAsChild
      disabled={isDisabled}
      button={<CardActionButton icon={Palette} label="Remove reskin" />}
      isLoading={removeReskin.isPending}
      onAccept={(event) => {
        event.preventDefault();
        removeReskin.mutate({ userJutsuId });
      }}
    >
      <p>
        Are you sure you want to remove the reskin for this jutsu? This will restore the
        original name and description.
      </p>
    </Confirm>
  );
}

function ReskinSteps({
  userJutsu,
  userData,
  usedReskins,
  hasRecord,
  reskin,
  onClose,
  triggerRef,
}: JutsuReskinProps & {
  onClose: () => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const { jutsu, jutsuId } = userJutsu;
  const [draft, setDraft] = useState<JutsuReskinCreateSchema | null>(null);
  const form = useForm<JutsuReskinCreateSchema>({
    mode: "onChange",
    resolver: zodResolver(jutsuReskinCreateSchema),
    defaultValues: {
      jutsuId,
      name: jutsu.name,
      description: jutsu.description,
      battleDescription: jutsu.battleDescription,
      image: undefined,
    },
  });
  const image = useWatch({ control: form.control, name: "image" });
  const cost = canReskinFreely(userData.role) ? 0 : COST_RESKIN_JUTSU;

  if (draft) {
    return (
      <Modal
        // Not the form's dialog with other words, so it opens anew: at its top, and with the
        // focus in it, as the button that asked for it is gone.
        key="confirm"
        isOpen
        // Back to the form, which keeps what was typed.
        setIsOpen={() => setDraft(null)}
        returnFocusRef={triggerRef}
        title={hasRecord ? "Confirm Jutsu Reskin Update" : "Confirm Jutsu Reskin"}
        proceed_label="Confirm"
        isLoading={reskin.isPending}
        keepOpenOnAccept
        onAccept={() =>
          reskin.mutate(draft, {
            onSuccess: ({ success }) => (success ? onClose() : setDraft(null)),
            onError: () => setDraft(null),
          })
        }
      >
        <div className="space-y-4">
          <p className="text-muted-foreground text-sm">
            By clicking &quot;Confirm&quot;, you acknowledge that you are{" "}
            {hasRecord ? "updating" : "creating"} a reskin{" "}
            {hasRecord ? "" : `that costs ${cost} reputation points`} and that your
            reskin follows all the outlined rules.
            <br />
            <br />
            <strong>Note:</strong> Violations may result in the modification or removal
            of your reskin.
          </p>
        </div>
      </Modal>
    );
  }
  return (
    <Modal
      title={hasRecord ? "Update Jutsu Reskin" : "Create Jutsu Reskin"}
      isOpen
      setIsOpen={onClose}
      returnFocusRef={triggerRef}
      proceed_label={hasRecord ? "Update Reskin" : "Create Reskin"}
      isValid={form.formState.isValid}
      className="max-h-[99%] w-[800px] max-w-[99%]"
      keepOpenOnAccept
      onAccept={() => {
        if (form.formState.isValid) setDraft(form.getValues());
      }}
    >
      <div className="flex flex-col gap-4">
        <div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (form.formState.isValid) setDraft(form.getValues());
            }}
            className="grid grid-cols-3 gap-4 space-y-4"
          >
            <div className="row-span-3 space-y-2">
              <p className="text-muted-foreground text-sm">
                Optional: upload a new image for this reskin
              </p>
              <div className="flex flex-col items-center gap-3">
                <AvatarImage
                  href={image || jutsu.image}
                  alt={jutsu.name}
                  size={64}
                  hover_effect={false}
                />
                <LazyUploadButton
                  endpoint="imageUploader"
                  onClientUploadComplete={(res) => {
                    const url = readUploadResult(res)?.fileUrl;
                    if (url) form.setValue("image", url, { shouldValidate: true });
                  }}
                  onUploadError={showUploadError}
                />
              </div>
            </div>
            <div className="col-span-2">
              <Label htmlFor="reskin-name">Jutsu Name</Label>
              <Input
                id="reskin-name"
                placeholder="New jutsu name"
                {...form.register("name")}
              />
            </div>
            <div className="col-span-2">
              <Label htmlFor="reskin-description">Jutsu Description</Label>
              <Textarea
                id="reskin-description"
                placeholder="New jutsu description"
                {...form.register("description")}
              />
            </div>
            <div className="col-span-2">
              <Label htmlFor="reskin-battle-description">Battle Description</Label>
              <Textarea
                id="reskin-battle-description"
                placeholder="New battle description"
                {...form.register("battleDescription")}
              />
            </div>
          </form>
        </div>
        <div>
          <div>
            <strong className="text-red-500">
              {hasRecord
                ? "Updating a reskin is free."
                : `Creating a reskin costs ${cost} reputation points!`}
            </strong>
            <br />
            <br />
            <strong>Reskin Usage:</strong>
            <br />
            You have used {usedReskins}/{userData.extraReskinSlots + RESKIN_LIMIT}{" "}
            available reskins.
            <br />
            <br />
            <ReskinRules />
          </div>
          <div>
            <ReskinRestrictions />
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** What a reskin may change and the words its texts can use. */
const ReskinRules = () => (
  <>
    Reskins are a way to personalize your jutsu&apos;s name, description, and in-combat
    flavor text. These are cosmetic only and must follow the rules below (as well as the
    overall game rules)
    <br />
    <br />
    <strong>What You Can Change:</strong>
    <br />
    You are allowed to modify only the following:
    <br />- Jutsu Name
    <br />- Jutsu Description (what shows outside of combat)
    <br />- Battle Description (what appears in combat, e.g., &quot;%user attacks
    %target&quot;)
    <br />
    <br />
    <ul className="list-disc pl-6">
      <li>
        <code>%user</code>: The acting user&apos;s username.
      </li>
      <li>
        <code>%target</code>: The targets&apos; usernames, separated by commas.
      </li>
      <li>
        <code>%user_subject</code> or <code>%target_subject</code>: (
        <span className="italic">&quot;he&quot; or &quot;she&quot;</span>
        ).
      </li>
      <li>
        <code>%user_object</code> or <code>%target_object</code>: (
        <span className="italic">&quot;him&quot; or &quot;her&quot;</span>
        ).
      </li>
      <li>
        <code>%user_posessive</code> or <code>%target_posessive</code>: (
        <span className="italic">&quot;his&quot; or &quot;hers&quot;</span>
        ).
      </li>
      <li>
        <code>%user_reflexive</code> or <code>%target_reflexive</code>: (
        <span className="italic">&quot;himself&quot; or &quot;herself&quot;</span>
        ).
      </li>
      <li>
        <code>%location</code>: The location of the action, formatted as{" "}
        <span className="italic">[row, col]</span>.
      </li>
    </ul>
  </>
);

/** What a reskin's texts must not say, with an example that is fine. */
const ReskinRestrictions = () => (
  <>
    <strong>Tone & Content Restrictions:</strong>
    <br />- No hostile, mocking, or negative wording toward other players, clans,
    villages, bloodlines, or jutsu.
    <br />- No profanity, slurs, or real-world political/religious references.
    <br />- No inappropriate humor or immersion-breaking language.
    <br />- No subtle digs or sarcasm aimed at others. If it could be taken negatively,
    it&apos;s not allowed.
    <br />
    <br />
    <strong>Example:</strong>
    <br />
    Original Name: Fireball Jutsu
    <br />
    Reskin Name: Blazing Verdict
    <br />
    Original Description: A sphere of fire launched at the target.
    <br />
    Reskin Description: A judgment cast in searing flame, leaving no room for appeal.
    <br />
    Original Battle Description: %user hurls a fireball at %target.
    <br />
    Reskin Battle Description: %user delivers the Blazing Verdict to %target, flames
    roaring with finality.
    <br />
    <br />
    <strong>Note:</strong> Violation of these rules may result in the modification or
    removal of the reskinned jutsu.
  </>
);

interface JutsuReskinProps {
  /** It was asked for before its button was there. */
  startsOpen?: boolean;
  userJutsu: UserJutsuWithRelations;
  userData: NonNullable<UserWithRelations>;
  usedReskins: number;
  /** A reskin kept from before, which makes the next one of this jutsu a free update. */
  hasRecord: boolean;
  reskin: JutsuActions["reskin"];
  isDisabled: boolean;
}
