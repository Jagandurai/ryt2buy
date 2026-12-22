import { env } from "../env";
import { unavailable } from "../http/errors";
import { hmac, safeEqual } from "../auth/crypto";

export type WebhookResult = {
  eventId: string;
  type: "paid" | "failed" | "refund_processed" | "refund_failed" | "ignored";
  providerRefundId?: string;
  providerOrderId?: string;
  providerPaymentId?: string;
  amount?: number;
  currency?: string;
};

export interface PaymentProvider {
  name: string;
  configured(): boolean;
  publicKey(): string;
  createOrder(amount: number, currency: string, receipt: string): Promise<{ providerOrderId: string }>;
  verifySignature(providerOrderId: string, providerPaymentId: string, signature: string): boolean;
  fetchPayment(providerPaymentId: string): Promise<{ orderId: string; amount: number; currency: string; status: string }>;
  fetchOrderPayments(providerOrderId: string): Promise<{ id: string; amount: number; currency: string; status: string }[]>;
  refund(providerPaymentId: string, amount: number, idempotencyKey: string): Promise<{ reference: string; status?: string }>;
  fetchRefunds(providerPaymentId: string): Promise<{ id: string; receipt?: string; status: string }[]>;
  parseWebhook(rawBody: string, headers: Headers): WebhookResult | null;
}

async function api(path: string, init?: { method?: string; body?: unknown; headers?: Record<string, string> }) {
  const { RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET: secret } = env();
  if (!id || !secret) throw unavailable("Online payment is not configured.");
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    method: init?.method ?? "GET",
    headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "Content-Type": "application/json", ...init?.headers },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data: any = await response.json().catch(() => ({}));
  // "rejected: false" means the outcome is unknown, so money may still have moved.
  if (!response.ok) throw Object.assign(new Error(`Payment provider: ${data.error?.description ?? response.status}`), { rejected: response.status < 500 });
  return data;
}

export const razorpay: PaymentProvider = {
  name: "razorpay",
  configured: () => Boolean(env().RAZORPAY_KEY_ID && env().RAZORPAY_KEY_SECRET),
  publicKey: () => env().RAZORPAY_KEY_ID ?? "",
  async createOrder(amount, currency, receipt) {
    const data = await api("/orders", { method: "POST", body: { amount, currency, receipt } });
    return { providerOrderId: data.id };
  },
  verifySignature(providerOrderId, providerPaymentId, signature) {
    const secret = env().RAZORPAY_KEY_SECRET;
    return Boolean(secret) && safeEqual(hmac(`${providerOrderId}|${providerPaymentId}`, secret), signature);
  },
  async fetchPayment(id) {
    const p = await api(`/payments/${encodeURIComponent(id)}`);
    return { orderId: p.order_id, amount: p.amount, currency: p.currency, status: p.status };
  },
  async fetchOrderPayments(id) {
    return (await api(`/orders/${encodeURIComponent(id)}/payments`)).items ?? [];
  },
  async refund(paymentId, amount, idempotencyKey) {
    const data = await api(`/payments/${encodeURIComponent(paymentId)}/refund`, {
      method: "POST",
      body: { amount, receipt: idempotencyKey },
      headers: { "X-Refund-Idempotency": idempotencyKey },
    });
    return { reference: data.id, status: data.status };
  },
  async fetchRefunds(paymentId) {
    return (await api(`/payments/${encodeURIComponent(paymentId)}/refunds`)).items ?? [];
  },
  parseWebhook(rawBody, headers) {
    const secret = env().RAZORPAY_WEBHOOK_SECRET;
    const signature = headers.get("x-razorpay-signature");
    if (!secret || !signature || !safeEqual(hmac(rawBody, secret), signature)) return null;
    const event = JSON.parse(rawBody);
    const p = event.payload?.payment?.entity;
    const refund = event.payload?.refund?.entity;
    const types: Record<string, WebhookResult["type"]> = {
      "payment.captured": "paid", "order.paid": "paid", "payment.failed": "failed",
      "refund.processed": "refund_processed", "refund.failed": "refund_failed",
    };
    return {
      providerRefundId: refund?.id,
      eventId: headers.get("x-razorpay-event-id") ?? hmac(rawBody, secret),
      type: types[event.event] ?? "ignored",
      providerOrderId: p?.order_id,
      providerPaymentId: p?.id,
      amount: p?.amount,
      currency: p?.currency,
    };
  },
};

let current: PaymentProvider = razorpay;
export const payments = () => current;
export const setPaymentProvider = (p: PaymentProvider) => void (current = p); // used by tests
