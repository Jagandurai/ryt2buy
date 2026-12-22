import nodemailer from "nodemailer";
import { env } from "../env";

export type Mail = { to: string; subject: string; html: string };
export type Mailer = (mail: Mail) => Promise<"sent" | "skipped">;

const defaultMailer: Mailer = async ({ to, subject, html }) => {
  const { EMAIL_FROM: from, EMAIL_REPLY_TO: replyTo, RESEND_API_KEY, SMTP_URL } = env();
  if (!from || (!RESEND_API_KEY && !SMTP_URL)) return "skipped";
  if (RESEND_API_KEY) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject, html, reply_to: replyTo }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Email provider returned ${response.status}`);
  } else {
    await nodemailer.createTransport(SMTP_URL).sendMail({ from, to, subject, html, replyTo });
  }
  return "sent";
};

let current: Mailer = defaultMailer;
export const sendMail: Mailer = (mail) => current(mail);
export const setMailer = (m: Mailer) => void (current = m); // used by tests
