import { Resend } from "resend";
import { env, isProd } from "../config/env.js";
import { logger } from "../lib/logger.js";

const resend = env.RESEND_API_KEY ? new Resend(env.RESEND_API_KEY) : null;

export const emailConfigured = Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);

async function send(to: string, subject: string, html: string) {
  if (!resend || !env.EMAIL_FROM) {
    if (!isProd) {
      logger.warn({ to, subject }, "Email provider not configured — logging instead");
      logger.info({ html }, "DEV EMAIL BODY");
      return;
    }
    throw new Error("Email provider is not configured (RESEND_API_KEY / EMAIL_FROM)");
  }
  const { error } = await resend.emails.send({ from: env.EMAIL_FROM, to, subject, html });
  if (error) throw new Error(`Resend error: ${error.message}`);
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
};
