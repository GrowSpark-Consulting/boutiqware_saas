import { Logger } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { env } from '../env';

const log = new Logger('Mailer');
const transport = env.smtpUrl ? nodemailer.createTransport(env.smtpUrl) : null;

/** Sends an email, or logs it when SMTP is not configured (local development). */
export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  if (!transport) {
    log.warn(`[email not configured] to=${to} subject="${subject}"\n${text}`);
    return;
  }
  await transport.sendMail({ from: env.emailFrom, to, subject, text });
}
