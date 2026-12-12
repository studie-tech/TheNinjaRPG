import { expect, it } from "bun:test";
import { decodeStaffAuditChanges } from "@/libs/staffAudit";

it("decodes array and encoded legacy diffs with only explicit game fields", () => {
  const changes = [
    'Updated: {"role":"CONTENT","staffAccount":true,"money":100,"email":"secret","reason":"private","questData":{"security":"hidden"}}',
    "Reason: private",
    "Adjusted Seichi Silver by -2",
  ];
  expect(decodeStaffAuditChanges(changes)).toEqual(
    decodeStaffAuditChanges(JSON.stringify(changes)),
  );
  expect(decodeStaffAuditChanges(changes)).toEqual([
    { label: "Updated: role", value: "CONTENT" },
    { label: "Updated: staffAccount", value: "true" },
    { label: "Updated: money", value: "100" },
    { label: "Recorded action", value: "Adjusted Seichi Silver by -2" },
  ]);
});
it("rejects malformed, arbitrary structured and private legacy data", () => {
  for (const value of [
    "{bad",
    null,
    { email: "secret" },
    { action: "CREATE_AUCTION", details: { reason: "secret" } },
    ["Reskin update rejected by AI: private"],
  ])
    expect(decodeStaffAuditChanges(value)).toEqual([]);
});
it("projects archived applied facts without exposing archived private fields", () => {
  const details = decodeStaffAuditChanges({
    staffAudit: {
      kind: "SILVER_ADJUSTMENT",
      privateReason: "secret",
      changes: [
        { field: "seichiSilver", before: null, after: 5 },
        { field: "email", before: null, after: "secret" },
      ],
      assets: [
        { type: "item", definitionId: "item-1", quantity: 2, privateReason: "secret" },
      ],
    },
  });
  expect(details).toEqual([
    { label: "Archived event type", value: "SILVER_ADJUSTMENT" },
    { label: "seichiSilver", value: "null → 5" },
    { label: "item", value: "item-1 × 2" },
  ]);
  expect(JSON.stringify(details)).not.toContain("secret");
});

it("retains positional inventory names and honestly labels missing deletion values", () => {
  expect(
    decodeStaffAuditChanges([
      'Added: {"items":{"1":"Steel Kunai"},"jutsus":["Water Dragon"],"reason":"secret"}',
      'Updated: {"items":{"0":"Smoke Bomb"},"rank":"ELITE JONIN"}',
      'Deleted: {"items":{}}',
    ]),
  ).toEqual([
    { label: "Added: items.1", value: "Steel Kunai" },
    { label: "Added: jutsus.0", value: "Water Dragon" },
    { label: "Updated: items.0", value: "Smoke Bomb" },
    { label: "Updated: rank", value: "ELITE JONIN" },
    {
      label: "Deleted: items",
      value: "Removed entries (names and quantities not recorded)",
    },
  ]);
});

it.each([
  "Item Steel Kunai lvl 2 -> 4",
  "Jutsu Fire Palm lvl 3 -> 6",
  "Jutsu Fire Palm reskin None -> Blue Flame",
  "Evolved Kunai into Steel Kunai",
  "Sold item: Smoke Bomb for 20 ryo",
  "Removed bloodline White Tiger from pool",
  "Bloodline Swapped from White Tiger to Red Dragon",
  "Diamond bloodline swap from no bloodline to Red Dragon",
  "Diamond Federal Support ended: bloodline reverted from Red Dragon to White Tiger",
  "Bloodline Purchased: White Tiger",
  "Pity roll for S: White Tiger",
  "Bloodline Removed",
  "SageMode Removed",
  "Bloodline swap (free SILVER - 30 days)",
  "Reskin created for White Tiger: Snow Leopard",
  "Created reskin of Fire Palm for Blue Flame",
  "Cloned from Fire Palm",
  "Insert badge: Battle Champion",
  "Remove badge: Battle Champion",
  "Transferred 2 level(s) from Fire Palm (new level: 1) to Water Dragon (new level: 4).  Used free transfer.",
  "Transferred 2 level(s) from Fire Palm (new level: 1) to Water Dragon (new level: 4). ",
  "Adjusted Seichi Silver by -3.5",
  "Awarded 20 experience points",
  "Mass awarded 20 experience points to all users",
  "Purchased 3 reputation for 300 ryo",
])("retains the recorded operation: %s", (change) => {
  expect(decodeStaffAuditChanges([change])).toEqual([
    { label: "Recorded action", value: change.trimEnd() },
  ]);
});

