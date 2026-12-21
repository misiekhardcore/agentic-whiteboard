import { fileURLToPath } from "node:url";

import { loadEnvironment } from "@v2/config/env";
import type { NextConfig } from "next";

loadEnvironment(fileURLToPath(new URL("../../", import.meta.url)));

const allowedDevOrigins = process.env.ALLOWED_DEV_ORIGINS?.split(",")
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0);

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: fileURLToPath(new URL("../../", import.meta.url)),
  transpilePackages: [
    "@v2/capabilities",
    "@v2/config",
    "@v2/contracts",
    "@v2/db",
    "@v2/help-docs",
    "@v2/secrets",
  ],
  serverExternalPackages: ["pg", "tldraw"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  ...(allowedDevOrigins === undefined ? {} : { allowedDevOrigins }),
};

export default nextConfig;
