"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { showMutationToast } from "@/libs/toast";

/** Confirm a clipboard write on its initiating control and retain manual-copy guidance on failure. */
export const CopyButton = ({
  text,
  resolveText,
  label = "Copy",
  iconOnly = false,
  ...props
}: Omit<ButtonProps, "onClick" | "children"> & {
  text: string;
  /** Resolve browser-dependent text only when the user requests a copy. */
  resolveText?: (text: string) => string;
  label?: string;
  iconOnly?: boolean;
}) => {
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const request = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      request.current++;
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const copied = copiedText === text;
  const Icon = copied ? Check : Copy;
  return (
    <Button
      {...props}
      type="button"
      aria-label={copied ? "Copied" : label}
      title={copied ? "Copied" : label}
      onClick={async () => {
        const ticket = ++request.current;
        try {
          let value = text;
          if (resolveText) value = resolveText(text);
          await navigator.clipboard.writeText(value);
          if (ticket !== request.current) return;
          setCopiedText(text);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopiedText(null), 2000);
        } catch {
          if (ticket !== request.current) return;
          setCopiedText(null);
          showMutationToast({
            success: false,
            message: "Could not copy to clipboard. Please copy the text manually.",
          });
        }
      }}
    >
      <Icon className={iconOnly ? "h-4 w-4" : "mr-1 h-4 w-4"} aria-hidden />
      {!iconOnly && (copied ? "Copied" : label)}
      <span className="sr-only" role="status">
        {copied ? "Copied to clipboard" : ""}
      </span>
    </Button>
  );
};
