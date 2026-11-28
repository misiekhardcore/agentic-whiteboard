/**
 * Runs once when a Next.js server instance starts, before it answers.
 *
 * A missing stack value is a boot failure here, naming the variable, rather
 * than a connection error on the first upload or an empty broadcast later.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { readAppConfig } = await import("./server/config/appConfig");
    readAppConfig();
  }
}
