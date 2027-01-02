import { Swords } from "lucide-react";
import { IMG_ARENA_MODE_ARENA } from "@/drizzle/constants";
import Image from "@/layout/Image";

/** Cover the reserved field while battle data, the renderer and assets become ready. */
export function CombatLoading({ explanation }: { explanation: string }) {
  return (
    <div
      role="status"
      className="relative isolate flex h-full min-h-32 flex-col items-center justify-center gap-3 overflow-hidden bg-[#101c2c] py-6 text-[#f3ce8e]"
    >
      <Image
        alt=""
        src={IMG_ARENA_MODE_ARENA}
        width={960}
        height={540}
        className="absolute inset-0 -z-10 size-full object-cover opacity-25"
      />
      <div className="relative rounded-full border border-amber-100/30 bg-slate-950/75 p-4">
        <Swords aria-hidden className="size-7" />
        <span className="absolute inset-0 rounded-full border-2 border-transparent border-t-amber-200 motion-safe:animate-spin" />
      </div>
      <span className="font-serif text-xl font-bold text-amber-50">{explanation}</span>
    </div>
  );
}
