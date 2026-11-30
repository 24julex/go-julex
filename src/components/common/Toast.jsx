import React from 'react';
import { useCart } from '../../context/CartContext';
import { CheckCircle2, Info, AlertCircle, X } from 'lucide-react';
import { FOCUS_RING, GLASS_CARD } from './amberUi';

export const Toast = () => {
  const { toastMessage, closeToast } = useCart();

  if (!toastMessage) return null;

  const isInfo = toastMessage.type === 'info';
  const isError = toastMessage.type === 'error';
  const accentColor = isError ? '#E11D48' : isInfo ? '#D88914' : '#059669';

  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      className="fixed bottom-6 right-6 left-6 sm:left-auto z-50 animate-bounce-short flex items-center gap-3.5 pl-4 pr-3 py-3.5 rounded-2xl transition-all duration-200 sm:max-w-md"
      style={{ ...GLASS_CARD, color: 'var(--text-primary)', borderLeft: `4px solid ${accentColor}`, boxShadow: '0 20px 45px -15px rgba(216,137,20,0.35), 0 4px 12px rgba(0,0,0,0.12)' }}
    >
      {/* Status Icon */}
      <div className="shrink-0" aria-hidden="true">
        {isInfo ? (
          <Info className="w-5 h-5" style={{ color: accentColor }} />
        ) : isError ? (
          <AlertCircle className="w-5 h-5" style={{ color: accentColor }} />
        ) : (
          <CheckCircle2 className="w-5 h-5" style={{ color: accentColor }} />
        )}
      </div>

      {/* Message Text */}
      <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
        {toastMessage.message}
      </p>

      {/* Close Button */}
      <button
        type="button"
        onClick={closeToast}
        className={`ml-auto p-1.5 rounded-lg transition-colors cursor-pointer hover:bg-black/5 ${FOCUS_RING}`}
        style={{ color: 'var(--text-muted)' }}
        title="Dismiss notification"
        aria-label="Dismiss notification"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
