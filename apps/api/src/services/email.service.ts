import { Resend } from 'resend';
import { env } from '../config/env';

const resend = env.RESEND_API_KEY ? new Resend(env.RESEND_API_KEY) : null;

export async function sendDonationReceiptEmail(params: {
  to: string;
  donorName: string;
  publicRef: string;
  pdfBuffer: Buffer;
}) {
  if (!resend) {
    console.log(`[Email Mock] Receipt email to ${params.to} for ${params.publicRef}`);
    return;
  }
  await resend.emails.send({
    from: env.EMAIL_FROM,
    to: params.to,
    subject: `JazakAllah Khair — Your Act Foundations Receipt (${params.publicRef})`,
    html: `<p>Assalamu Alaikum ${params.donorName},</p><p>Thank you for your generous contribution (Ref: <strong>${params.publicRef}</strong>). Your official PDF receipt is attached.</p><p>Track ground execution anytime at <a href="${env.PUBLIC_WEB_URL}/track?ref=${params.publicRef}">${env.PUBLIC_WEB_URL}/track?ref=${params.publicRef}</a>.</p>`,
    attachments: [{ filename: `ActFoundations-Receipt-${params.publicRef}.pdf`, content: params.pdfBuffer }],
  });
}

export async function sendDonorOtpEmail(params: { to: string; otp: string; magicLink: string }) {
  if (!resend) {
    console.log(`[Email Mock] OTP ${params.otp} to ${params.to} | Link: ${params.magicLink}`);
    return;
  }
  await resend.emails.send({
    from: env.EMAIL_FROM,
    to: params.to,
    subject: `Your Act Foundations Donor Portal Sign-In Code: ${params.otp}`,
    html: `<p>Your one-time verification code is <strong>${params.otp}</strong> (valid for 10 minutes).</p><p>Or click to sign in directly: <a href="${params.magicLink}">Open Donor Portal</a></p>`,
  });
}

export async function sendProofNotificationEmail(params: {
  to: string;
  donorName: string;
  causeTitle: string;
  publicRef: string;
  mediaUrls: string[];
}) {
  if (!resend) {
    console.log(`[Email Mock] Proof notification to ${params.to} for ${params.publicRef}`);
    return;
  }
  const links = params.mediaUrls.map((u, i) => `<li><a href="${u}">Proof Media ${i + 1}</a></li>`).join('');
  await resend.emails.send({
    from: env.EMAIL_FROM,
    to: params.to,
    subject: `Execution Completed: ${params.causeTitle} (${params.publicRef})`,
    html: `<p>Assalamu Alaikum ${params.donorName},</p><p>Alhamdulillah, your <strong>${params.causeTitle}</strong> has been executed on the ground in India.</p><ul>${links}</ul>`,
  });
}

export async function sendAbandonedCheckoutEmail(params: {
  to: string;
  donorName: string;
  publicRef: string;
  resumeUrl: string;
}) {
  if (!resend) {
    console.log(`[Email Mock] Abandoned checkout reminder to ${params.to} (${params.publicRef})`);
    return;
  }
  await resend.emails.send({
    from: env.EMAIL_FROM,
    to: params.to,
    subject: `Complete Your Donation with Act Foundations (${params.publicRef})`,
    html: `<p>Assalamu Alaikum ${params.donorName},</p><p>We noticed your donation (Ref: <strong>${params.publicRef}</strong>) was not completed. You can resume securely anytime here: <a href="${params.resumeUrl}">${params.resumeUrl}</a>.</p>`,
  });
}


export interface SendEmailInput {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}

export async function sendEmail(input: SendEmailInput): Promise<{ id?: string; skipped?: boolean }> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM || 'Act Foundations <no-reply@actfoundations.org>';

  // Local dev fallback when no email provider key is configured
  if (!apiKey || apiKey.includes('placeholder')) {
    console.log('\n[Email Dev Fallback]');
    console.log('To:', input.to);
    console.log('Subject:', input.subject);
    console.log('HTML:', input.html);
    console.log('------------------------\n');
    return { skipped: true };
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: Array.isArray(input.to) ? input.to : [input.to],
      subject: input.subject,
      html: input.html,
      ...(input.text ? { text: input.text } : {}),
      ...(input.replyTo ? { reply_to: input.replyTo } : {}),
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    throw new Error(`Resend API error (${response.status}): ${errorBody}`);
  }

  const data = (await response.json()) as { id?: string };
  return { id: data.id };
}