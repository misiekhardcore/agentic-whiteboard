import { fileURLToPath } from "node:url";

import { loadEnvironment } from "@v2/config/env";
import type { NextConfig } from "next";

loadEnvironment(fileURLToPath(new URL("../../", import.meta.url)));

const distDir = process.env.NEXT_DIST_DIR?.trim();

const allowedDevOrigins = process.env.ALLOWED_DEV_ORIGINS?.split(",")
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0);

const nextConfig: NextConfig = {
  transpilePackages: ["@v2/capabilities", "@v2/config", "@v2/contracts", "@v2/db"],
  ...(distDir === undefined || distDir.length === 0 ? {} : { distDir }),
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
