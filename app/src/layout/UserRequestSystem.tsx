import { Check, Trash2, X } from "lucide-react";
import type React from "react";
import { Button } from "@/components/ui/button";
import type { UserRank, UserRequestState } from "@/drizzle/constants";
import type { UserRequest } from "@/drizzle/schema";
import Loader from "@/layout/Loader";
import Table, { type ColumnDefinitionType } from "@/layout/Table";
import { capitalizeFirstLetter } from "@/utils/string";
import type { ArrayElement } from "@/utils/typeutils";

type RequestUser = {
  username: string;
  level: number;
  rank: UserRank;
  village: { name: string } | null;
};
type ReturnedRequest = UserRequest & { receiver: RequestUser; sender: RequestUser };

interface UserRequestSystemProps {
  requests: ReturnedRequest[];
  userId: string;
  isLoading: boolean;
  onAccept: (props: { id: string }) => void;
  isAcceptDisabled?: boolean;
  onReject: (props: { id: string }) => void;
  onCancel: (props: { id: string }) => void;
  /** When true, show accept/reject for pending requests not sent by this user (e.g. kage moderating) */
  canModerateRequests?: boolean;
  /** Actions for requests whose accepted state remains active, such as shared access. */
  renderAcceptedActions?: (request: ReturnedRequest) => React.ReactNode;
  compact?: boolean;
  /** Show what waits for this user's answer above what they sent. */
  isReceivedFirst?: boolean;
}

const UserRequestSystem: React.FC<UserRequestSystemProps> = (props) => {
  // Table for challenges sent
  const challengesSent = props.requests
    .filter((c) => c.senderId === props.userId)
    .map((c) => ({
      info: <ChallengeInfo request={c} />,
      receiver: <ChallengeUserInfo user={c.receiver} />,
      status: <ChallengeStatusBox status={c.status} />,
      actions: <ChallengeActionsBox challenge={c} {...props} />,
    }));
  type SparSent = ArrayElement<typeof challengesSent>;
  const sentColumns: ColumnDefinitionType<SparSent, keyof SparSent>[] = [
    { key: "receiver", header: "Receiver", type: "jsx" },
    { key: "info", header: "Info", type: "jsx" },
    { key: "status", header: "Status", type: "jsx" },
    { key: "actions", header: "Actions", type: "jsx" },
  ];

  // Table for challenges received (or moderated)
  const challengesReceived = props.requests
    .filter((c) =>
      props.canModerateRequests
        ? c.senderId !== props.userId
        : c.receiverId === props.userId,
    )
    .map((c) => ({
      info: <ChallengeInfo request={c} />,
      sender: <ChallengeUserInfo user={c.sender} />,
      status: <ChallengeStatusBox status={c.status} />,
      actions: <ChallengeActionsBox challenge={c} {...props} />,
    }));
  type SparReceived = ArrayElement<typeof challengesReceived>;
  const receivedColumns: ColumnDefinitionType<SparReceived, keyof SparReceived>[] = [
    { key: "sender", header: "Sender", type: "jsx" },
    { key: "info", header: "Info", type: "jsx" },
    { key: "status", header: "Status", type: "jsx" },
    { key: "actions", header: "Actions", type: "jsx" },
  ];

  const sent = challengesSent.length > 0 && (
    <Table data={challengesSent} columns={sentColumns} compact={props.compact} />
  );
  return (
    <div>
      {!props.isReceivedFirst && sent}
      {challengesReceived.length > 0 && (
        <Table
          data={challengesReceived}
          columns={receivedColumns}
          compact={props.compact}
        />
      )}
      {props.isReceivedFirst && sent}
    </div>
  );
};

interface ChallengeActionsBoxProps extends UserRequestSystemProps {
  challenge: ReturnedRequest;
}

const ChallengeActionsBox: React.FC<ChallengeActionsBoxProps> = (props) => {
  // Destructure
  const { userId, challenge, isLoading, onAccept, onReject, onCancel } = props;

  // Loader
  if (isLoading) return <Loader />;

  if (challenge.status === "ACCEPTED") {
    return props.renderAcceptedActions?.(challenge);
  }

  if (challenge.status === "PENDING") {
    if (challenge.senderId === userId) {
      return (
        <Button
          className="w-full"
          id="cancel"
          onClick={() => onCancel({ id: challenge.id })}
        >
          <Trash2 className="mr-2 h-5 w-5" />
          Cancel
        </Button>
      );
    } else {
      return (
        <div className="grid grid-cols-2 gap-1">
          <Button
            id="accept"
            disabled={props.isAcceptDisabled}
            onClick={() => onAccept({ id: challenge.id })}
          >
            <Check className="mr-2 h-5 w-5" />
            Accept
          </Button>
          <Button id="reject" onClick={() => onReject({ id: challenge.id })}>
            <X className="mr-2 h-5 w-5" />
            Reject
          </Button>
        </div>
      );
    }
  }
  return null;
};

const ChallengeStatusBox: React.FC<{ status: UserRequestState }> = ({ status }) => {
  const className = STATUS_BOX_CLASSES[status];
  if (!className) return null;
  return <div className={className}>{capitalizeFirstLetter(status)}</div>;
};

const ChallengeInfo: React.FC<{ request: UserRequest }> = ({ request }) => {
  return (
    <div>
      <p className="font-bold">{capitalizeFirstLetter(request.type)}</p>
      <p>{request.createdAt.toDateString()}</p>
      <p>{request.createdAt.toLocaleTimeString()}</p>
      {request.type === "WAR_ALLY" && <p>Token Amount: {request.value}</p>}
      {request.type === "SPAR" && request.useRankedRules && (
        <p className="font-semibold text-blue-600">Uses Ranked Rules</p>
      )}
      {request.type === "SPAR" && request.spectatable && (
        <p className="font-semibold text-green-600">Allows Spectating</p>
      )}
    </div>
  );
};

const ChallengeUserInfo: React.FC<{ user: RequestUser }> = ({ user }) => {
  return (
    <div>
      <p className="font-bold">{user.username}</p>
      <p>
        Lvl. {user.level} {capitalizeFirstLetter(user.rank)}
      </p>
      {user.village && <p>Village: {user.village.name}</p>}
    </div>
  );
};

/** Status badge styles; states without an entry render no badge. */
const STATUS_BOX_CLASSES: Partial<Record<UserRequestState, string>> = {
  PENDING:
    "rounded-md border-2 border-amber-400 bg-amber-300 p-2 font-bold text-amber-600",
  ACCEPTED:
    "rounded-md border-2 border-green-400 bg-green-300 p-2 font-bold text-green-600",
  REJECTED: "rounded-md border-2 border-red-400 bg-red-300 p-2 font-bold text-red-600",
  CANCELLED:
    "rounded-md border-2 border-slate-400 bg-slate-300 p-2 font-bold text-slate-600",
};

export default UserRequestSystem;
