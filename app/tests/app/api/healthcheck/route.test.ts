import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { sql } from "drizzle-orm";
import { GET } from "@/app/api/healthcheck/route";
import { badge, userData } from "@/drizzle/schema";
import { listDatabaseColumns } from "@/queries/healthcheck";
import { findMissingColumn } from "@/server/utils/healthcheck";
import { restoreEnvAfterEach } from "../../../setup/env";
import { insertUsers } from "../../../setup/factories";
import { resetServerModuleStubs, stubProfile } from "../../../setup/serverModules";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

restoreEnvAfterEach("UPTIME_ROBOT_SECRET");

const shellOrigin = "capacitor://localhost";

const shellRequest = new Request("https://localhost/api/healthcheck?t=1", {
  headers: { origin: shellOrigin },
});

const readinessRequest = (token = "test-token") =>
  new Request("https://localhost/api/healthcheck?readiness=1", {
    headers: { authorization: `Bearer ${token}` },
  });

beforeEach(() => {
  process.env.UPTIME_ROBOT_SECRET = "test-token";
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  resetServerModuleStubs();
});

it("answers OK with the shell's CORS header while a user row is readable", async () => {
  stubProfile("findUserDataForGET", () => Promise.resolve({ username: "user" }));
  const response = await GET(shellRequest);
  expect(response.status).toBe(200);
  expect(await response.json()).toBe("OK");
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe(shellOrigin);
});

it("answers 404 with the shell's CORS header when no user exists", async () => {
  stubProfile("findUserDataForGET", () => Promise.resolve(undefined));
  const response = await GET(shellRequest);
  expect(response.status).toBe(404);
  expect(response.ok).toBe(false);
  expect(await response.json()).toBe("User not found");
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe(shellOrigin);
});

it("answers 500 with the shell's CORS header when the read fails", async () => {
  stubProfile("findUserDataForGET", () => Promise.reject(new Error("database down")));
  const response = await GET(shellRequest);
  expect(response.status).toBe(500);
  expect(await response.json()).toBe("Internal server error");
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe(shellOrigin);
});

it("rejects invalid credentials and a missing configuration before reading users", async () => {
  const lookup = vi.fn(() => Promise.resolve(undefined));
  stubProfile("findUserDataForGET", lookup);
  expect((await GET(readinessRequest("wrong"))).status).toBe(401);
  delete process.env.UPTIME_ROBOT_SECRET;
  expect((await GET(readinessRequest("undefined"))).status).toBe(401);
  expect(lookup).not.toHaveBeenCalled();
});

describeWithDatabase("database readiness", () => {
  beforeEach(async () => {
    await resetTables(userData, badge);
  });

  it("fits the HTTP row limit and allows a migration ahead of the application", async () => {
    const tables = await listDatabaseColumns(await getTestDatabase());
    expect(tables.length).toBeLessThanOrEqual(1000);
    expect(
      findMissingColumn([...tables, { tableName: "FutureTable", columnNames: ["id"] }]),
    ).toBeUndefined();
  });

  it("requires a user and detects a missing column even when native launch succeeds", async () => {
    expect((await GET(readinessRequest())).status).toBe(503);
    await insertUsers([{ userId: "probe", username: "Probe" }]);
    const db = await getTestDatabase();
    await db.execute(
      sql`ALTER TABLE Badge RENAME COLUMN description TO pendingDescription`,
    );
    try {
      expect((await GET(shellRequest)).status).toBe(200);
      const response = await GET(readinessRequest());
      expect(response.status).toBe(503);
      expect(response.headers.get("Cache-Control")).toContain("no-store");
      expect(await response.json()).toBe("Unavailable");
      expect(console.error).toHaveBeenCalledWith(
        "Database readiness failed. Missing column",
        "Badge.description",
      );
    } finally {
      await db.execute(
        sql`ALTER TABLE Badge RENAME COLUMN pendingDescription TO description`,
      );
    }

    const recovered = await GET(readinessRequest());
    expect(recovered.status).toBe(200);
    expect(recovered.headers.get("Cache-Control")).toContain("no-store");
    expect(await recovered.json()).toBe("OK");
  });

  it("keeps database errors out of the readiness response", async () => {
    stubProfile("findUserDataForGET", () => Promise.reject(new Error("database down")));
    const response = await GET(readinessRequest());
    expect(response.status).toBe(503);
    expect(await response.json()).toBe("Unavailable");
  });
});
