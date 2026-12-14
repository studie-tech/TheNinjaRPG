import { type Ref, useId } from "react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/** Explain the public contract before staff commit an individual or bulk content edit. */
export function PublicChangeNote({
  inputRef,
  ...props
}: {
  inputRef: Ref<HTMLTextAreaElement>;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="my-3 space-y-2">
      <Label htmlFor={id}>Public change note</Label>
      <Textarea
        ref={inputRef}
        id={id}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        disabled={props.disabled}
        maxLength={2000}
        aria-invalid={!!props.error}
        aria-describedby={`${id}-help ${props.error ? `${id}-error` : ""}`}
        placeholder="Why is this changing, and which builds or players are affected?"
      />
      <p id={`${id}-help`} className="text-muted-foreground text-sm">
        Published with the content history. Include the reason and player impact; keep
        private cases and unreleased information out. For significant changes, also
        publish a News summary and check the linked guide.
      </p>
      {props.error && (
        <p id={`${id}-error`} role="alert" className="text-destructive text-sm">
          {props.error}
        </p>
      )}
    </div>
  );
}
