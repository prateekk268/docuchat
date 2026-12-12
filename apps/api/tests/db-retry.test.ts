import { describe, expect, it } from "vitest";

import { connectionHint, retryUntilConnected } from "../src/db/retry.js";

const POOLER = "postgresql://postgres.ref:secret-pw@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres";
const DIRECT = "postgresql://postgres:secret-pw@db.abcdefgh.supabase.co:5432/postgres";

describe("retryUntilConnected", () => {
  it("keeps trying, backing off, until the database answers", async () => {
    const waits: number[] = [];
    const logs: string[] = [];
    let calls = 0;
    const result = await retryUntilConnected(
      "Job queue (api)",
      async () => {
        calls++;
        if (calls < 5) throw new Error("Connection terminated due to connection timeout");
        return "connected";
      },
      { connectionString: POOLER, firstDelayMs: 1000, maxDelayMs: 4000, sleep: async (ms) => void waits.push(ms), log: (m) => void logs.push(m) },
    );
    expect(result).toBe("connected");
    expect(calls).toBe(5);
    expect(waits).toEqual([1000, 2000, 4000, 4000]);
    expect(logs[0]).toBe(
      "Job queue (api): can't reach the database (Connection terminated due to connection timeout). Retrying in 1 s.",
    );
  });

  it("says once when DB_URL is the IPv6-only direct host, and never logs the password", async () => {
    const logs: string[] = [];
    let calls = 0;
    await retryUntilConnected(
      "Job queue (worker)",
      async () => {
        if (++calls < 3) throw new Error("getaddrinfo ENOTFOUND db.abcdefgh.supabase.co");
      },
      { connectionString: DIRECT, sleep: async () => undefined, log: (m) => void logs.push(m) },
    );
    expect(logs.filter((m) => m.includes("Session pooler"))).toHaveLength(1);
    expect(logs.join("\n")).not.toContain("secret-pw");
  });
});

describe("connectionHint", () => {
  it("only points at the direct Supabase host", () => {
    expect(connectionHint(DIRECT)).toContain("IPv6-only");
    expect(connectionHint(POOLER)).toBeNull();
    expect(connectionHint("not a url")).toBe("DB_URL is not a valid connection string.");
  });
});
