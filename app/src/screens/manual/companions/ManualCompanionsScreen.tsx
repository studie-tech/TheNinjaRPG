"use client";

import { FilePlus } from "lucide-react";
import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  PET_ABILITY_SLOTS_BY_RARITY,
  PET_OPTION_COUNTS,
  PET_SANCTUARY_NAME,
  PetRarities,
  PetRoles,
} from "@/drizzle/constants";
import { useNavigationRouter } from "@/hooks/navigation";
import ContentBox from "@/layout/ContentBox";
import Loader from "@/layout/Loader";
import Table from "@/layout/Table";
import { CreateSpeciesModal } from "@/screens/manual/companions/SpeciesEditor";
import { canChangeContent } from "@/utils/permissions";
import { capitalizeFirstLetter } from "@/utils/string";
import { useUserDataSelector } from "@/utils/UserContext";

/** Public species catalogue with the same role-gated controls as other Manual pages. */
export function ManualCompanionsScreen() {
  const { data: userData } = useUserDataSelector((u) => ({ role: u.role }));
  const router = useNavigationRouter();
  const [isCreating, setIsCreating] = useState(false);
  const [search, setSearch] = useState("");
  const [rarity, setRarity] = useState("ALL");
  const [role, setRole] = useState("ALL");
  const { data: species, isPending, error, refetch } = api.petSpecies.getAll.useQuery();
  const canEdit = !!userData && canChangeContent(userData.role);
  const filtered = species?.filter(
    (entry) =>
      (rarity === "ALL" || entry.rarity === rarity) &&
      (role === "ALL" || entry.role === role) &&
      `${entry.name} ${entry.description}`.toLowerCase().includes(search.toLowerCase()),
  );
  const rows = filtered?.map((entry) => {
    const slots = PET_ABILITY_SLOTS_BY_RARITY[entry.rarity];
    return {
      ...entry,
      slots,
      species: (
        <>
          <strong>{entry.name}</strong>
          <p className="text-muted-foreground mt-1 break-words">{entry.description}</p>
          {/* Narrow containers hide the detail columns, so repeat them under the name. */}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 @xl:hidden">
            <span>
              {capitalizeFirstLetter(entry.rarity)} ·{" "}
              {capitalizeFirstLetter(entry.role)} · {slots} jutsu slots
            </span>
            <SanctuaryStatus isActive={entry.isActive} />
          </div>
        </>
      ),
      status: <SanctuaryStatus isActive={entry.isActive} />,
    };
  });
  const detailColumn = "hidden @xl:table-cell";

  return (
    <ContentBox
      title="Companion Species"
      subtitle="Species, rarity, playstyle and authored companion defaults"
      defaultBackHref="/manual"
      topRightContent={
        canEdit ? (
          <Button onClick={() => setIsCreating(true)}>
            <FilePlus className="mr-2 h-4 w-4" />
            New species
          </Button>
        ) : undefined
      }
    >
      <p className="mb-4 text-sm">
        Each companion receives an AI-generated portrait shaped by its species,
        appearance choices and evolution rank. Retired species remain with existing
        companions, but are no longer offered at the sanctuary. Rarity sets jutsu
        capacity; species can also provide default moves, AI instructions and passive
        skills for eligible battles.
      </p>
      <p className="mb-4 text-sm">
        <strong>Daily roll:</strong> the {PET_SANCTUARY_NAME} on Wake Island offers each
        player {PET_OPTION_COUNTS.NONE} of these species per UTC day (up to{" "}
        {PET_OPTION_COUNTS.DIAMOND} with federal support), picked at random and weighted
        by rarity, so Epic and Legendary species can take many days to appear.
      </p>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <Input
          aria-label="Search companion species"
          placeholder="Search species or description"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="sm:flex-1"
        />
        <Select value={rarity} onValueChange={setRarity}>
          <SelectTrigger aria-label="Filter species by rarity" className="sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All rarities</SelectItem>
            {PetRarities.map((value) => (
              <SelectItem key={value} value={value}>
                {capitalizeFirstLetter(value)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={role} onValueChange={setRole}>
          <SelectTrigger aria-label="Filter species by role" className="sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All roles</SelectItem>
            {PetRoles.map((value) => (
              <SelectItem key={value} value={value}>
                {capitalizeFirstLetter(value)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {isPending ? (
        <Loader explanation="Loading companion species" />
      ) : error ? (
        <div role="alert">
          <p>Could not load companion species. {error.message}</p>
          <Button variant="outline" className="mt-2" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : !rows?.length ? (
        <p>No companion species match your filters.</p>
      ) : (
        <div className="@container">
          <Table
            data={rows}
            columns={[
              { key: "species", header: "Species", type: "jsx" },
              {
                key: "rarity",
                header: "Rarity",
                type: "capitalized",
                className: detailColumn,
              },
              {
                key: "role",
                header: "Role",
                type: "capitalized",
                className: detailColumn,
              },
              {
                key: "slots",
                header: "Jutsu slots",
                type: "string",
                className: detailColumn,
              },
              {
                key: "status",
                header: "Sanctuary",
                type: "jsx",
                className: detailColumn,
              },
            ]}
            buttons={
              canEdit
                ? [
                    {
                      label: "Edit",
                      ariaLabel: (entry) => `Edit ${entry.name}`,
                      onClick: (entry) =>
                        router.push(`/manual/companions/edit/${entry.id}`),
                    },
                  ]
                : undefined
            }
          />
        </div>
      )}
      {isCreating && canEdit && <CreateSpeciesModal setIsOpen={setIsCreating} />}
    </ContentBox>
  );
}

/** Active species are only obtainable through the sanctuary's daily roll. */
function SanctuaryStatus({ isActive }: { isActive: boolean }) {
  return (
    <Badge variant="outline" className="gap-1.5 font-normal whitespace-nowrap">
      <span
        aria-hidden
        className={`h-2 w-2 shrink-0 rounded-full ${isActive ? "bg-green-500" : "bg-muted-foreground"}`}
      />
      {isActive ? "Daily roll" : "Retired"}
    </Badge>
  );
}
