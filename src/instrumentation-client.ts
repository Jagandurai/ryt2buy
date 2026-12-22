import { scrubEvent } from "@/shared/scrub";

// Browser errors for the admin portal and any future storefront. Off unless a DSN is set.
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) {
  void import("@sentry/browser").then((Sentry) =>
    Sentry.init({
      dsn,
      environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || "development",
      tracesSampleRate: 0.1,
      integrations: (defaults) => [...defaults.filter((i) => i.name !== "Breadcrumbs"), Sentry.browserTracingIntegration()],
      beforeSend: scrubEvent,
      beforeSendTransaction: scrubEvent,
    }),
  );
}
