import crypto from 'crypto';

/** Minimal Stripe Checkout integration via the REST API (no SDK). Without a key, the built-in test checkout is used. */
export function stripeEnabled() { return !!process.env.STRIPE_SECRET_KEY; }

export async function createCheckout(opts: { invoiceId: number; number: string; amountPence: number; email?: string | null }) {
  const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  const body = new URLSearchParams({
    mode: 'payment',
    'line_items[0][price_data][currency]': 'gbp',
    'line_items[0][price_data][product_data][name]': `Medicolex invoice ${opts.number}`,
    'line_items[0][price_data][unit_amount]': String(opts.amountPence),
    'line_items[0][quantity]': '1',
    'metadata[invoice_id]': String(opts.invoiceId),
    success_url: `${appUrl}/solicitor/invoices/${opts.invoiceId}?ok=${encodeURIComponent('Thank you. Your payment is being confirmed.')}`,
    cancel_url: `${appUrl}/solicitor/invoices/${opts.invoiceId}`,
  });
  if (opts.email) body.set('customer_email', opts.email);
  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body,
  });
  const j: any = await res.json();
  if (!res.ok) throw new Error(j?.error?.message || 'Stripe error');
  return { id: j.id as string, url: j.url as string };
}

export function verifyStripeSignature(payload: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]));
  const t = parts.t, v1 = header.split(',').filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  if (!t || !v1.length) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex');
  return v1.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}
