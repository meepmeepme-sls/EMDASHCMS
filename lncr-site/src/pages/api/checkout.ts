import type { APIRoute } from 'astro';
import Stripe from 'stripe';
import { IS_DEV, getSiteOrigin, getStripeSecretKey } from '../../utils/env';
import { resolveCart } from '../../utils/shop';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

const SHIPPING_RATES: Record<'usps_ground' | 'usps_priority', Stripe.Checkout.SessionCreateParams.ShippingOption> = {
  usps_ground: {
    shipping_rate_data: {
      type: 'fixed_amount',
      fixed_amount: { amount: 895, currency: 'usd' },
      display_name: 'USPS Ground Advantage (3-5 business days)',
      delivery_estimate: {
        minimum: { unit: 'business_day', value: 3 },
        maximum: { unit: 'business_day', value: 5 },
      },
    },
  },
  usps_priority: {
    shipping_rate_data: {
      type: 'fixed_amount',
      fixed_amount: { amount: 1495, currency: 'usd' },
      display_name: 'USPS Priority Mail (1-3 business days)',
      delivery_estimate: {
        minimum: { unit: 'business_day', value: 1 },
        maximum: { unit: 'business_day', value: 3 },
      },
    },
  },
};

export const POST: APIRoute = async ({ request }) => {
  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request.' }, 400);
  }

  // Prices, titles and the digital flag all come from the CMS, not the browser.
  const resolved = await resolveCart(body?.items);
  if (!resolved.ok) return json({ error: resolved.error }, 400);
  const lines = resolved.lines;

  const siteOrigin = getSiteOrigin(request);
  const digitalSlugs = lines.filter((l) => l.isDigital).map((l) => l.slug);
  const hasPhysical = lines.some((l) => !l.isDigital);

  const stripeSecretKey = getStripeSecretKey();
  if (!stripeSecretKey) {
    if (!IS_DEV) {
      console.error('[Checkout] STRIPE_SECRET_KEY is missing or invalid; refusing to take orders.');
      return json({ error: 'Checkout is temporarily unavailable. Please try again later.' }, 503);
    }
    // Local development only: simulate a completed checkout without Stripe.
    console.warn('[Checkout] No Stripe key in dev. Simulating checkout.');
    const params = new URLSearchParams({ session_id: `sim_session_${Date.now()}`, mode: 'sandbox' });
    if (digitalSlugs.length) params.set('digital', digitalSlugs.join(','));
    return json({ url: `${siteOrigin}/checkout/success?${params}`, mode: 'sandbox' });
  }

  const line_items: Stripe.Checkout.SessionCreateParams.LineItem[] = lines.map((line) => {
    const imageUrl = new URL(line.image, siteOrigin).href;
    return {
      price_data: {
        currency: 'usd',
        product_data: {
          name: line.title + (line.optionLabel ? ` (${line.optionLabel})` : ''),
          // Stripe can only fetch public https images.
          images: imageUrl.startsWith('https://') ? [imageUrl] : [],
          metadata: {
            slug: line.slug,
            option: (line.optionLabel || '').slice(0, 450),
            isDigital: line.isDigital ? 'true' : 'false',
          },
        },
        unit_amount: line.unitAmountCents,
      },
      quantity: line.quantity,
    };
  });

  const sessionParams: Stripe.Checkout.SessionCreateParams = {
    mode: 'payment',
    line_items,
    success_url: `${siteOrigin}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${siteOrigin}/cart`,
    // Metadata values are limited to 500 characters.
    metadata: {
      hasDigital: digitalSlugs.length ? 'true' : 'false',
      hasPhysical: hasPhysical ? 'true' : 'false',
      digitalSlugs: digitalSlugs.join(',').slice(0, 500),
    },
  };

  if (hasPhysical) {
    sessionParams.shipping_address_collection = { allowed_countries: ['US', 'CA'] };
    const preferred = body?.shippingRateId === 'usps_priority' ? 'usps_priority' : 'usps_ground';
    const other = preferred === 'usps_priority' ? 'usps_ground' : 'usps_priority';
    // Stripe pre-selects the first option.
    sessionParams.shipping_options = [SHIPPING_RATES[preferred], SHIPPING_RATES[other]];
  }

  try {
    const stripe = new Stripe(stripeSecretKey);
    const session = await stripe.checkout.sessions.create(sessionParams);
    return json({ url: session.url });
  } catch (err) {
    // Log details server-side; don't leak Stripe internals to the browser.
    console.error('[Stripe Checkout Error]', err);
    return json({ error: 'Unable to start checkout. Please try again.' }, 502);
  }
};
