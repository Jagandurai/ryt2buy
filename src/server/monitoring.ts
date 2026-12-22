import * as Sentry from "@sentry/node";
import { after } from "next/server";
import { scrubEvent } from "@/shared/scrub";

type Reporter = (event: string, data: Record<string, unknown>) => void;
let override: Reporter | undefined;
export const setErrorReporter = (r: Reporter | undefined) => void (override = r); // used by tests

let ready: boolean | undefined;
export function sentryOptions() {
  return {
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.APP_ENV || "development",
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0.1),
    sendDefaultPii: false,
    // No automatic instrumentation: it would record request data and connection strings.
    defaultIntegrations: false as const,
    beforeSend: scrubEvent,
    beforeSendTransaction: scrubEvent,
  };
}

function enabled() {
  if (ready === undefined) {
    ready = Boolean(process.env.SENTRY_DSN);
    if (ready) Sentry.init(sentryOptions());
  }
  return ready;
}

/** Sends one logged error. Only the fields listed here ever leave the server. */
export function reportError(name: string, data: Record<string, unknown>) {
  if (override) return override(name, data);
  if (!enabled()) return;
  const error = new Error(`${name}: ${String(data.message ?? "")}`);
  if (typeof data.stack === "string") error.stack = data.stack;
  Sentry.captureException(error, {
    tags: { event: name, requestId: String(data.requestId ?? ""), path: String(data.path ?? ""), job: String(data.job ?? data.type ?? "") },
  });
  try {
    after(() => Sentry.flush(2000).then(() => undefined));
  } catch {
    // Not inside a request: the SDK sends on its own.
  }
}

/** Times a request for performance monitoring. */
export function traced<T>(name: string, work: () => Promise<T>): Promise<T> {
  return enabled() ? Sentry.startSpan({ name, op: "http.server", forceTransaction: true }, work) : work();
}
