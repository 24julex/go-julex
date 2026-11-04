import React from 'react';
import { Link } from 'react-router-dom';
import { Compass, ArrowLeft } from 'lucide-react';
import { DISPLAY_FONT, FOCUS_RING, GLASS_CARD } from '../components/common/amberUi';

export const NotFoundPage = () => {
  return (
    <div className="min-h-[70vh] flex items-center justify-center p-4 bg-gradient-to-b from-[#FFF9ED] via-[#FDF3E1] to-[#FAF0DD] dark:from-transparent dark:via-transparent dark:to-transparent">
      <div className="p-10 sm:p-12 rounded-3xl text-center space-y-6 max-w-md w-full" style={GLASS_CARD}>
        <div className="w-16 h-16 rounded-full mx-auto flex items-center justify-center" style={{ backgroundColor: 'rgba(216,137,20,0.12)', border: '1px solid rgba(216,137,20,0.32)' }}>
          <Compass className="w-8 h-8" style={{ color: 'var(--accent)' }} aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--accent)' }}>404 Error</span>
          <h1 className="text-3xl font-black" style={{ ...DISPLAY_FONT, color: 'var(--text-primary)' }}>Page not found</h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            The page you are looking for does not exist or has been moved.
          </p>
        </div>
        <div>
          <Link
            to="/"
            className={`lp-gold-btn inline-flex items-center gap-2 px-6 py-3 rounded-full text-white font-bold text-xs ${FOCUS_RING}`}
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back to Go Julex
          </Link>
        </div>
      </div>
    </div>
  );
};
