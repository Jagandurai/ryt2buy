/** Resets an admin's password. Usage: ADMIN_EMAIL=... NEW_PASSWORD=... npm run reset:password */
import "./load-env";
import mongoose from "mongoose";
import { Admin } from "../src/server/models";
import { hashPassword } from "../src/server/auth/crypto";
import { connectDb } from "../src/server/db";

async function main() {
  const { ADMIN_EMAIL, NEW_PASSWORD } = process.env;
  if (!ADMIN_EMAIL || !NEW_PASSWORD) throw new Error("Set ADMIN_EMAIL and NEW_PASSWORD.");
  if (NEW_PASSWORD.length < 10 || !/[A-Za-z]/.test(NEW_PASSWORD) || !/\d/.test(NEW_PASSWORD)) throw new Error("Password needs 10+ characters with a letter and a number.");
  await connectDb();
  const res = await Admin.updateOne(
    { email: ADMIN_EMAIL.toLowerCase().trim() },
    { $set: { passwordHash: await hashPassword(NEW_PASSWORD), failedLogins: 0, status: "active" }, $unset: { lockedUntil: 1 } },
  );
  if (!res.matchedCount) throw new Error("No admin with that email.");
  console.log("Password reset.");
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
