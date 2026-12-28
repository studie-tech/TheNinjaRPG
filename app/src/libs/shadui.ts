import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** Tailwind-merge with the scaled text utilities of globals.css, else read as colours. */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ "text-scaled": [isNumeric] }],
      leading: [{ "leading-scaled": [isNumeric] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

function isNumeric(value: string) {
  return value !== "" && Number.isFinite(Number(value));
}
