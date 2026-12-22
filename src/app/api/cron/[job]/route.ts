import { handleCron } from "@/server/services/cron";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const run = async (req: Request, { params }: { params: Promise<{ job: string }> }) => handleCron(req, (await params).job);
export const GET = run;
export const POST = run; // used by QStash
