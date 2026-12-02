import { api } from "@/app/_trpc/client";
import { getSavedKessenGauntlet } from "@/deltas/kessenGauntlet";

/** Keep the staff configuration and player Circuit listing aligned after a confirmed save. */
export const useKessenGauntlet = () => {
  const utils = api.useUtils();
  return api.kessenGauntlet.save.useMutation({
    onSuccess: async (result, input) => {
      if (!result.success || !("configuration" in result)) return;
      utils.kessenGauntlet.get.setData(undefined, (current) =>
        getSavedKessenGauntlet(current, input.revision, {
          configuration: result.configuration,
          revision: result.revision,
        }),
      );
      await utils.kessen.getHub.invalidate();
    },
  });
};
