import { useRef, useState } from "react";
import { publicChangeNoteSchema } from "@/validators/contentChange";

/** Retain the explanation on a failed save and clear it only after a confirmed content write. */
export const usePublicChangeNote = () => {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();
  return {
    inputRef,
    value,
    error,
    onChange: (value: string) => {
      setValue(value);
      setError(undefined);
    },
    validate: () => {
      const result = publicChangeNoteSchema.safeParse(value);
      if (!result.success) {
        setError(result.error.issues[0]?.message);
        // The note sits above long forms, outside their registered error summary.
        inputRef.current?.focus();
        return null;
      }
      return result.data;
    },
    reset: () => {
      setValue("");
      setError(undefined);
    },
  };
};
