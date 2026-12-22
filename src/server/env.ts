import { z } from "zod";

const bool = (fallback: boolean) => z.enum(["true", "false"]).default(fallback ? "true" : "false").transform((v) => v === "true");
const num = (fallback: number) => z.coerce.number().positive().default(fallback);
const opt = z.string().optional();

const schema = z.object({
  APP_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
  MONGODB_URI: z.string().min(1),
  MONGODB_DB: z.string().min(1),
  AUTH_SECRET: z.string().min(32),
  MFA_ENCRYPTION_KEY: z.string().min(32).optional(),
  APP_URL: z.url().default("http://localhost:3000"),
  CLOUDINARY_URL: opt,
  CLOUDINARY_FOLDER: z.string().default("store"),
  MAX_IMAGE_MB: num(10),
  MAX_VIDEO_MB: num(100),
  MAX_VIDEO_SECONDS: num(120),
  RAZORPAY_KEY_ID: opt,
  RAZORPAY_KEY_SECRET: opt,
  RAZORPAY_WEBHOOK_SECRET: opt,
  EMAIL_FROM: opt,
  EMAIL_REPLY_TO: opt,
  RESEND_API_KEY: opt,
  SMTP_URL: opt,
  ADMIN_NOTIFY_EMAIL: opt,
  GOOGLE_CLIENT_ID: opt,
  GOOGLE_CLIENT_SECRET: opt,
  UPSTASH_REDIS_REST_URL: opt,
  UPSTASH_REDIS_REST_TOKEN: opt,
  REDIS_KEY_PREFIX: opt,
  CACHE_ENABLED: bool(true),
  CACHE_PRODUCTS_TTL_SECONDS: num(300),
  CACHE_CATEGORIES_TTL_SECONDS: num(600),
  CACHE_SETTINGS_TTL_SECONDS: num(300),
  CACHE_CONTENT_TTL_SECONDS: num(60), // home page and banners, which have start and end times
  CACHE_DASHBOARD_TTL_SECONDS: num(60),
  RATE_LIMIT_ENABLED: bool(true),
  SENTRY_DSN: opt,
  SENTRY_ENVIRONMENT: opt,
  SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0.1),
  CRON_SECRET: z.string().min(16).optional(),
  JOB_MAX_RETRIES: num(5),
  UNPAID_ORDER_TTL_MINUTES: num(30),
  PAYMENT_RECONCILIATION_ENABLED: bool(true),
  ADMIN_SESSION_HOURS: num(8),
  ADMIN_IDLE_MINUTES: num(30),
  ADMIN_REQUIRE_MFA: bool(false),
  SESSION_TTL_HOURS: num(720),
});

export type Env = z.infer<typeof schema>;

/** Accepts the alternative variable names used by hosting guides. */
function withAliases(source: Record<string, string | undefined>) {
  // Empty strings in .env files mean "not set".
  const raw: Record<string, string | undefined> = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ""));
  raw.MONGODB_DB ??= raw.MONGODB_DB_NAME;
  raw.APP_URL ??= raw.APP_ORIGIN;
  raw.CLOUDINARY_FOLDER ??= raw.CLOUDINARY_FOLDER_PREFIX;
  raw.EMAIL_FROM ??= raw.SMTP_FROM;
  raw.EMAIL_REPLY_TO ??= raw.SMTP_REPLY_TO;
  const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret } = raw;
  if (cloud && key && secret) raw.CLOUDINARY_URL ??= `cloudinary://${key}:${secret}@${cloud}`;
  if (raw.SMTP_HOST && raw.SMTP_USER && raw.SMTP_PASS) {
    const port = raw.SMTP_PORT ?? "465";
    const login = `${encodeURIComponent(raw.SMTP_USER)}:${encodeURIComponent(raw.SMTP_PASS)}`;
    raw.SMTP_URL ??= `${port === "465" ? "smtps" : "smtp"}://${login}@${raw.SMTP_HOST}:${port}`;
  }
  if (raw.VERCEL_ENV === "production") raw.APP_ENV ??= "production";
  if (raw.NODE_ENV === "test") raw.APP_ENV ??= "test";
  return raw;
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  const parsed = schema.safeParse(withAliases(source));
  if (!parsed.success) throw new Error(`Invalid environment: ${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`);
  const e = parsed.data;
  if (e.APP_ENV === "test" && !/test/i.test(e.MONGODB_DB)) {
    throw new Error('Invalid environment: tests must use a database whose name contains "test".');
  }
  if (e.APP_ENV === "production") {
    const missing: string[] = (["CRON_SECRET", "CLOUDINARY_URL", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"] as const).filter((k) => !e[k]);
    if (!e.APP_URL.startsWith("https://")) missing.push("APP_URL (https)");
    if (/test|dev/i.test(e.MONGODB_DB)) missing.push("MONGODB_DB (a production database)");
    if (e.RAZORPAY_KEY_ID && !e.RAZORPAY_WEBHOOK_SECRET) missing.push("RAZORPAY_WEBHOOK_SECRET");
    if (missing.length) throw new Error(`Invalid production environment. Set: ${missing.join(", ")}`);
  }
  return e;
}

let cached: Env | undefined;
export const env = () => (cached ??= parseEnv(process.env));
export const resetEnv = () => void (cached = undefined); // used by tests
