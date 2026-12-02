// lib/mailer.ts
// Nodemailer transport over Gmail SMTP (or any SMTP server). Env vars:
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM_NAME

import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";

export class MailerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MailerError";
  }
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new MailerError(`Missing required env var: ${name}`);
  return value;
}

let cachedTransporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (cachedTransporter) return cachedTransporter;

  const host = requireEnv("SMTP_HOST");
  const port = Number(process.env.SMTP_PORT ?? "587");
  const user = requireEnv("SMTP_USER");
  const pass = requireEnv("SMTP_PASSWORD");

  cachedTransporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
  return cachedTransporter;
}

export interface SendEmailAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
}

export interface SendEmailOptions {
  to: string;
  subject: string;
  text: string;
  attachments?: SendEmailAttachment[];
}

/** Sends an email via the configured SMTP transport. Throws MailerError on failure. */
export async function sendEmail(opts: SendEmailOptions): Promise<{ messageId: string }> {
  const fromName = process.env.SMTP_FROM_NAME ?? "Job AutoPilot";
  const fromAddress = process.env.SMTP_USER ?? "";

  try {
    const transporter = getTransporter();
    const info = await transporter.sendMail({
      from: `"${fromName}" <${fromAddress}>`,
      to: opts.to,
      subject: opts.subject,
      text: opts.text,
      attachments: opts.attachments,
    });
    return { messageId: info.messageId };
  } catch (err) {
    throw new MailerError(`Failed to send email: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Reachability/config check for /api/health — verifies SMTP credentials without sending mail. */
export async function pingSmtp(): Promise<{ ok: boolean; detail?: string }> {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASSWORD;
  if (!host || !user || !pass) {
    return { ok: false, detail: "SMTP_HOST/SMTP_USER/SMTP_PASSWORD not fully configured." };
  }
  try {
    const transporter = getTransporter();
    await transporter.verify();
    return { ok: true };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}
