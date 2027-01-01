import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const repositoryRoot = fileURLToPath(new URL("../../../", import.meta.url));
const policy = readFileSync(join(repositoryRoot, "supabase", "utils", "realtime-rls.sql"), "utf8");

const statements = policy
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n");

describe("realtime.messages policy", () => {
  it("grants SELECT to a listener and nothing else", () => {
    expect(policy).toMatch(/CREATE POLICY[\s\S]*?ON realtime\.messages\s+FOR SELECT/);
    expect(policy).not.toMatch(/ON realtime\.messages\s+FOR (INSERT|UPDATE|DELETE|ALL)/);
    expect(policy).not.toMatch(/GRANT\s+(INSERT|UPDATE|DELETE|ALL)[^;]*ON realtime\.messages/i);
  });

  it("only answers broadcast messages", () => {
    expect(policy).toContain("extension = 'broadcast'");
  });

  it("compares the topic to the token's sub as text, not through auth.uid()", () => {
    expect(statements).toContain("(current_setting('request.jwt.claims', true)::jsonb ->> 'sub')");
    expect(statements).toContain("realtime.topic() = 'app:user:' ||");
    expect(statements).not.toContain("auth.uid(");
  });

  it("asks about organization membership only through the one function", () => {
    expect(statements).toContain("app_private.is_org_member(");
    expect(statements).toContain("realtime.topic() LIKE 'app:org:%'");
    expect(statements.indexOf("is_org_member(")).toBeLessThan(statements.indexOf("CREATE POLICY"));
  });

  it("turns public channel access off, or the policy is never consulted", () => {
    expect(policy).toMatch(/private_only = true/);
  });
});
