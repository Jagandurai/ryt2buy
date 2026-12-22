// Removes personal data and secrets before anything is sent to the monitoring service.
const PATTERNS: [RegExp, string][] = [
  [/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]"],
  [/\b(mongodb(\+srv)?|redis|rediss|smtps?|cloudinary):\/\/\S+/gi, "[connection]"],
  [/\b(Bearer|Basic)\s+[\w.~+/=-]+/gi, "$1 [redacted]"],
  [/((token|secret|password|signature|key|code)["']?\s*[=:]\s*["']?)[^\s&"',}]+/gi, "$1[redacted]"],
  [/\+?\d[\d -]{8,}\d/g, "[number]"],
];

export const scrubText = (value: string) => PATTERNS.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), value);

const DROP = ["request", "user", "breadcrumbs", "server_name", "extra", "modules"];

function clean(value: any, depth = 0): any {
  if (typeof value === "string") return scrubText(value);
  if (!value || typeof value !== "object" || depth > 8) return value;
  if (Array.isArray(value)) return value.map((v) => clean(v, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === "vars" ? undefined : clean(v, depth + 1)]));
}

export function scrubEvent<T>(event: T): T {
  const copy: any = { ...event };
  for (const key of DROP) delete copy[key];
  // Identifiers such as event_id and trace ids are not personal data and must stay intact.
  for (const key of ["message", "exception", "tags", "transaction", "spans"]) if (copy[key] !== undefined) copy[key] = clean(copy[key]);
  return copy;
}
