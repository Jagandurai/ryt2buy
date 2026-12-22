import { handle } from "@/server/app";

export const runtime = "nodejs";
export const maxDuration = 60;

export const GET = (req: Request) => handle(req);
export const POST = (req: Request) => handle(req);
export const PATCH = (req: Request) => handle(req);
export const DELETE = (req: Request) => handle(req);
