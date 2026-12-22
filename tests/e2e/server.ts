/** Starts the built app against a throwaway in-memory database. No real service is contacted. */
import { spawn } from "node:child_process";
import { MongoMemoryReplSet } from "mongodb-memory-server";

async function main() {
  const server = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  // These override anything in .env.local, so tests never touch real accounts.
  Object.assign(process.env, {
    MONGODB_URI: server.getUri(),
    MONGODB_DB: "store_e2e",
    APP_ENV: "development", UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "",
    AUTH_SECRET: "e2e-only-secret-0123456789abcdef0123456789",
    APP_URL: "http://localhost:3100",
    CLOUDINARY_URL: "cloudinary://key:secret@e2e-invalid",
    RAZORPAY_KEY_ID: "", RAZORPAY_KEY_SECRET: "", RAZORPAY_WEBHOOK_SECRET: "",
    RESEND_API_KEY: "", SMTP_URL: "", EMAIL_FROM: "",
    SENTRY_DSN: "", NEXT_PUBLIC_SENTRY_DSN: "",
  });
  const { connectDb } = await import("../../src/server/db");
  const { bootstrapOwner } = await import("../../src/server/services/bootstrap");
  const db = await connectDb();
  await bootstrapOwner({ name: "E2E Owner", email: "owner@e2e.test", password: "E2e-password-123" });
  await db.disconnect();
  const app = spawn("npx next start -p 3100", { stdio: "inherit", shell: true, env: process.env });
  const stop = async () => {
    app.kill();
    await server.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  app.on("exit", stop);
}

main();
