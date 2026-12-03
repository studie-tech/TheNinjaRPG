import { atom } from "jotai";

/**
 * The travel link a control that names its destination, such as "Take me there", has
 * just followed. The travel page starts that trip at once and asks first for any other
 * link, so a pasted URL can never set a player out. Controls record it in the link's
 * `onNavigate`, which a click that opens a new tab skips.
 */
export const confirmedTravelHrefAtom = atom<string | null>(null);
