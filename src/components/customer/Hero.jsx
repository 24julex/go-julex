import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Store, Sparkles } from 'lucide-react';
import { DISPLAY_FONT, FOCUS_RING, GLASS_CARD } from '../common/amberUi';

export const Hero = () => {
  return (
    <section className="amber-shell relative overflow-hidden pt-12 pb-20 lg:pt-20 lg:pb-28 transition-colors duration-200" style={{ backgroundColor: 'var(--bg-page)' }}>
      {/* Amber orbs (light mode only — hidden in dark by the amber-orb rule) */}
      <div className="amber-orb -top-24 -left-24 w-[480px] h-[480px] bg-gradient-to-br from-[#FFE3A8]/60 via-[#FDD383]/40 to-transparent" aria-hidden="true" />
      <div className="amber-orb top-1/3 -right-32 w-[520px] h-[520px] bg-gradient-to-bl from-[#F6BA47]/25 via-[#FFE8B8]/40 to-transparent" aria-hidden="true" />
      {/* Dark-mode ambient glow */}
      <div
        className="hidden dark:block absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[400px] rounded-full blur-3xl pointer-events-none opacity-30"
        style={{ background: 'radial-gradient(ellipse, rgba(212,160,23,0.25) 0%, transparent 70%)' }}
        aria-hidden="true"
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <div className="text-center max-w-4xl mx-auto space-y-6">
          {/* Badge */}
          <div
            className="lp-glass-pill inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-widest shadow-sm"
            style={{ color: '#8C5202' }}
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> Direct-to-Consumer • 0% Platform Fee
          </div>

          {/* Headline */}
          <h1
            className="text-3xl sm:text-5xl lg:text-6xl font-black tracking-tight leading-[1.12] transition-colors duration-200"
            style={{ ...DISPLAY_FONT, color: 'var(--text-primary)' }}
          >
            Empowering Independent Creators with{' '}
            <span className="gold-gradient-text">0% Platform Fees</span>
          </h1>

          {/* Subtitle */}
          <p
            className="text-sm sm:text-base lg:text-lg max-w-2xl mx-auto leading-relaxed transition-colors duration-200"
            style={{ color: 'var(--text-secondary)' }}
          >
            Discover authentic handcrafted goods, boutique fashion, and artisan products directly from independent makers. Merchants keep{' '}
            <strong style={{ color: 'var(--text-primary)' }}>100% of their revenue</strong>{' '}
            with flat, predictable SaaS subscriptions.
          </p>

          {/* CTAs */}
          <div className="flex flex-wrap items-center justify-center gap-4 pt-4">
            <Link
              to="/catalog"
              className={`lp-gold-btn px-8 py-4 rounded-full font-bold text-xs sm:text-sm flex items-center gap-2 text-white ${FOCUS_RING}`}
            >
              <Store className="w-4 h-4" aria-hidden="true" /> Shop Now
            </Link>

            <Link
              to="/catalog"
              className={`px-7 py-4 rounded-full font-bold text-xs sm:text-sm transition-all duration-300 flex items-center gap-2 hover:-translate-y-0.5 ${FOCUS_RING}`}
              style={{ border: '2px solid var(--border-input)', color: 'var(--text-primary)', backgroundColor: 'transparent' }}
            >
              View Collections
            </Link>

            <Link
              to="/plans"
              className={`px-7 py-4 rounded-full font-bold text-xs sm:text-sm transition-all duration-300 flex items-center gap-2 hover:-translate-y-0.5 ${FOCUS_RING}`}
              style={{ border: '1px solid var(--border-card)', color: 'var(--accent)', backgroundColor: 'transparent' }}
            >
              Start your own store <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>

          {/* Trust Metrics */}
          <div
            className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-10 text-left"
            style={{ borderTop: '1px solid var(--border-subtle)' }}
          >
            {[
              { value: '0%', label: 'Sales Commission', color: 'var(--accent)' },
              { value: '100%', label: 'Revenue Retained', color: '#059669' },
              { value: 'Flat Tier', label: '6-Mo & 1-Yr SaaS', color: 'var(--text-primary)' },
              { value: 'Direct', label: 'Maker-to-Consumer', color: 'var(--accent)' }
            ].map((m) => (
              <div key={m.label} className="p-4 rounded-2xl" style={GLASS_CARD}>
                <span className="text-2xl font-black" style={{ ...DISPLAY_FONT, color: m.color }}>{m.value}</span>
                <p className="text-[11px] uppercase tracking-wider font-semibold mt-0.5" style={{ color: 'var(--text-muted)' }}>{m.label}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
