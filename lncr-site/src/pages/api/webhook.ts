import type { APIRoute } from 'astro';
import Stripe from 'stripe';
import { env, getStripeSecretKey } from '../../utils/env';

export const POST: APIRoute = async ({ request }) => {
  const stripeSecretKey = getStripeSecretKey();
  const webhookSecret = env('STRIPE_WEBHOOK_SECRET');

  // Never accept unsigned events: anyone could POST a fake "checkout.session.completed".
  if (!stripeSecretKey || !webhookSecret || !webhookSecret.startsWith('whsec_')) {
    console.error('[Stripe Webhook] STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET not configured; rejecting event.');
    return new Response('Webhook not configured', { status: 503 });
  }

  const sig = request.headers.get('stripe-signature');
  if (!sig) {
    return new Response('Missing Stripe signature', { status: 400 });
  }

  const stripe = new Stripe(stripeSecretKey);
  let event: Stripe.Event;
  try {
    const rawBody = await request.text();
    event = await stripe.webhooks.constructEventAsync(rawBody, sig, webhookSecret);
  } catch (err: any) {
    console.error(`[Stripe Webhook] Signature verification failed: ${err?.message}`);
    return new Response('Invalid signature', { status: 400 });
  }

  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status !== 'paid' && session.payment_status !== 'no_payment_required') {
        console.log(`[Stripe Order Pending] ${session.id} payment_status=${session.payment_status}`);
        break;
      }
      const shipping = session.collected_information?.shipping_details;
      console.log(
        `[Stripe Order Paid] ${session.id} $${((session.amount_total || 0) / 100).toFixed(2)} ` +
          `digital=${session.metadata?.digitalSlugs || '-'} physical=${session.metadata?.hasPhysical === 'true'} ` +
          `ship_to=${shipping?.address ? `${shipping.address.city}, ${shipping.address.state} ${shipping.address.country}` : '-'}`
      );
      // TODO: send the order confirmation / digital-delivery email here, and record the
      // order so fulfilment doesn't depend on reading server logs.
      break;
    }
    case 'checkout.session.async_payment_failed': {
      const session = event.data.object as Stripe.Checkout.Session;
      console.warn(`[Stripe Order Failed] ${session.id}`);
      break;
    }
    default:
      break;
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
