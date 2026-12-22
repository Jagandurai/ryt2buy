/** One-time bootstrap: creates the built-in roles and the first Owner from environment variables. */
import "./load-env";
import mongoose from "mongoose";
import { bootstrapOwner } from "../src/server/services/bootstrap";
import { connectDb } from "../src/server/db";

async function main() {
  const { OWNER_NAME, OWNER_EMAIL, OWNER_PASSWORD } = process.env;
  if (!OWNER_NAME || !OWNER_EMAIL || !OWNER_PASSWORD) {
    throw new Error("Set OWNER_NAME, OWNER_EMAIL and OWNER_PASSWORD (in the shell or .env.local), then run again.");
  }
  await connectDb();
  await bootstrapOwner({ name: OWNER_NAME, email: OWNER_EMAIL, password: OWNER_PASSWORD });
  console.log(`Owner ${OWNER_EMAIL} created. Now remove OWNER_PASSWORD from your environment.`);
}

main()
  .catch((error) => {
    console.error(error.issues ? error.issues.map((i: any) => i.message).join("; ") : error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
