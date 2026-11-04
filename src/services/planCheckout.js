import { api } from '@/services/api';

// ============================================================================
// Plan purchase via Razorpay Checkout.
//   * the Razorpay script is loaded lazily, only when the user clicks Pay
//   * if the server says payments are not configured we say so honestly —
//     nothing is ever reported as paid unless /payments/verify confirmed it
// ============================================================================
export const SUPPORT_WHATSAPP = '99404 15353';
export const NOT_ENABLED_MESSAGE = `Online payment isn't enabled yet — contact support on WhatsApp ${SUPPORT_WHATSAPP} to activate your plan.`;

const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';
let scriptPromise = null;

const loadCheckoutScript = () => {
  if (typeof window !== 'undefined' && window.Razorpay) return Promise.resolve(true);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve) => {
    const el = document.createElement('script');
    el.src = CHECKOUT_SRC;
    el.async = true;
    el.onload = () => resolve(Boolean(window.Razorpay));
    el.onerror = () => { scriptPromise = null; el.remove(); resolve(false); };
    document.body.appendChild(el);
  });
  return scriptPromise;
};

export const periodLabel = (billingPeriod) => {
  switch (billingPeriod) {
    case 'MONTHLY': return '/ month';
    case 'SIX_MONTH': return '/ 6 months';
    case 'ONE_YEAR': return '/ year';
    case 'TWO_YEAR': return '/ 2 years';
    default: return '';
  }
};

export const formatPrice = (plan) => (!plan || Number(plan.priceINR) === 0 ? 'Free' : `₹${Number(plan.priceINR).toLocaleString('en-IN')}`);

// Resolves with { status, message }:
//   'success'      payment verified by the server, plan is ACTIVE
//   'unconfigured' server has no payment keys (or Razorpay is unreachable) — nothing charged
//   'cancelled'    user closed the Razorpay window
//   'error'        anything else (message explains; nothing is marked as paid)
export const payForPlan = async (plan, { prefill } = {}) => {
  try {
    const cfg = await api.payments.config();
    if (!cfg?.success || !cfg.configured) return { status: 'unconfigured', message: NOT_ENABLED_MESSAGE };

    const created = await api.payments.createOrder(plan.id);
    if (created?.success === false && /not configured/i.test(created.message || '')) {
      return { status: 'unconfigured', message: NOT_ENABLED_MESSAGE };
    }
    if (!created?.success || !created.data?.orderId) {
      return { status: 'error', message: created?.message || 'Could not start the payment. Please try again.' };
    }
    const order = created.data;

    const loaded = await loadCheckoutScript();
    if (!loaded) return { status: 'error', message: 'Could not load the secure payment window. Check your connection and try again.' };

    return await new Promise((resolve) => {
      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        order_id: order.orderId,
        name: 'Go Julex',
        description: `${order.plan?.name || plan.name} plan`,
        prefill: prefill || undefined,
        theme: { color: '#D88914' },
        handler: async (response) => {
          const verified = await api.payments.verify({
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature
          });
          if (verified?.success) resolve({ status: 'success', message: verified.message || 'Payment verified. Your plan is active.' });
          else resolve({ status: 'error', message: `${verified?.message || 'We could not verify the payment.'} If money was deducted, contact support on WhatsApp ${SUPPORT_WHATSAPP}.` });
        },
        modal: { ondismiss: () => resolve({ status: 'cancelled', message: 'Payment cancelled. Nothing was charged.' }) }
      });
      // A failed attempt is shown (and can be retried) inside Razorpay's own window;
      // we only resolve on a verified success or when the window is closed.
      rzp.open();
    });
  } catch (e) {
    return { status: 'error', message: 'Something went wrong starting the payment. Please try again.' };
  }
};
