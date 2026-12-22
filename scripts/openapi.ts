/** Generates docs/openapi.json and docs/postman_collection.json from the route table. */
import { writeFileSync } from "node:fs";
import { z } from "zod";
import { routes } from "../src/server/app";

const tag = (path: string) => {
  const [first, second] = path.split("/").filter(Boolean);
  return first === "admin" ? `admin/${second}` : first;
};
const bodySchema = (schema: z.ZodType) => z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });

const paths: Record<string, any> = {};
for (const r of routes) {
  const path = r.path.replace(/:(\w+)/g, "{$1}");
  const params = [...r.path.matchAll(/:(\w+)/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } }));
  paths[path] ??= {};
  paths[path][r.method.toLowerCase()] = {
    tags: [tag(r.path)],
    summary: r.summary ?? `${r.method} ${r.path}`,
    ...(r.permission && { description: `Requires permission \`${r.permission}\`.` }),
    ...(r.auth && { security: [{ [r.auth === "admin" ? "adminSession" : "customerSession"]: [] }] }),
    ...(params.length && { parameters: params }),
    ...(r.body && { requestBody: { required: true, content: { "application/json": { schema: bodySchema(r.body) } } } }),
    ...(r.multipart && { requestBody: { required: true, content: { "multipart/form-data": { schema: { type: "object" } } } } }),
    responses: {
      [r.status ?? 200]: { description: "Success", content: { "application/json": { schema: { $ref: "#/components/schemas/Success" } } } },
      default: { description: "Error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
    },
  };
}

const spec = {
  openapi: "3.1.0",
  info: { title: "Store API", version: "1.0.0", description: "Money is in integer minor units. Lists accept page, limit, q, sort=field:asc|desc and filters." },
  servers: [{ url: "/api/v1" }],
  paths,
  components: {
    securitySchemes: {
      adminSession: { type: "apiKey", in: "cookie", name: "admin_session" },
      customerSession: { type: "apiKey", in: "cookie", name: "session" },
    },
    schemas: {
      Success: { type: "object", properties: { success: { const: true }, data: {} } },
      Error: { type: "object", properties: { success: { const: false }, error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" }, details: {} } } } },
    },
  },
};

const folders: Record<string, any[]> = {};
for (const r of routes) {
  const url = `{{baseUrl}}/api/v1${r.path.replace(/:(\w+)/g, "{{$1}}")}`;
  (folders[tag(r.path)] ??= []).push({
    name: `${r.method} ${r.path}`,
    request: {
      method: r.method,
      url,
      header: r.body ? [{ key: "Content-Type", value: "application/json" }] : [],
      ...(r.body && { body: { mode: "raw", raw: "{}" } }),
    },
  });
}
const collection = {
  info: { name: "Store API", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" },
  variable: [{ key: "baseUrl", value: "http://localhost:3000" }],
  item: Object.entries(folders).map(([name, item]) => ({ name, item })),
};

writeFileSync("docs/openapi.json", JSON.stringify(spec, null, 2));
writeFileSync("docs/postman_collection.json", JSON.stringify(collection, null, 2));
console.log(`Documented ${routes.length} endpoints.`);
