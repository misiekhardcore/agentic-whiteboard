import { join } from "node:path";

function environmentFiles(nodeEnv: string | undefined): string[] {
  const files: string[] = [];
  if (nodeEnv !== undefined && nodeEnv.length > 0) files.push(`.env.${nodeEnv}.local`);
  if (nodeEnv !== "test") files.push(".env.local");
  if (nodeEnv !== undefined && nodeEnv.length > 0) files.push(`.env.${nodeEnv}`);
  files.push(".env");
  return files;
}

export function loadEnvironment(directory: string): void {
  const nodeEnv = process.env.NODE_ENV;

  for (const name of environmentFiles(nodeEnv)) {
    try {
      process.loadEnvFile(join(directory, name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
  }
}
