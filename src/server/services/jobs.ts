import { after } from "next/server";
import { BackgroundJob } from "../models";
import { env } from "../env";
import { log } from "../log";

type Handler = (payload: any) => Promise<void>;
const handlers = new Map<string, Handler>();
const deadListeners: ((job: any) => Promise<void>)[] = [];
export const onJob = (type: string, handler: Handler) => void handlers.set(type, handler);
export const onDeadJob = (listener: (job: any) => Promise<void>) => void deadListeners.push(listener);

const STALE_MS = 10 * 60000; // a worker that died mid-job
const claimable = () => [
  { status: { $in: ["pending", "retrying"] }, nextRunAt: { $lte: new Date() } },
  { status: "processing", updatedAt: { $lt: new Date(Date.now() - STALE_MS) } },
];

/** Records the job durably, then tries it once right after the response is sent. */
export async function enqueue(type: string, payload: unknown, dedupeKey: string) {
  let job: any;
  try {
    job = await BackgroundJob.create({ type, payload, dedupeKey, maxAttempts: env().JOB_MAX_RETRIES, nextRunAt: new Date() });
  } catch (error: any) {
    if (error?.code === 11000) return;
    throw error;
  }
  try {
    after(async () => void (await runJob(job._id)));
  } catch {
    await runJob(job._id); // outside a request, for example in scripts and tests
  }
}

/** Claims the job atomically, so two workers can never run the same attempt. */
export async function runJob(id: unknown) {
  const job = await BackgroundJob.findOneAndUpdate(
    { _id: id, $or: claimable() },
    { status: "processing", $inc: { attempts: 1 } },
    { returnDocument: "after" },
  );
  if (!job) return false;
  try {
    const handler = handlers.get(job.type);
    if (!handler) throw new Error(`No handler for job type ${job.type}`);
    await handler(job.payload);
    job.set({ status: "completed", completedAt: new Date(), lastError: null });
  } catch (error: any) {
    const exhausted = job.attempts >= job.maxAttempts;
    // Exponential backoff: 1, 2, 4, 8... minutes.
    job.set({
      status: exhausted ? "dead" : "retrying",
      lastError: String(error?.message).slice(0, 500),
      nextRunAt: new Date(Date.now() + 60000 * 2 ** (job.attempts - 1)),
    });
    log("error", "job_failed", { type: job.type, attempts: job.attempts, message: error?.message });
    if (exhausted) await Promise.allSettled(deadListeners.map((listener) => listener(job)));
  }
  await job.save();
  return job.status === "completed";
}

export async function runDueJobs(type?: string, limit = 50) {
  const due = await BackgroundJob.find({ ...(type && { type }), $or: claimable() }).sort({ nextRunAt: 1 }).limit(limit).select("_id").lean<any[]>();
  let done = 0;
  for (const { _id } of due) if (await runJob(_id)) done++;
  return done;
}
