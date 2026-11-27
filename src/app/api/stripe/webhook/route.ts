import { NextResponse } from 'next/server';
import { verifyStripeSignature } from '@/lib/stripe';
import { recordPayment } from '@/lib/finance';
import { get } from '@/lib/db';

export async function POST(req: Request) {
  const payload = await req.text();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !verifyStripeSignature(payload, req.headers.get('stripe-signature'), secret)) return new NextResponse('Invalid signature', { status: 400 });
  const event = JSON.parse(payload);
  if (event.type === 'checkout.session.completed') {
    const s = event.data.object;
    const invId = Number(s.metadata?.invoice_id);
    if (invId && !get('SELECT 1 FROM payments WHERE reference = ?', [s.id])) await recordPayment(invId, Number(s.amount_total), 'stripe', s.id, null, 'Stripe');
  }
  return NextResponse.json({ received: true });
}
