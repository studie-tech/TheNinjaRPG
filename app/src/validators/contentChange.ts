import { z } from "zod";

/** A public explanation travels with the edit, never with the gameplay definition. */
export const publicChangeNoteSchema = z
  .string()
  .trim()
  .min(10, "Explain why this changed and who is affected (at least 10 characters).")
  .max(2000, "Keep the public change note within 2000 characters.");
