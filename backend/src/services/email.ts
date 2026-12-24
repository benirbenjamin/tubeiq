import { Resend } from "resend";
import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { env, isProd } from "../config/env.js";
import { logger } from "../lib/logger.js";

const resend = env.RESEND_API_KEY ? new Resend(env.RESEND_API_KEY) : null;

const smtpConfigured = Boolean(env.SMTP_HOST && (env.SMTP_PORT || env.SMTP_USER || env.SMTP_PASS));
const resendConfigured = Boolean(resend && env.EMAIL_FROM);

export const emailConfigured = resendConfigured || smtpConfigured;

const fromAddress =
  env.EMAIL_FROM ||
  env.SMTP_FROM ||
  (env.SMTP_USER ? `TubeIQ <${env.SMTP_USER}>` : "TubeIQ <no-reply@localhost>");

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (!smtpConfigured) return null;
  if (!transporter) {
    const port = Number(env.SMTP_PORT ?? 587);
    const secure = env.SMTP_SECURE ? env.SMTP_SECURE === "true" : port === 465;
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port,
      secure,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS ?? "" } : undefined,
    });
  }
  return transporter;
}

async function send(to: string, subject: string, html: string) {
  // Prefer Resend when configured; fall back to SMTP if Resend fails.
  if (resendConfigured && resend) {
    try {
      const { error } = await resend.emails.send({
        from: env.EMAIL_FROM ?? fromAddress,
        to,
        subject,
        html,
      });
      if (error) throw new Error(`Resend error: ${error.message}`);
      return;
    } catch (err) {
      if (!smtpConfigured) throw err;
      logger.warn({ err }, "Resend failed; falling back to SMTP");
    }
  }

  if (smtpConfigured) {
    const t = getTransporter();
    if (!t) throw new Error("SMTP is not configured");
    await t.sendMail({ from: fromAddress, to, subject, html });
    return;
  }

  if (!isProd) {
    logger.warn({ to, subject }, "Email provider not configured — logging instead");
    logger.info({ html }, "DEV EMAIL BODY");
    return;
  }
  throw new Error("Email provider is not configured (set RESEND_API_KEY or SMTP_*)");
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function adminRecipients(): string[] {
  const raw = [env.ADMIN_NOTIFY_EMAIL, env.ADMIN_EMAIL, "benirabok@gmail.com"]
    .filter(Boolean)
    .join(",");
  return Array.from(new Set(raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)));
}

const shell = (title: string, body: string) => `
  <div style="font-family:Inter,Arial,sans-serif;background:#0b1220;padding:32px;color:#e5e7eb">
    <div style="max-width:520px;margin:0 auto;background:#111a2e;border:1px solid #1f2a44;border-radius:16px;padding:32px">
      <h1 style="color:#fff;font-size:20px;margin:0 0 8px">TubeIQ</h1>
      <h2 style="color:#93b4ff;font-size:16px;font-weight:600;margin:0 0 20px">${title}</h2>
      <div style="font-size:14px;line-height:1.6;color:#cbd5e1">${body}</div>
      <p style="margin-top:28px;font-size:12px;color:#64748b">If you didn't request this, you can safely ignore this email.</p>
    </div>
  </div>`;

async function sendSafe(to: string, subject: string, html: string) {
  try {
    await send(to, subject, html);
  } catch (err) {
    logger.error({ err, to, subject }, "Email send failed");
  }
}

export const emailService = {
  async sendVerificationCode(to: string, code: string) {
    await send(
      to,
      "Your TubeIQ verification code",
      shell(
        "Verify your email",
        `<p>Your 6-digit verification code is:</p>
         <p style="font-size:32px;letter-spacing:8px;font-weight:700;color:#fff;margin:16px 0">${code}</p>
         <p>This code expires in 15 minutes.</p>`,
      ),
    );
  },

  async sendPasswordReset(to: string, resetUrl: string) {
    await send(
      to,
      "Reset your TubeIQ password",
      shell(
        "Reset your password",
        `<p>Click the button below to choose a new password. This link expires in 1 hour.</p>
         <p style="margin:24px 0"><a href="${resetUrl}" style="background:#4f7cff;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">Reset password</a></p>
         <p style="font-size:12px;color:#64748b">${resetUrl}</p>`,
      ),
    );
  },

  /** Notifies administrators by email when a user submits a support ticket. */
  async sendSupportTicketToAdmin(
    ticket: { subject: string; message: string; priority?: string },
    user: { email: string; fullName?: string | null },
  ) {
    const recipients = adminRecipients();
    if (!recipients.length) return;
    for (const to of recipients) {
      await sendSafe(
        to,
        `New support ticket: ${ticket.subject}`,
        shell(
          "New support ticket",
          `<p><strong>${escapeHtml(user.fullName ?? "A user")}</strong> (${escapeHtml(user.email)}) wrote:</p>
           <p style="background:#0b1220;border:1px solid #1f2a44;border-radius:10px;padding:12px">${escapeHtml(ticket.message)}</p>
           <p>Priority: ${escapeHtml(ticket.priority ?? "normal")}</p>
           <p>Reply from <strong>Admin → Tickets</strong> in TubeIQ.</p>`,
        ),
      );
    }
  },

  /** Emails the user when an administrator replies to their ticket. */
  async sendSupportReplyToUser(
    to: string,
    ticket: { subject: string; message: string; adminReply?: string | null },
  ) {
    await sendSafe(
      to,
      `Support replied to: ${ticket.subject}`,
      shell(
        "Support replied to your ticket",
        `<p>Your ticket: <strong>${escapeHtml(ticket.subject)}</strong></p>
         <p style="background:#0b1220;border:1px solid #1f2a44;border-radius:10px;padding:12px">${escapeHtml(
           ticket.adminReply ?? "",
         )}</p>
         <p>You can view the full conversation and manage your tickets in TubeIQ (Help, About or Dashboard).</p>`,
      ),
    );
  },

  /** Sends a payment receipt / confirmation after BenixPay settles an order. */
  async sendPaymentReceipt(
    to: string,
    order: { reference: string; purpose: string; credits: number; tier?: string | null; amountUsd: number; amountRwf: number; currency: string },
  ) {
    const item =
      order.purpose === "credits"
        ? `${order.credits} AI credits`
        : `${order.tier ?? "Plan"} subscription (30 days)`;
    await sendSafe(
      to,
      `TubeIQ payment confirmed — ${order.reference}`,
      shell(
        "Payment confirmed",
        `<p>Thanks! Your payment has been confirmed.</p>
         <p><strong>Reference:</strong> ${escapeHtml(order.reference)}<br/>
            <strong>Item:</strong> ${escapeHtml(item)}<br/>
            <strong>Amount:</strong> $${order.amountUsd.toFixed(2)}${order.currency === "RWF" ? ` (${order.amountRwf.toLocaleString()} RWF)` : ""}</p>
         <p>Your account has been updated automatically.</p>`,
      ),
    );
  },

  /** Emails a user when an AI analysis/recommendations are ready. */
  async sendAnalysisReady(to: string, channelTitle: string, count: number) {
    await sendSafe(
      to,
      `TubeIQ analysis ready for ${channelTitle}`,
      shell(
        "Your channel analysis is ready",
        `<p>TubeIQ finished analyzing <strong>${escapeHtml(channelTitle)}</strong>.</p>
         <p>${count} recommendation${count === 1 ? "" : "s"} are ready in the Optimization Center. Review and approve the ones you want to apply.</p>`,
      ),
    );
  },
};