it("decodes JSON-string auction facts without exposing arbitrary metadata", () => {
  const payload = JSON.stringify({
    action: "CREATE_AUCTION",
    userItemId: "escrow-copy",
    originalUserItemId: "original-copy",
    itemId: "kunai",
    quantity: 3,
    startingPrice: 15,
    rawData: { email: "secret@example.test" },
    reason: "secret",
  });
  const facts = [
    { label: "Recorded auction action", value: "CREATE_AUCTION" },
    { label: "userItemId", value: "escrow-copy" },
    { label: "originalUserItemId", value: "original-copy" },
    { label: "itemId", value: "kunai" },
    { label: "quantity", value: "3" },
    { label: "startingPrice", value: "15" },
  ];
  expect(decodeStaffAuditChanges(payload)).toEqual(facts);
  expect(decodeStaffAuditChanges([payload])).toEqual(facts);
  expect(decodeStaffAuditChanges(JSON.stringify([payload]))).toEqual(facts);
  expect(
    decodeStaffAuditChanges({
      action: "ACCEPT",
      details: {
        ownerId: "seller-id",
        requestedQuantity: 3,
        ryo: 10,
        reason: "secret",
      },
    }),
  ).toEqual([
    { label: "Recorded auction action", value: "ACCEPT" },
    { label: "ownerId", value: "seller-id" },
    { label: "requestedQuantity", value: "3" },
    { label: "ryo", value: "10" },
  ]);
  expect(
    decodeStaffAuditChanges({
      action: "RAISE_BID",
      auctionId: "listing-id",
      previousAmount: 10,
      newAmount: 15,
    }),
  ).toEqual([
    { label: "Recorded auction action", value: "RAISE_BID" },
    { label: "auctionId", value: "listing-id" },
    { label: "previousAmount", value: "10" },
    { label: "newAmount", value: "15" },
  ]);
});

it("preserves archived copy lineage and explicit quantities without turning deltas into prior balances", () => {
  expect(
    decodeStaffAuditChanges({
      staffAudit: {
        kind: "ITEM_SPLIT",
        privateReason: "secret",
        changes: [
          { field: "money", effect: "delta", before: null, after: -5 },
          { field: "auctionPrice", effect: "price", before: null, after: 12 },
          { field: "privateReason", before: null, after: "secret" },
        ],
        assets: [
          {
            type: "item",
            operation: "transfer",
            definitionId: "kunai-id",
            name: "Steel Kunai",
            quantity: 3,
            instanceId: "destination-copy",
            sourceInstanceId: "source-copy",
            quantityBefore: 0,
            quantityAfter: 3,
            privateReason: "secret",
          },
        ],
      },
    }),
  ).toEqual([
    { label: "Archived event type", value: "ITEM_SPLIT" },
    { label: "money", value: "Recorded change: -5" },
    { label: "auctionPrice", value: "Recorded price: 12" },
    { label: "item (transfer)", value: "kunai-id × 3" },
    { label: "item name", value: "Steel Kunai" },
    { label: "item instanceId", value: "destination-copy" },
    { label: "item sourceInstanceId", value: "source-copy" },
    { label: "item quantityBefore", value: "0" },
    { label: "item quantityAfter", value: "3" },
  ]);
});

it("omits private profile fields, malformed templates and arbitrary nested payloads", () => {
  expect(
    decodeStaffAuditChanges([
      'Updated: {"reason":"secret","email":"private@example.test","ip":"127.0.0.1","nindo":"secret","password":"secret","rawData":{"money":50},"items":{"0":{"reason":"secret"}}}',
      "Reason: secret",
      "Rejected reason: secret",
      "Item support@example.test lvl 1 -> 2",
      "Awarded 20 experience points\nsecret",
      '{"action":"UNKNOWN","amount":30,"privateReason":"secret"}',
      '{"action":"CREATE","privateReason":"secret"}',
      '{"userItemId":"copy-id","response":{"message":"secret"}}',
      "Merged 3 item stacks",
    ]),
  ).toEqual([]);
});

it("bounds malformed and oversized data as well as output from every payload shape", () => {
  for (const value of [null, 5, true, {}, "{", "x".repeat(200_001)])
    expect(decodeStaffAuditChanges(value)).toEqual([]);
  expect(
    decodeStaffAuditChanges([
      "Updated: {",
      `Updated: ${"{".repeat(200)}`,
      `Item ${"a".repeat(192)} lvl 1 -> 2`,
      "Awarded 2 experience points".repeat(1000),
    ]),
  ).toEqual([]);
  const asset = { type: "item", definitionId: "kunai", quantity: 3 };
  expect(
    decodeStaffAuditChanges({
      staffAudit: {
        changes: [{ field: "money", after: Number.NaN }],
        assets: [
          { ...asset, quantity: Number.POSITIVE_INFINITY },
          { ...asset, definitionId: null },
          { ...asset, type: "privateReason" },
        ],
      },
    }),
  ).toEqual([]);
  expect(decodeStaffAuditChanges(Array(200).fill("Bloodline Removed"))).toHaveLength(
    100,
  );
  expect(
    decodeStaffAuditChanges({ staffAudit: { assets: Array(200).fill(asset) } }),
  ).toHaveLength(100);
  expect(
    decodeStaffAuditChanges(
      Array(200).fill('{"action":"RAISE_BID","amount":10,"newAmount":15}'),
    ),
  ).toHaveLength(100);
});
