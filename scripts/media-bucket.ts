import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { firstOf, optional } from "@v2/config/env/read";

const repositoryRoot = fileURLToPath(new URL("..", import.meta.url));

for (const name of [".env", ".env.local"]) {
  const path = join(repositoryRoot, name);
  if (existsSync(path)) process.loadEnvFile(path);
}

const storageUrl = firstOf(process.env, ["MEDIA_STORAGE_URL", "SUPABASE_URL"])?.replace(/\/+$/, "");
const serviceKey = firstOf(process.env, ["SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY"]);
const bucket = optional(process.env, "MEDIA_BUCKET", "media");

if (storageUrl === undefined || storageUrl.length === 0 || serviceKey === undefined) {
  console.error(
    "MEDIA_STORAGE_URL (or SUPABASE_URL) and SUPABASE_SECRET_KEY must be set before the media bucket can be created.",
  );
  process.exit(1);
}

const response = await fetch(`${storageUrl}/storage/v1/bucket`, {
  method: "POST",
  headers: {
    authorization: `Bearer ${serviceKey}`,
    apikey: serviceKey,
    "content-type": "application/json",
  },
  body: JSON.stringify({ id: bucket, name: bucket, public: false }),
});

const body = await response.text();

if (response.ok) {
  console.info(`Created the private "${bucket}" bucket.`);
  process.exit(0);
}

if (/already exists/i.test(body)) {
  console.info(`The "${bucket}" bucket already exists.`);
  process.exit(0);
}

console.error(`Creating the "${bucket}" bucket failed with status ${response.status}: ${body}`);
process.exit(1);
