import crypto from 'crypto';
import { DonationOrder } from '@prisma/client';
import { env } from '../config/env';

const sha256 = (val?: string | null) =>
  val ? crypto.createHash('sha256').update(val.trim().toLowerCase()).digest('hex') : undefined;

export async function sendMetaCapiEvent(params: {
  eventName: 'ViewContent' | 'InitiateCheckout' | 'Donate' | 'Purchase';
  eventId: string;
  order?: DonationOrder;
  countryIso2?: string;
  sourceUrl: string;
  currency?: string;
  valueMajor?: number;
}) {
  if (!env.META_PIXEL_ID || !env.META_CAPI_ACCESS_TOKEN) {
    console.log(`[Meta CAPI ${env.META_GRAPH_API_VERSION} Mock]`, params.eventName, params.eventId);
    return;
  }

  const order = params.order;
  const url = `https://graph.facebook.com/${env.META_GRAPH_API_VERSION}/${env.META_PIXEL_ID}/events?access_token=${env.META_CAPI_ACCESS_TOKEN}`;

  const payload = {
    data: [
      {
        event_name: params.eventName,
        event_time: Math.floor(((order?.paidAt ?? new Date()).getTime()) / 1000),
        event_id: params.eventId,
        action_source: 'website',
        event_source_url: params.sourceUrl,
        user_data: order
          ? {
              em: [sha256(order.donorEmail)].filter(Boolean),
              ph: [sha256(order.donorPhone?.replace(/\D/g, ''))].filter(Boolean),
              fn: [sha256(order.donorFirstName)].filter(Boolean),
              ln: [sha256(order.donorLastName)].filter(Boolean),
              country: [sha256(params.countryIso2)].filter(Boolean),
              fbp: order.fbp || undefined,
              fbc: order.fbc || undefined,
              client_ip_address: order.clientIp || undefined,
              client_user_agent: order.clientUserAgent || undefined,
            }
          : {},
        custom_data: {
          currency: params.currency ?? order?.currency,
          value: params.valueMajor ?? (order ? Number((order.totalMinor / 100).toFixed(2)) : undefined),
          order_id: order?.publicRef,
        },
      },
    ],
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Meta CAPI ${env.META_GRAPH_API_VERSION} error (${res.status}): ${await res.text()}`);
  }
}
