"use client";

import dynamic from "next/dynamic";

/** Load the article checker only when a news or guide editor is open. */
export const LazyPublishingReview = dynamic(() =>
  import("@/layout/PublishingReview").then((module) => module.PublishingReview),
);
