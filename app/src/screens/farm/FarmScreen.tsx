"use client";

import { Button } from "@/components/ui/button";
import ContentBox from "@/layout/ContentBox";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import OccupationFarming from "@/layout/OccupationFarming";
import { useRequireInVillage } from "@/utils/UserContext";
import { getTravelHref } from "@/validators/travel";

/** Render the farm screen independently of its route adapter. */
export function FarmScreen() {
  const { userData, access, deniedMessage } = useRequireInVillage("/home", {
    stayWhenDenied: true,
  });

  if (!userData) return <Loader explanation="Loading farm..." />;
  if (deniedMessage)
    return (
      <ContentBox title="Your Farm" defaultBackHref="/village">
        <p>{deniedMessage}</p>
        <Button asChild className="mt-3">
          <Link href={getTravelHref({ sector: userData.village?.sector })}>
            Travel home
          </Link>
        </Button>
      </ContentBox>
    );
  if (!access) return <Loader explanation="Accessing farm..." />;

  return <OccupationFarming defaultBackHref="/home" />;
}
