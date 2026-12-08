export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { readAppConfig } = await import("./server/config/appConfig");
    readAppConfig();
  }
}
