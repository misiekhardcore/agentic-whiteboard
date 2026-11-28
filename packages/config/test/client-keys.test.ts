import { describe, expect, it } from "vitest";

import { findServerKeyLeaks, isClientModule } from "../security/client-keys";

describe("isClientModule", () => {
  it("sees the directive under a leading comment", () => {
    expect(isClientModule('/* the editor */\n"use client";\n\nexport const a = 1;\n')).toBe(true);
    expect(isClientModule("'use client'\n")).toBe(true);
  });

  it("does not mistake a server module or a quoted string for one", () => {
    expect(isClientModule('import "server-only";\nexport const a = 1;\n')).toBe(false);
    expect(isClientModule('export const hint = "use client";\n')).toBe(false);
  });
});

describe("findServerKeyLeaks", () => {
  it("names a client module that reads the server key", () => {
    const leaks = findServerKeyLeaks({
      modules: [
        {
          path: "apps/web/app/(app)/upload/client.ts",
          text: ['"use client";', "export const key = process.env.SUPABASE_SECRET_KEY;"].join("\n"),
        },
      ],
    });

    expect(leaks).toHaveLength(1);
    expect(leaks[0]).toContain("apps/web/app/(app)/upload/client.ts");
    expect(leaks[0]).toContain("SUPABASE_SECRET_KEY");
  });

  it("leaves a server module that reads it alone", () => {
    expect(
      findServerKeyLeaks({
        modules: [
          {
            path: "apps/web/src/server/media.ts",
            text: "export const key = process.env.SUPABASE_SECRET_KEY;",
          },
        ],
      }),
    ).toEqual([]);
  });

  it("names a client module that reads the Realtime signing key", () => {
    const leaks = findServerKeyLeaks({
      modules: [
        {
          path: "apps/web/app/realtime/client.ts",
          text: '"use client";\nexport const key = process.env.SUPABASE_JWT_PRIVATE_KEY;',
        },
      ],
    });

    expect(leaks).toHaveLength(1);
    expect(leaks[0]).toContain("SUPABASE_JWT_PRIVATE_KEY");
  });

  it("still catches the legacy names, which a regression would reintroduce", () => {
    const leaks = findServerKeyLeaks({
      modules: [
        {
          path: "apps/web/app/legacy/client.ts",
          text: '"use client";\nexport const key = process.env.SUPABASE_SERVICE_ROLE_KEY;',
        },
      ],
    });

    expect(leaks).toHaveLength(1);
    expect(leaks[0]).toContain("SUPABASE_SERVICE_ROLE_KEY");
  });

  it("leaves the browser-safe key alone", () => {
    expect(
      findServerKeyLeaks({
        modules: [
          {
            path: "apps/web/app/realtime/client.ts",
            text: '"use client";\nconst url = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;',
          },
        ],
      }),
    ).toEqual([]);
  });

  it("catches a key pasted into a client module", () => {
    const leaks = findServerKeyLeaks({
      modules: [
        {
          path: "apps/web/app/upload/client.ts",
          text: '"use client";\nconst key = "sb_secret_abc123";',
        },
      ],
    });

    expect(leaks).toHaveLength(1);
    expect(leaks[0]).toContain("pasted");
  });

  it("catches the real secret value inside a built client bundle", () => {
    const leaks = findServerKeyLeaks({
      secrets: ["service-role-value-that-must-not-ship"],
      bundles: [
        {
          path: ".next/static/chunks/app/page-abc.js",
          text: 'const a="service-role-value-that-must-not-ship";',
        },
      ],
    });

    expect(leaks).toHaveLength(1);
    expect(leaks[0]).toContain(".next/static/chunks/app/page-abc.js");
  });

  it("passes a clean build", () => {
    expect(
      findServerKeyLeaks({
        secrets: ["service-key"],
        modules: [{ path: "a.tsx", text: '"use client";\nexport const x = 1;' }],
        bundles: [{ path: ".next/static/app.js", text: 'const a="public";' }],
      }),
    ).toEqual([]);
  });
});
