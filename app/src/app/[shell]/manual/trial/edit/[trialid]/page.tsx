"use client";

import { use } from "react";
import { TrialEditScreen } from "@/screens/manual/trial/edit/TrialEditScreen";

export default function TrialEdit(props: { params: Promise<{ trialid: string }> }) {
  return <TrialEditScreen params={use(props.params)} />;
}
