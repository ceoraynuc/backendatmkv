import logger from 'jet-logger';
import nodemailer, { Transporter } from 'nodemailer';

import Config from '@src/common/config';

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (!Config.emailUser || !Config.emailPass) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: Config.emailUser, pass: Config.emailPass },
    });
  }
  return transporter;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function send(to: string, subject: string, html: string): Promise<void> {
  const t = getTransporter();
  if (!t) {
    if (!Config.isTest) logger.warn(`Email not configured; skipped "${subject}" to ${to}`);
    return;
  }
  await t.sendMail({ from: Config.emailUser, to, subject, html });
}

export async function sendResetEmail(email: string, resetLink: string): Promise<void> {
  await send(
    email,
    'MK Volunteers - Password Reset',
    `
      <h2>Password Reset</h2>
      <p>You requested to reset your password.</p>
      <p><a href="${escapeHtml(resetLink)}">Click here to reset your password</a></p>
      <p>This link expires in 15 minutes and can be used once.
      If you did not ask for this, you can ignore this email.</p>
    `,
  );
}

/** Email copy of an in-app notification (only when enabled by config). */
export async function sendNotificationEmail(
  email: string,
  title: string,
  body: string,
  link?: string,
): Promise<void> {
  if (!Config.emailNotificationsEnabled) return;
  const url = link ? Config.frontendUrl + link : Config.frontendUrl;
  await send(
    email,
    `MK Volunteers - ${title}`,
    `
      <h2>${escapeHtml(title)}</h2>
      <p>${escapeHtml(body)}</p>
      <p><a href="${escapeHtml(url)}">Open MK Volunteers</a></p>
    `,
  );
}
