/** Read-only connectivity check for the database and media account. */
import "./load-env";
import mongoose from "mongoose";
import { v2 as cloudinary } from "cloudinary";
import { connectDb } from "../src/server/db";

async function main() {
  await connectDb();
  const names = await mongoose.connection.db!.listCollections().toArray();
  console.log(`MongoDB: connected to "${mongoose.connection.name}", ${names.length} collections`);
  if (process.env.CLOUDINARY_URL) {
    const url = new URL(process.env.CLOUDINARY_URL);
    cloudinary.config({ cloud_name: url.hostname, api_key: url.username, api_secret: url.password });
    const result = await cloudinary.api.ping().catch((e: any) => ({ status: e.error?.message ?? e.message }));
    console.log(`Cloudinary: ${result.status}`);
  }
}

main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
