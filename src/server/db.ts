import mongoose from "mongoose";
import { env } from "./env";
import { log } from "./log";

const g = globalThis as unknown as { mongo?: Promise<typeof mongoose> };

export async function connectDb() {
  if (mongoose.connection.readyState === 1) return mongoose;
  g.mongo ??= mongoose
    .connect(env().MONGODB_URI, { dbName: env().MONGODB_DB, serverSelectionTimeoutMS: 10000 })
    .catch((error) => {
      g.mongo = undefined;
      log("error", "database_connection_failed", { message: error?.message });
      throw error;
    });
  return g.mongo;
}

/** Runs work in a transaction. The driver retries transient write conflicts. */
export async function tx<T>(work: (session: mongoose.ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => work(session));
  } finally {
    await session.endSession();
  }
}
