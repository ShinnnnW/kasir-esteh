import nodemailer from 'nodemailer';
import { env, smtpConfigured } from '../config/env.js';

/**
 * Kirim email tautan reset password lewat SMTP (nodemailer).
 * SMTP opsional: tanpa SMTP, fungsi ini tidak mengirim apa-apa dan hanya
 * mencatat di log server TANPA token (spec tugas; pemilik bisa reset lewat
 * scripts/reset-owner-password.ts).
 */
let transporter: nodemailer.Transporter | null = null;

function getTransporter(): nodemailer.Transporter | null {
  if (!smtpConfigured) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth:
        env.SMTP_USER && env.SMTP_PASS
          ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
          : undefined,
    });
  }
  return transporter;
}

export async function sendPasswordResetEmail(to: string, resetUrl: string): Promise<void> {
  const tx = getTransporter();
  if (!tx) {
    console.warn(
      '[mailer] SMTP belum diatur; tautan reset tidak dikirim. ' +
        'Pemilik bisa reset lewat: npm run reset-owner-password -- <email>',
    );
    return;
  }
  await tx.sendMail({
    from: env.MAIL_FROM,
    to,
    subject: 'Reset password Kasir Es Teh',
    text: [
      'Halo,',
      '',
      'Ada permintaan reset password untuk akun pemilik Kasir Es Teh.',
      'Buka tautan ini untuk membuat password baru (berlaku 30 menit, sekali pakai):',
      '',
      resetUrl,
      '',
      'Kalau kamu tidak meminta reset password, abaikan email ini.',
    ].join('\n'),
  });
}
