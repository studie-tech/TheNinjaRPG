import { atom } from "jotai";

/**
 * The travel link a control that names its destination, such as "Take me there", has
 * just followed. The travel page starts that trip at once and asks first for any other
 * link, so a pasted URL can never set a player out.
 */
export const confirmedTravelHrefAtom = atom<string | null>(null);
