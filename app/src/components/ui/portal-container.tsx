"use client";

import { createContext, useContext } from "react";

/** Keep dialogs, popovers and tooltips in their host's stacking context and theme. */
export const PortalContainerContext = createContext<HTMLElement | null>(null);

/** The element portaled UI mounts in, or `undefined` for the document body. */
export const usePortalContainer = () => useContext(PortalContainerContext) ?? undefined;
