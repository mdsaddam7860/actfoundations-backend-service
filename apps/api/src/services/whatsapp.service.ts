import { env } from '../config/env';

async function callWhatsAppApi(body: Record<string, unknown>) {
  if (!env.WHATSAPP_PHONE_NUMBER_ID || !env.WHATSAPP_ACCESS_TOKEN) {
    console.log('[WhatsApp Mock]', JSON.stringify(body));
    return { mocked: true };
  }
  const url = `https://graph.facebook.com/${env.WHATSAPP_API_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`WhatsApp Cloud API error (${res.status}): ${await res.text()}`);
  }
  return res.json();
}

export async function sendOrderConfirmationWhatsApp(params: {
  phone: string;
  donorName: string;
  publicRef: string;
  amountFormatted: string;
}) {
  return callWhatsAppApi({
    messaging_product: 'whatsapp',
    to: params.phone.replace(/\D/g, ''),
    type: 'template',
    template: {
      name: 'act_donation_confirmed',
      language: { code: 'en' },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: params.donorName },
            { type: 'text', text: params.amountFormatted },
            { type: 'text', text: params.publicRef },
          ],
        },
      ],
    },
  });
}

export async function sendProofMediaWhatsApp(params: {
  phone: string;
  donorName: string;
  causeTitle: string;
  publicRef: string;
  compressedMediaUrl: string;
  isVideo: boolean;
}) {
  return callWhatsAppApi({
    messaging_product: 'whatsapp',
    to: params.phone.replace(/\D/g, ''),
    type: 'template',
    template: {
      name: 'act_ritual_proof_delivered',
      language: { code: 'en' },
      components: [
        {
          type: 'header',
          parameters: [
            params.isVideo
              ? { type: 'video', video: { link: params.compressedMediaUrl } }
              : { type: 'image', image: { link: params.compressedMediaUrl } },
          ],
        },
        {
          type: 'body',
          parameters: [
            { type: 'text', text: params.donorName },
            { type: 'text', text: params.causeTitle },
            { type: 'text', text: params.publicRef },
          ],
        },
      ],
    },
  });
}

export async function sendWhatsAppOtp(params: { phone: string; otp: string }) {
  return callWhatsAppApi({
    messaging_product: 'whatsapp',
    to: params.phone.replace(/\D/g, ''),
    type: 'template',
    template: {
      name: 'act_donor_otp_auth',
      language: { code: 'en' },
      components: [
        { type: 'body', parameters: [{ type: 'text', text: params.otp }] },
      ],
    },
  });
}

export async function sendAbandonedCheckoutWhatsApp(params: {
  phone: string;
  donorName: string;
  publicRef: string;
  resumeUrl: string;
}) {
  return callWhatsAppApi({
    messaging_product: 'whatsapp',
    to: params.phone.replace(/\D/g, ''),
    type: 'template',
    template: {
      name: 'act_abandoned_checkout_reminder',
      language: { code: 'en' },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: params.donorName },
            { type: 'text', text: params.publicRef },
            { type: 'text', text: params.resumeUrl },
          ],
        },
      ],
    },
  });
}
