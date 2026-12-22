import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { env } from "../env";

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (e, key) => (e ? reject(e) : resolve(key))),
  );

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64")}$${(await derive(password, salt)).toString("base64")}`;
}

export async function verifyPassword(password: string, stored?: string) {
  const [, salt, hash] = (stored ?? "").split("$");
  if (!salt || !hash) {
    await derive(password, randomBytes(16)); // same timing when the account does not exist
    return false;
  }
  return safeEqual(await derive(password, Buffer.from(salt, "base64")), Buffer.from(hash, "base64"));
}

export const safeEqual = (a: Buffer | string, b: Buffer | string) => {
  const x = Buffer.from(a as any);
  const y = Buffer.from(b as any);
  return x.length === y.length && timingSafeEqual(x, y);
};

export const randomToken = () => randomBytes(32).toString("base64url");
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
export const hmac = (value: string, secret = env().AUTH_SECRET) => createHmac("sha256", secret).update(value).digest("hex");

const key = () => createHash("sha256").update(env().MFA_ENCRYPTION_KEY ?? env().AUTH_SECRET).digest();

export function encrypt(text: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}

export function decrypt(value: string) {
  const [iv, tag, data] = value.split(".").map((p) => Buffer.from(p, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

// TOTP (RFC 6238), compatible with common authenticator apps.
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function newTotpSecret() {
  return Array.from(randomBytes(32), (b) => BASE32[b % 32]).join("");
}

export function totp(secret: string, time = Date.now()) {
  const bits = [...secret].map((c) => BASE32.indexOf(c).toString(2).padStart(5, "0")).join("");
  const bytes = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(time / 30000)));
  const digest = createHmac("sha1", bytes).update(counter).digest();
  const offset = digest[digest.length - 1] & 0xf;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export const verifyTotp = (secret: string, code: string) =>
  [-30000, 0, 30000].some((drift) => safeEqual(totp(secret, Date.now() + drift), code));
