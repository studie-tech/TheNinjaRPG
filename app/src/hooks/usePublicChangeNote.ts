import { useState } from "react";
import { publicChangeNoteSchema } from "@/validators/contentChange";

/** Retain the explanation on a failed save and clear it only after a confirmed content write. */
export const usePublicChangeNote = () => {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();
  return {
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
