/** Tags sharing one AP-denial cooldown bucket; the longest configured member lock applies. */
export const SHARED_COOLDOWN_GROUPS: readonly (readonly string[])[] = [
  ["stun", "puppet"],
];
