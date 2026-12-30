import { useState } from "react";

/**
 * A message for its place outside the details of a jutsu. One that was told in them has been
 * read there, so it is not told again once they close, in whatever way that happens.
 * @param message - kept as one object for as long as it stands
 * @param isToldInDetails - the open details show it now
 */
export const useUntold = <T extends object>(
  message: T | null,
  isToldInDetails: boolean,
): T | null => {
  const [told, setTold] = useState<T | null>(null);
  if (isToldInDetails && told !== message) setTold(message);
  return isToldInDetails || told === message ? null : message;
};
