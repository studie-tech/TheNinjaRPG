"use client";

import type { FieldErrors, FieldValues, Path, UseFormReturn } from "react-hook-form";
import { useFormState } from "react-hook-form";
import { humanizeIdentifier } from "@/utils/string";

/** Keep nested and off-screen validation failures reachable beside the form's Save control. */
export const FormErrorSummary = <T extends FieldValues>({
  form,
}: {
  form: UseFormReturn<T, any, any>;
}) => {
  const { errors, submitCount } = useFormState({ control: form.control });
  const messages = getFormErrorMessages(errors);
  if (!messages.length || (submitCount === 0 && !errors.root)) return null;
  return (
    <div role="alert" className="col-span-full space-y-1 text-destructive text-sm">
      <p>Please check these fields:</p>
      <ul className="list-inside list-disc">
        {messages.map(({ path, message }) => (
          <li key={`${path}:${message}`}>
            {path.startsWith("root.") ? (
              message
            ) : (
              <button
                type="button"
                className="text-left underline underline-offset-2"
                onClick={() => form.setFocus(path as Path<T>)}
              >
                {humanizeIdentifier(path)}: {message}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

/** Flatten field arrays and root errors without following react-hook-form's DOM refs. */
export const getFormErrorMessages = (
  errors: FieldErrors,
  prefix = "",
): { path: string; message: string }[] =>
  Object.entries(errors).flatMap(([key, value]) => {
    if (!value || key === "ref" || key === "types") return [];
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value.message === "string") return [{ path, message: value.message }];
    return typeof value === "object"
      ? getFormErrorMessages(value as FieldErrors, path)
      : [];
  });
