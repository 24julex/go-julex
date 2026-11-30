import React from 'react';
import { Link } from 'react-router-dom';
import { Hero } from '../../components/customer/Hero';
import { WatchCard } from '../../components/customer/WatchCard';
import { useProducts } from '../../context/ProductContext';
import { ArrowRight, Zap } from 'lucide-react';
import { DISPLAY_FONT, FOCUS_RING, GLASS_CARD } from '../../components/common/amberUi';

const SECTION_RULE = { borderBottom: '1px solid var(--border-card)' };

export const HomePage = () => {
  const { products, brands } = useProducts();

  const featuredProducts = products.filter((p) => p.isFeatured).slice(0, 4);
  const newArrivals = products.filter((p) => p.isNewArrival).slice(0, 4);

  return (
    <div className="space-y-16 pb-20">
      {/* Hero Showcase */}
      <Hero />

      {/* 0% Commission SaaS Teaser Banner */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="lp-glass-card-popular p-8 sm:p-10 rounded-3xl relative overflow-hidden flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-bold text-xs uppercase tracking-wider" style={{ backgroundColor: 'rgba(216,137,20,0.14)', color: '#8C5202' }}>
              <Zap className="w-3.5 h-3.5" aria-hidden="true" /> Direct-to-Consumer SaaS
            </span>
            <h2 className="text-2xl sm:text-3xl font-black" style={{ ...DISPLAY_FONT, color: '#1F1608' }}>
              Are you an Independent Brand or Artisan?
            </h2>
            <p className="text-xs sm:text-sm leading-relaxed" style={{ color: '#5C4524' }}>
              Run your independent storefront with GO JULEX and pay no platform commission on orders. Payment provider fees may apply.
            </p>
          </div>

          <div className="shrink-0">
            <Link
              to="/plans"
              className={`lp-gold-btn px-7 py-3.5 rounded-full text-white font-bold text-xs flex items-center gap-2 ${FOCUS_RING}`}
            >
              Explore 0% Fee Plans <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>

      {/* Featured Artisan Creations */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4" style={SECTION_RULE}>
          <div>
            <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--accent)' }}>
              Direct from the Maker
            </span>
            <h2 className="text-2xl sm:text-3xl font-black mt-1" style={{ ...DISPLAY_FONT, color: 'var(--text-primary)' }}>
              Curated Artisan Highlights
            </h2>
          </div>
          <Link
            to="/catalog"
            className={`text-xs font-bold flex items-center gap-1 transition rounded-lg px-1 hover:opacity-80 ${FOCUS_RING}`}
            style={{ color: 'var(--accent)' }}
          >
            View Complete Catalog <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {featuredProducts.map((product) => (
            <WatchCard key={product.id} product={product} />
          ))}
        </div>
      </div>

      {/* Independent Brands Guild Spotlight */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--accent)' }}>
            Verified Creators
          </span>
          <h2 className="text-2xl sm:text-3xl font-black" style={{ ...DISPLAY_FONT, color: 'var(--text-primary)' }}>
            Independent Brands & Artisan Studios
          </h2>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
            Every studio on Go Julex operates on our 0% fee model, passing genuine craftsmanship savings directly to you.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {brands.slice(0, 8).map((b, idx) => {
            const brandName = typeof b === 'string' ? b : (b?.name || `Brand ${idx + 1}`);
            return (
              <Link
                key={brandName || idx}
                to={`/catalog?brand=${encodeURIComponent(brandName)}`}
                className={`p-5 rounded-2xl text-center space-y-2 transition-all hover:-translate-y-1 ${FOCUS_RING}`}
                style={GLASS_CARD}
              >
                <div className="w-10 h-10 rounded-xl flex items-center justify-center mx-auto font-black text-sm" style={{ backgroundColor: 'rgba(216,137,20,0.12)', border: '1px solid rgba(216,137,20,0.32)', color: 'var(--accent)' }}>
                  {brandName.charAt(0)}
                </div>
                <h3 className="text-xs font-bold truncate" style={{ ...DISPLAY_FONT, color: 'var(--text-primary)' }}>{brandName}</h3>
                <span className="text-[11px] text-emerald-600 font-semibold block">0% Platform Cut</span>
              </Link>
            );
          })}
        </div>
      </div>

      {/* New Arrivals Grid */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4" style={SECTION_RULE}>
          <div>
            <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--accent)' }}>
              Fresh Off the Workbench
            </span>
            <h2 className="text-2xl sm:text-3xl font-black mt-1" style={{ ...DISPLAY_FONT, color: 'var(--text-primary)' }}>
              New Studio Arrivals
            </h2>
          </div>
          <Link
            to="/catalog"
            className={`text-xs font-bold flex items-center gap-1 transition rounded-lg px-1 hover:opacity-80 ${FOCUS_RING}`}
            style={{ color: 'var(--accent)' }}
          >
            Explore All New Pieces <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {newArrivals.map((product) => (
            <WatchCard key={product.id} product={product} />
          ))}
        </div>
      </div>
    </div>
  );
};
