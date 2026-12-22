import { reportError } from "./monitoring";

/** One JSON object per line. Never pass request bodies, cookies or tokens. */
export function log(level: "error" | "info", event: string, data: Record<string, unknown> = {}) {
  if (level === "error") reportError(event, data);
  const setting = process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "test" ? "silent" : "info");
  if (setting === "silent" || (setting === "error" && level !== "error")) return;
  (level === "error" ? console.error : console.log)(JSON.stringify({ level, event, at: new Date().toISOString(), ...data }));
}
