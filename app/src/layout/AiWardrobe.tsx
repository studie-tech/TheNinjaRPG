import { useState } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAiWardrobe } from "@/hooks/ai";
import { CharacterPreview } from "@/layout/CharacterPreview";
import ContentBox from "@/layout/ContentBox";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import Loader from "@/layout/Loader";
import { SearchSelect } from "@/layout/SearchSelect";
import { withSpriteEquipment } from "@/libs/characterSprites/appearance";

export const AiWardrobe = ({ userId }: { userId: string }) => {
  const [open, setOpen] = useState(false);
  const { wardrobe, save, feedback } = useAiWardrobe(userId, open);
  const [position, setPosition] = useState("");
  const [selection, setSelection] = useState<{
    slot: string;
    saved: string;
    value: string;
  }>();
  const data = wardrobe.data;
  const current = data?.slots.find((x) => x.slot === position) ?? data?.slots[0];
  const options =
    data?.choices.filter((x) => current && x.slots.includes(current.slot)) ?? [];
  const saved = current?.saved ? choiceId(current.saved) : "";
  const value =
    selection && selection.slot === current?.slot && selection.saved === saved
      ? selection.value
      : saved;
  const chosen = options.find((x) => choiceId(x) === value);
  const changed = value !== saved;
  const preview =
    data && current && changed
      ? withSpriteEquipment(data.appearance, [
          chosen
            ? {
                ...chosen.visual,
                slot: current.layer.slot,
                mirror: current.layer.mirror,
              }
            : current.layer,
        ])
      : data?.appearance;
  const pending = save.isPending || wardrobe.isFetching;
  return (
    <ContentBox
      title="Wardrobe"
      subtitle="Visual equipment only. Stats and drops stay the same."
      initialBreak
    >
      {!open ? (
        <Button type="button" onClick={() => setOpen(true)}>
          View outfit
        </Button>
      ) : wardrobe.isPending ? (
        <Loader explanation="Loading wardrobe" />
      ) : wardrobe.isError ? (
        <Button type="button" onClick={() => void wardrobe.refetch()}>
          Retry loading wardrobe
        </Button>
      ) : !data || !current ? (
        <p>
          This portrait has no editable outfit. Choose a fitted humanoid portrait and
          save the AI first.
        </p>
      ) : (
        <div className="@container">
          {/* Place controls beside the preview when the editor has room for both. */}
          <div className="grid items-center gap-4 @lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <CharacterPreview
              user={{}}
              appearance={preview}
              label={changed ? "Outfit preview" : "Saved outfit"}
              allowHeadZoom
            />
            <div className="grid min-w-0 gap-3">
              <div className="grid gap-1">
                <Label htmlFor="ai-outfit-slot">Equipment slot</Label>
                <Select
                  value={current.slot}
                  disabled={pending}
                  onValueChange={(slot) => {
                    setPosition(slot);
                    setSelection(undefined);
                    feedback.clear();
                  }}
                >
                  <SelectTrigger id="ai-outfit-slot">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {data.slots.map(({ slot }) => (
                      <SelectItem key={slot} value={slot}>
                        {slot[0]}
                        {slot.slice(1).toLowerCase().replace("_", " ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ai-outfit-piece">Item or variant</Label>
                <SearchSelect
                  id="ai-outfit-piece"
                  label="Item or variant"
                  disabled={pending}
                  value={value}
                  placeholder="Saved item unavailable"
                  options={[
                    { value: "", label: "Default outfit" },
                    ...options.map((x) => ({ value: choiceId(x), label: x.label })),
                  ]}
                  onChange={(next) => {
                    setSelection({ slot: current.slot, saved, value: next });
                    feedback.clear();
                  }}
                />
              </div>
              {feedback.feedback && <FeedbackAlert feedback={feedback.feedback} />}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={!changed || pending || (!!value && !chosen)}
                  onClick={() => {
                    save.mutate(
                      {
                        id: userId,
                        slot: current.slot,
                        expected: current.saved,
                        choice: chosen
                          ? { itemId: chosen.itemId, variantId: chosen.variantId }
                          : null,
                      },
                      {
                        onSuccess: (result) => {
                          if (result.success) setSelection(undefined);
                        },
                      },
                    );
                  }}
                >
                  {save.isPending ? "Saving…" : "Save outfit"}
                </Button>
                {changed && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => {
                      setSelection(undefined);
                      feedback.clear();
                    }}
                  >
                    Reset
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </ContentBox>
  );
};

const choiceId = (choice: NonNullable<Wardrobe["slots"][number]["saved"]>) =>
  JSON.stringify([choice.itemId, choice.variantId]);
type Wardrobe = NonNullable<RouterOutputs["ai"]["getWardrobe"]>;
