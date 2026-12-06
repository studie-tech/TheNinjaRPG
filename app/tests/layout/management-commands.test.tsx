import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { ShieldOff, Trash2, Zap } from "lucide-react";
import type { ComponentProps } from "react";
import * as client from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import Loader from "@/layout/Loader";
import { ManagementCommands } from "@/layout/profileEdit/ManagementCommands";
import { cn } from "@/libs/shadui";
import * as toast from "@/libs/toast";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

let pending: Record<string, boolean>;
let releaseResult: { success: boolean; message: string };
const release = vi.fn();
const invalidateSector = vi.fn();
const invalidateOwnerships = vi.fn();
const user = { userId: "owner", role: "OWNER" } as unknown as ComponentProps<
  typeof ManagementCommands
>["user"];

beforeEach(() => {
  installBrowserGlobals();
  vi.clearAllMocks();
  pending = {};
  releaseResult = { success: true, message: "Sector ownership cleared" };
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  const mutation = (name: string) => ({
    useMutation: (options?: {
      onSuccess?: (result: typeof releaseResult) => void | Promise<void>;
    }) => ({
      mutate: (input?: unknown) => {
        if (name === "sector") {
          release(input);
          void options?.onSuccess?.(releaseResult);
        }
      },
      isPending: !!pending[name],
    }),
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      travel: { getSectorData: { invalidate: invalidateSector } },
      village: { getSectorOwnerships: { invalidate: invalidateOwnerships } },
    }),
    caravan: { setEncounterRate: mutation("caravanRate") },
    misc: {
      getSetting: { useQuery: () => ({ data: { value: 25 } }) },
      getGlobalTavernEnabled: { useQuery: () => ({ data: true }) },
      toggleGlobalTavern: mutation("tavern"),
    },
    staff: {
      unequipAllGear: mutation("gear"),
      unequipAllJutsus: mutation("jutsus"),
      releaseSector: mutation("sector"),
    },
    profile: { awardExperienceToAll: mutation("experience") },
    skillTree: { resetAllUsersSkillPoints: mutation("skills") },
  });
  mockUserContextValue(
    () => ({ updateUser: vi.fn(), prepareUserUpdate: vi.fn() }) as never,
  );
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it.each([true, false])(
  "reports the sector command outcome when success is %s",
  async (success) => {
    releaseResult = {
      success,
      message: success ? "Sector ownership cleared" : "Sector could not be cleared",
    };
    const view = render(<ManagementCommands user={user} />);
    fireEvent.click(view.getByRole("button", { name: "Clear Sector" }));
    const dialog = await view.findByRole("dialog", { name: "Confirm Clear Sector" });
    expect(release).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Proceed" }));
    });
    await waitFor(() => expect(release).toHaveBeenCalledWith({ sector: 1 }));
    expect(toast.showMutationToast).toHaveBeenCalledWith(releaseResult);
    expect(invalidateSector).toHaveBeenCalledTimes(success ? 1 : 0);
    expect(invalidateOwnerships).toHaveBeenCalledTimes(success ? 1 : 0);
  },
);

/** The markup each command trigger is expected to render, built independently of the component. */
const expectedTrigger = (
  icon: typeof ShieldOff,
  label: string,
  isPending: boolean,
  variant: "destructive" | "default" = "destructive",
  className?: string,
) => {
  const Icon = icon;
  const { container, unmount } = render(
    // Confirm makes the button itself the dialog trigger.
    <Button
      aria-haspopup="dialog"
      variant={variant}
      disabled={isPending}
      className={cn("w-full", ["cursor-pointer", className].filter(Boolean).join(" "))}
    >
      {isPending ? (
        <Loader size={5} />
      ) : (
        <>
          <Icon className="mr-2 h-4 w-4" />
          {label}
        </>
      )}
    </Button>,
  );
  const html = container.innerHTML;
  unmount();
  return html;
};

const triggers = (view: ReturnType<typeof render>) =>
  [...view.container.querySelectorAll("button[aria-haspopup='dialog']")].map(
    (button) => button.outerHTML,
  );

it.each([
  [{}],
  [{ gear: true, experience: true }],
  [{ jutsus: true, skills: true, sector: true }],
])("renders the staff command triggers with pending state %j", (state) => {
  pending = state;
  const view = render(<ManagementCommands user={user} />);
  expect(triggers(view)).toEqual([
    expectedTrigger(ShieldOff, "Unequip All Gear", !!pending.gear),
    expectedTrigger(ShieldOff, "Unequip All Jutsus", !!pending.jutsus),
    expectedTrigger(Trash2, "Reset All Skill Trees", !!pending.skills),
    expectedTrigger(
      Zap,
      "Award Experience to All",
      !!pending.experience,
      "default",
      "w-full bg-green-500",
    ),
    expectedTrigger(Trash2, "Clear Sector", !!pending.sector),
  ]);
});
