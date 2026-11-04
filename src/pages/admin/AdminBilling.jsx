import React, { useState, useEffect } from 'react';
import { api } from '@/services/api';
import { payForPlan, periodLabel, formatPrice, NOT_ENABLED_MESSAGE } from '@/services/planCheckout';
import { useAuth } from '@/context/AuthContext';
import { CheckCircle2, CreditCard, AlertTriangle, Loader2, ShieldCheck } from 'lucide-react';

// ============================================================================
// BILLING — merchant dashboard page. Shows the REAL plan catalogue from the
// database. Paying opens Razorpay Checkout (script loaded only on click); the
// server activates the plan only after the payment signature is verified. If
// online payment is not configured we say so honestly instead of faking success.
// ============================================================================
export const AdminBilling = () => {
  const auth = useAuth();
  const user = auth?.currentUser;
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState(null);
  const [payingId, setPayingId] = useState(null);
  const [notice, setNotice] = useState(null); // { tone: 'success' | 'info' | 'error', text }

  const refreshStatus = async () => {
    const st = await api.storeStatus.get().catch(() => null);
    if (st?.success) setStatus(st.data);
    return st;
  };

  useEffect(() => {
    setLoading(true);
    Promise.all([
      api.plans.list().catch(() => null),
      api.storeStatus.get().catch(() => null)
    ]).then(([plansRes, statusRes]) => {
      if (plansRes?.success) setPlans(plansRes.data || []);
      if (statusRes?.success) setStatus(statusRes.data);
    }).finally(() => setLoading(false));
  }, []);

  const buy = async (plan) => {
    if (payingId) return;
    setPayingId(plan.id); setNotice(null);
    try {
      const result = await payForPlan(plan, { prefill: user ? { name: user.name, email: user.email } : undefined });
      if (result.status === 'success') {
        await refreshStatus();
        setNotice({ tone: 'success', text: `${plan.name} is now active. You can publish your store from the theme builder.` });
      } else if (result.status === 'unconfigured') {
        // Record the choice so support can activate the right plan
        api.plans.select(plan.id).then(refreshStatus).catch(() => {});
        setNotice({ tone: 'info', text: result.message || NOT_ENABLED_MESSAGE });
      } else {
        setNotice({ tone: result.status === 'cancelled' ? 'info' : 'error', text: result.message });
      }
    } finally { setPayingId(null); }
  };

  const sub = status?.subscription;
  const noticeStyle = {
    success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    info: 'border-[#F2D9A6] bg-[#FFF9ED] text-[#8C5202]',
    error: 'border-red-200 bg-red-50 text-red-800'
  };

  return (
    <div className="space-y-6 pb-16 text-[#0F172A]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#F2D9A6] pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-serif flex items-center gap-2.5">
            <CreditCard className="w-6 h-6 text-[#B87309]" /> Billing & Plans
          </h1>
          <p className="text-xs text-[#374151] mt-1">
            Choose a Go Julex plan to publish your store live. You can build and explore everything for free — payment is only needed to go live.
          </p>
        </div>
      </div>

      {/* Current status */}
      {status && (
        <div className={'p-4 rounded-2xl border space-y-1.5 ' + (status.canPublish ? 'border-emerald-200 bg-emerald-50' : 'border-amber-300 bg-amber-50')}>
          <div className="flex items-center gap-2">
            {status.canPublish ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-600" />
            )}
            <p className="text-sm font-black">
              {status.canPublish ? 'Your store is authorized to publish' : 'Your store is not live yet'}
            </p>
          </div>
          <p className="text-xs opacity-80">
            {status.canPublish
              ? `You have an active plan${sub?.plan?.name ? ` (${sub.plan.name})` : ''}${sub?.expiresAt ? ` valid until ${new Date(sub.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}. Publish your store from the theme builder when you're ready.`
              : sub?.plan?.name
                ? `Plan selected: ${sub.plan.name} — payment pending. Your store setup is saved; publishing unlocks once payment is completed.`
                : 'No plan selected yet. Pick a plan below to get started.'}
          </p>
        </div>
      )}

      {notice && (
        <div className={'p-3 rounded-xl border text-xs font-bold ' + noticeStyle[notice.tone]} role="status">{notice.text}</div>
      )}

      {/* Plans grid */}
      {loading && <p className="text-xs text-stone-500">Loading plans…</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {!loading && plans.map((plan) => {
          const isCurrent = sub?.status === 'ACTIVE' && sub?.plan?.id === plan.id;
          const isFree = Number(plan.priceINR) === 0 || !plan.allowsPublish;
          const isPaying = payingId === plan.id;
          return (
            <div
              key={plan.id}
              className={'p-5 rounded-3xl space-y-3 flex flex-col ' + (isCurrent ? 'lp-glass-card-popular' : 'lp-glass-card')}
            >
              {plan.badge && (
                <span className="inline-block self-start px-2.5 py-0.5 rounded-full text-[9px] font-bold bg-[#FFF9ED] text-[#8C5202] border border-[#F2D9A6]">{plan.badge}</span>
              )}
              <h3 className="font-serif font-black text-sm">{plan.name}</h3>
              <p className="font-mono font-black text-xl text-[#B87309]">
                {formatPrice(plan)}
                <span className="text-[10px] text-stone-500 font-sans font-bold"> {periodLabel(plan.billingPeriod)}</span>
              </p>
              <p className="text-[11px] text-[#374151] leading-snug">{plan.description}</p>
              <ul className="text-[10.5px] text-[#475569] space-y-0.5 flex-1">
                {plan.features.slice(0, 5).map((f, i) => <li key={i}>✓ {f}</li>)}
              </ul>
              {isFree ? (
                <p className="text-[10px] font-bold text-stone-500 text-center py-2.5">Build &amp; preview — publishing needs a paid plan</p>
              ) : (
                <button
                  onClick={() => buy(plan)}
                  disabled={Boolean(payingId)}
                  className={'w-full py-2.5 rounded-xl text-xs font-extrabold transition cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-60 ' + (isCurrent ? 'bg-white text-[#8C5202] border border-[#D88914] hover:bg-[#FFF3CE]' : 'lp-gold-btn text-white')}
                >
                  {isPaying
                    ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Opening payment…</>
                    : isCurrent
                      ? 'Renew plan'
                      : <><ShieldCheck className="w-3.5 h-3.5" /> Pay {formatPrice(plan)} &amp; activate</>}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-[10.5px] text-stone-500">
        Payments are processed securely by Razorpay (UPI, cards, netbanking). Your plan activates only after the payment is verified. Need help? WhatsApp 99404 15353.
      </p>
    </div>
  );
};
