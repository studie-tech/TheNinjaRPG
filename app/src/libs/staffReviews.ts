import type { UserRole } from "@/drizzle/constants";
import { DAY_S } from "@/utils/time";

/** Count each reviewer's latest rating at each UTC day's end without exposing their identity. */
export const buildStaffReviewOverview = (
  staff: StaffMember[],
  ratings: RatingRevision[],
  days: number,
  now: Date,
) => {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - days + 1);
  const states = new Map<
    string,
    {
      votes: Map<string, RatingRevision>;
      positive: number;
      negative: number;
      written: number;
      latest: Date | null;
    }
  >();
  const stateFor = (id: string) => {
    let state = states.get(id);
    if (!state) {
      state = { votes: new Map(), positive: 0, negative: 0, written: 0, latest: null };
      states.set(id, state);
    }
    return state;
  };
  const apply = (rating: RatingRevision) => {
    const state = stateFor(rating.targetUserId);
    const previous = state.votes.get(rating.authorUserId);
    if (previous) {
      state[previous.positive ? "positive" : "negative"]--;
      if (previous.hasFeedback) state.written--;
    }
    state.votes.set(rating.authorUserId, rating);
    state[rating.positive ? "positive" : "negative"]++;
    if (rating.hasFeedback) state.written++;
    state.latest = rating.createdAt;
  };
  // Database ordering defines the same timestamp/id tie break as the current-feedback query.
  let cursor = 0;
  const consumeBefore = (end: number) => {
    while (true) {
      const rating = ratings[cursor];
      if (!rating || rating.createdAt.getTime() >= end) break;
      apply(rating);
      cursor++;
    }
  };
  consumeBefore(start.getTime());
  const baseline = new Map(
    staff.map((member) => {
      const state = stateFor(member.userId);
      return [member.userId, approval(state.positive, state.negative)];
    }),
  );
  const timelines = new Map(staff.map((member) => [member.userId, [] as TrendPoint[]]));
  for (let day = 0; day < days; day++) {
    const date = new Date(start.getTime() + day * DAY_S * 1000);
    const end = Math.min(date.getTime() + DAY_S * 1000, now.getTime() + 1);
    consumeBefore(end);
    for (const member of staff) {
      const state = stateFor(member.userId);
      timelines.get(member.userId)?.push({
        date: date.toISOString().slice(0, 10),
        positive: state.positive,
        negative: state.negative,
        total: state.votes.size,
        approval: approval(state.positive, state.negative),
      });
    }
  }
  return {
    asOf: now,
    firstRecordedAt: ratings[0]?.createdAt ?? null,
    staff: staff.map((member) => {
      const state = stateFor(member.userId);
      const current = approval(state.positive, state.negative);
      const previous = baseline.get(member.userId);
      return {
        ...member,
        positive: state.positive,
        negative: state.negative,
        total: state.votes.size,
        written: state.written,
        approval: current,
        latest: state.latest,
        change: current !== null && previous != null ? current - previous : null,
        trend: timelines.get(member.userId) ?? [],
      };
    }),
  };
};

const approval = (positive: number, negative: number) =>
  positive + negative ? (100 * positive) / (positive + negative) : null;

type StaffMember = {
  userId: string;
  username: string;
  role: UserRole;
  avatar: string | null;
};
type RatingRevision = {
  id: string;
  authorUserId: string;
  targetUserId: string;
  positive: boolean;
  createdAt: Date;
  hasFeedback: boolean;
};
type TrendPoint = {
  date: string;
  positive: number;
  negative: number;
  total: number;
  approval: number | null;
};
