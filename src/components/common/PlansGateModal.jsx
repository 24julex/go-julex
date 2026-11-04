import React, { useState, useEffect } from 'react';
import { api } from '@/services/api';
import { payForPlan, periodLabel, formatPrice, NOT_ENABLED_MESSAGE } from '@/services/planCheckout';
import { useAuth } from '@/context/AuthContext';
import { CheckCircle2, Loader2, ShieldCheck, X, AlertCircle } from 'lucide-react';

// ============================================================================
// PLAN GATE — shown whenever an unpublished-store action needs a plan.
// Plans are read live from the database. Picking a paid plan opens Razorpay
// Checkout (loaded only when the user clicks Pay); the plan is activated by the
// server only after the payment signature is verified. If online payment is not
// configured we say so plainly — nothing is ever faked.
// ============================================================================
export const PlansGateModal = ({ open, onClose, contextTitle, contextMessage, storeStatusApi, onPlanSelected, onPaid }) => {
  const auth = useAuth();
  const user = auth?.currentUser;
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(false);
  const [paying, setPaying] = useState(false);
  const [selected, setSelected] = useState(null);
  const [phase, setPhase] = useState('plans'); // plans | payment | success
  const [status, setStatus] = useState(null);
  const [notice, setNotice] = useState(null); // { tone: 'info' | 'error', text }

  const refreshStatus = () => {
    const fetchStatus = storeStatusApi || api.storeStatus.get;
    return fetchStatus().then((res) => { if (res?.success) setStatus(res.data); return res; }).catch(() => null);
  };

  useEffect(() => {
    if (!open) return;
    setSelected(null);
    setPhase('plans');
    setNotice(null);
    setLoading(true);
    api.plans.list()
      .then((res) => { if (res?.success) setPlans(res.data || []); })
      .catch(() => {})
      .finally(() => setLoading(false));
    refreshStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const choosePlan = async (plan) => {
    setNotice(null);
    if (!plan.allowsPublish || Number(plan.priceINR) === 0) {
      setNotice({ tone: 'info', text: 'The Free Preview lets you build and preview your store. Choose a paid plan whenever you are ready to publish.' });
      return;
    }
    setSelected(plan);
    setPhase('payment');
    onPlanSelected && onPlanSelected(plan);
  };

  const pay = async () => {
    if (!selected || paying) return;
    setPaying(true); setNotice(null);
    try {
      const result = await payForPlan(selected, { prefill: user ? { name: user.name, email: user.email } : undefined });
      if (result.status === 'success') {
        await refreshStatus();
        setPhase('success');
        onPaid && onPaid(selected);
      } else if (result.status === 'unconfigured') {
        // Keep the merchant's choice on record so support can activate the right plan
        api.plans.select(selected.id).catch(() => {});
        setNotice({ tone: 'info', text: result.message || NOT_ENABLED_MESSAGE });
      } else {
        setNotice({ tone: result.status === 'cancelled' ? 'info' : 'error', text: result.message });
      }
    } finally { setPaying(false); }
  };

  return (
    <div className="fixed inset-0 z-[200] bg-[#3A2504]/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="lp-glass-card w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-3xl p-5 sm:p-7 space-y-5 text-[#0F172A] bg-[#FFF9ED]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-serif text-xl font-black">
              {phase === 'plans' ? (contextTitle || 'Choose a Go Julex plan for your store') : phase === 'success' ? 'Your plan is active' : 'Complete your plan payment'}
            </h2>
            <p className="text-xs text-[#374151] mt-1">
              {phase === 'plans'
                ? (contextMessage || 'Your store setup is saved. Pick a plan to unlock publishing — you can also continue building and pay later.')
                : phase === 'success'
                  ? 'Payment verified. You can now publish your store.'
                  : 'Your store setup is saved. Publishing unlocks once your payment is verified.'}
            </p>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1.5 rounded-xl hover:bg-[#FFF3CE] text-stone-400 hover:text-stone-700 transition cursor-pointer"><X className="w-4 h-4" /></button>
        </div>

        {status && !status.canPublish && phase !== 'success' && (
          <div className="text-[11px] font-bold px-3 py-2 rounded-xl bg-white/70 border border-[#F2D9A6] text-[#8C5202]">
            Store status: {status.storeStatus || 'DRAFT'} · Plan: {status.subscription?.plan?.name || 'None selected'} — not activated
          </div>
        )}

        {notice && phase !== 'success' && (
          <div className={'flex items-start gap-2 text-xs font-bold px-3 py-2.5 rounded-xl border ' + (notice.tone === 'error' ? 'bg-red-50 border-red-200 text-red-800' : 'bg-white/80 border-[#F2D9A6] text-[#8C5202]')} role="status">
            <AlertCircle className="w-4 h-4 shrink-0 mt-px" /> <span>{notice.text}</span>
          </div>
        )}

        {phase === 'plans' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {loading && <p className="text-xs text-stone-500">Loading plans…</p>}
            {!loading && plans.map((plan) => (
              <button
                key={plan.id}
                onClick={() => choosePlan(plan)}
                disabled={loading}
                className={'text-left p-4 rounded-2xl border-2 transition cursor-pointer space-y-2 bg-white/80 ' + (plan.isPopular ? 'border-[#D88914] shadow-md' : 'border-[#F2D9A6] hover:border-[#D88914]')}
              >
                <div className="flex items-center justify-between">
                  <span className="font-serif font-black text-sm">{plan.name}</span>
                  {plan.badge && <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-[#FFF9ED] text-[#8C5202] border border-[#F2D9A6]">{plan.badge}</span>}
                </div>
                <p className="font-mono font-black text-lg text-[#B87309]">
                  {formatPrice(plan)}
                  <span className="text-[10px] text-stone-500 font-sans font-bold"> {periodLabel(plan.billingPeriod)}</span>
                </p>
                <p className="text-[11px] text-[#374151] leading-snug">{plan.description}</p>
                <ul className="text-[10.5px] text-[#475569] space-y-0.5">
                  {plan.features.slice(0, 4).map((f, i) => <li key={i}>✓ {f}</li>)}
                </ul>
                {!plan.allowsPublish && <p className="text-[10px] font-bold text-amber-700">Preview only — publishing requires a paid plan</p>}
              </button>
            ))}
          </div>
        )}

        {phase === 'payment' && selected && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-white/80 border border-[#F5C842] space-y-2">
              <p className="font-bold text-sm">{selected.name} — {formatPrice(selected)} <span className="text-[10px] text-stone-500 font-bold">{periodLabel(selected.billingPeriod)}</span></p>
              <p className="text-xs text-[#374151] leading-relaxed">
                Pay securely with UPI, card or netbanking through Razorpay. Your plan activates the moment the payment is verified — 0% platform fee on your sales, always.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={pay} disabled={paying} className="lp-gold-btn px-5 py-2.5 rounded-xl text-white font-extrabold text-xs flex items-center gap-2 disabled:opacity-60 cursor-pointer">
                {paying ? <><Loader2 className="w-4 h-4 animate-spin" /> Opening payment…</> : <><ShieldCheck className="w-4 h-4" /> Pay {formatPrice(selected)} securely</>}
              </button>
              <button onClick={() => { setPhase('plans'); setNotice(null); }} disabled={paying} className="px-4 py-2.5 rounded-xl bg-white hover:bg-[#FFF3CE] border border-[#F2D9A6] text-[#8C5202] font-bold text-xs transition cursor-pointer">
                Back to Plans
              </button>
            </div>
          </div>
        )}

        {phase === 'success' && selected && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <p className="text-xs text-emerald-900 leading-relaxed">
                <strong>{selected.name}</strong> is now active{status?.subscription?.expiresAt ? ` until ${new Date(status.subscription.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}. Head to your theme builder to publish your store.
              </p>
            </div>
            <button onClick={onClose} className="lp-gold-btn px-5 py-2.5 rounded-xl text-white font-extrabold text-xs cursor-pointer">Done</button>
          </div>
        )}

        {phase !== 'success' && (
          <div className="flex justify-between items-center pt-2 border-t border-[#F2D9A6]">
            <p className="text-[10px] text-stone-500">Plans are read live from the Go Julex database.</p>
            <button onClick={onClose} className="text-xs font-bold text-[#8C5202] hover:underline cursor-pointer">Continue building without paying</button>
          </div>
        )}
      </div>
    </div>
  );
};
