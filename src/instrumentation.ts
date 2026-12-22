/** Errors thrown while Next renders pages (API errors are reported by the router). */
export async function onRequestError(error: unknown, request: { path: string; method: string }) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { log } = await import("./server/log");
  log("error", "page_error", { method: request.method, path: request.path.split("?")[0], message: (error as Error)?.message, stack: (error as Error)?.stack });
}
