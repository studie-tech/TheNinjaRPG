/** Compare only unanimous independent binary labels; unresolved disagreements and non-binary outcomes abstain. */
export const summarizeModerationEvaluation = (cases: EvaluationCase[]) => {
  const counts = {
    cases: cases.length,
    labeled: 0,
    conflicted: 0,
    excluded: 0,
    evaluated: 0,
    supportedReview: 0,
    unsupportedReview: 0,
    missedViolation: 0,
    supportedClear: 0,
    abstained: 0,
    stale: 0,
    ruleMismatches: 0,
  };
  for (const entry of cases) {
    const labels = entry.labels.filter(
      (row) => row.evidenceHash === entry.evidenceHash,
    );
    if (!labels.length) {
      counts.excluded++;
      continue;
    }
    counts.labeled++;
    const outcomes = new Set(labels.map((row) => row.outcome));
    const rules = new Set(labels.map((row) => row.rule));
    if (outcomes.size !== 1 || rules.size !== 1) {
      counts.conflicted++;
      continue;
    }
    const [outcome] = outcomes;
    if (!["VIOLATION", "NO_VIOLATION"].includes(outcome ?? "")) {
      counts.excluded++;
      continue;
    }
    if (!entry.shadow || entry.shadow.evidenceHash !== entry.evidenceHash) {
      counts.stale++;
      continue;
    }
    if (entry.shadow.disposition === "ABSTAIN") {
      counts.abstained++;
      continue;
    }
    if (entry.shadow.disposition !== "REVIEW" && entry.shadow.disposition !== "CLEAR") {
      counts.excluded++;
      continue;
    }
    if (
      entry.shadow.disposition === "REVIEW" &&
      outcome === "VIOLATION" &&
      !rules.has(entry.shadow.rule ?? "")
    ) {
      counts.ruleMismatches++;
      continue;
    }
    counts.evaluated++;
    if (entry.shadow.disposition === "REVIEW")
      counts[outcome === "VIOLATION" ? "supportedReview" : "unsupportedReview"]++;
    else counts[outcome === "VIOLATION" ? "missedViolation" : "supportedClear"]++;
  }
  return counts;
};

type EvaluationCase = {
  evidenceHash: string;
  labels: { evidenceHash: string; outcome: string; rule: string }[];
  shadow:
    | { evidenceHash: string; disposition: string | null; rule?: string | null }
    | undefined;
};

/** Identify the immutable labels and attempt whose comparison contributes to a cohort row. */
export const moderationComparisonSignature = (entry: {
  labels: { id: string; outcome: string; rule: string }[];
  shadow?: {
    id: string;
    model: string;
    state: string;
    disposition: string | null;
    rule: string | null;
  };
}) =>
  JSON.stringify([
    entry.labels
      .map(({ id, outcome, rule }) => [id, outcome, rule] as const)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    entry.shadow
      ? [
          entry.shadow.id,
          entry.shadow.model,
          entry.shadow.state,
          entry.shadow.disposition,
          entry.shadow.rule,
        ]
      : null,
  ]);
