import { useNavigationRouter } from "@/hooks/navigation";
import { hasInAppPreviousEntry } from "@/utils/routing";

/**
 * Go back inside the game, which keeps history and list state. An entry that came from
 * elsewhere leads to `fallbackHref` instead, or nowhere without one.
 */
export const useGoBack = (fallbackHref?: string) => {
  const router = useNavigationRouter();
  return () => {
    if (hasInAppPreviousEntry()) router.back();
    else if (fallbackHref) router.push(fallbackHref);
  };
};
