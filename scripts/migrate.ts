/** Renames the old "bestseller" product flag to "topSelling". Safe to run more than once. */
import "./load-env";
import mongoose from "mongoose";
import { connectDb } from "../src/server/db";

async function main() {
  await connectDb();
  const result = await mongoose.connection.collection("products").updateMany({ bestseller: { $exists: true } }, { $rename: { bestseller: "topSelling" } });
  console.log(`Products updated: ${result.modifiedCount}`);
  await mongoose.disconnect();
}
main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
