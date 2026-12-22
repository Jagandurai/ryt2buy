import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import sharp from "sharp";
import { createHmac } from "node:crypto";
import { expect } from "vitest";

export const sentMail: { to: string; subject: string; html: string }[] = [];
export const stored = new Map<string, Buffer>();
export const gateway = { refunds: [] as { amount: number; key: string }[], payments: new Map<string, any>(), failRefund: false };
let server: MongoMemoryReplSet;
let handle: (req: Request) => Promise<Response>;

/** Isolated in-memory replica set with fake email, media and payment providers. */
export async function start() {
  server = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ launchTimeout: 60000 }] });
  Object.assign(process.env, {
    MONGODB_URI: server.getUri(),
    MONGODB_DB: "store_test",
    AUTH_SECRET: "test-only-secret-0123456789abcdef0123456789",
    APP_URL: "http://localhost:3000",
    RAZORPAY_WEBHOOK_SECRET: "whsec_test",
    RAZORPAY_KEY_SECRET: "key_secret_test",
    RAZORPAY_KEY_ID: "key_test",
    CLOUDINARY_FOLDER: "test",
    RATE_LIMIT_ENABLED: "true",
  });
  ({ handle } = await import("@/server/app"));
  const { setStorage } = await import("@/server/providers/storage");
  const { setPaymentProvider, razorpay } = await import("@/server/providers/payment");
  const { setMailer } = await import("@/server/providers/email");
  setMailer(async (mail) => (sentMail.push(mail), "sent"));
  const video = (publicId: string) => ({
    publicId, url: `https://media.test/${publicId}.mp4`, bytes: 500, duration: 10, format: "mp4", width: 640, height: 360,
    thumbnailUrl: `https://media.test/${publicId}.jpg`, ready: true,
  });
  setStorage({
    uploadImage: async (data, name) => (stored.set(name, data), { publicId: name, url: `https://media.test/${name}.webp` }),
    uploadVideo: async (_data, name) => video(name),
    videoInfo: async (id) => video(id),
    signUpload: () => ({ uploadUrl: "https://media.test/upload", fields: {} }),
    remove: async (id) => void stored.delete(id),
  });
  let n = 0;
  setPaymentProvider({
    ...razorpay, // keeps the real signature and webhook verification
    createOrder: async () => ({ providerOrderId: `order_${++n}` }),
    fetchPayment: async (id) => gateway.payments.get(id),
    fetchOrderPayments: async (orderId) => [...gateway.payments.entries()].filter(([, p]) => p.orderId === orderId).map(([id, p]) => ({ id, ...p })),
    refund: async (_id, amount, key) => {
      if (gateway.failRefund) throw new Error("gateway down");
      gateway.refunds.push({ amount, key });
      return { reference: `rfnd_${gateway.refunds.length}`, status: "processed" };
    },
  });
  const { connectDb } = await import("@/server/db");
  await connectDb();
  const { syncModels } = await import("@/server/models");
  await syncModels();
}

export async function stop() {
  await mongoose.disconnect();
  await server?.stop();
}

export const sign = (value: string, secret: string) => createHmac("sha256", secret).update(value).digest("hex");

export class Client {
  cookies = new Map<string, string>();

  async raw(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const init: RequestInit = { method, headers: { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "), ...headers } };
    if (body instanceof FormData || typeof body === "string") init.body = body;
    else if (body !== undefined) init.body = JSON.stringify(body);
    const response = await handle(new Request(`http://localhost:3000/api/v1${path}`, init));
    for (const value of response.headers.getSetCookie()) {
      const [pair] = value.split(";");
      const at = pair.indexOf("=");
      this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return response;
  }

  /** Expects the given status (any 2xx by default) and returns `data`, or the error. */
  async call(method: string, path: string, body?: unknown, status?: number, headers?: Record<string, string>) {
    const response = await this.raw(method, path, body, headers);
    const json: any = await response.json();
    if (status) expect(response.status, `${method} ${path} ${JSON.stringify(json.error)}`).toBe(status);
    else expect(response.ok, `${method} ${path} ${JSON.stringify(json.error)}`).toBe(true);
    return json.success ? json.data : json.error;
  }
  get = (path: string, status?: number) => this.call("GET", path, undefined, status);
  post = (path: string, body: unknown = {}, status?: number) => this.call("POST", path, body, status);
  patch = (path: string, body: unknown = {}, status?: number) => this.call("PATCH", path, body, status);
  del = (path: string, status?: number) => this.call("DELETE", path, undefined, status);
}

export async function picture(width = 2400, height = 1600) {
  return sharp({ create: { width, height, channels: 3, background: { r: 30, g: 120, b: 90 } } })
    .jpeg({ quality: 100 })
    .withMetadata({ orientation: 1 })
    .toBuffer();
}

export function imageForm(data: Buffer, profile: string, crop?: object, name = "photo.jpg") {
  const form = new FormData();
  form.set("file", new File([new Uint8Array(data)], name, { type: "image/jpeg" }));
  form.set("profile", profile);
  if (crop) form.set("crop", JSON.stringify(crop));
  return form;
}
