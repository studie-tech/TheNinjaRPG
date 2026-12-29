import { expect, it } from "bun:test";
import { publicAccountStatus } from "@/layout/PublicUser";

it("names a ban only to staff and the banned player", () => {
  const banned = { isBanned: true, isSilenced: false };
  expect(publicAccountStatus(banned, true)).toBe("BANNED");
  expect(publicAccountStatus(banned)).toBe("GOOD STANDING");
  expect(publicAccountStatus({ ...banned, isSilenced: true })).toBe("SILENCED");
  expect(publicAccountStatus({ isBanned: false, isSilenced: false }, true)).toBe(
    "GOOD STANDING",
  );
});
