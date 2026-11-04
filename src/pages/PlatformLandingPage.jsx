import React, { useEffect, useRef, useState } from 'react';
import { api } from '@/services/api';
import { Link } from 'react-router-dom';
import { AuthModal } from '../components/common/AuthModal';

// ============================================================================
// GO JULEX PLATFORM LANDING — port of the "Luminous Amber" redesign
// (stitch_e_commerce_landing_page_redesign). Fixed glass header, domain
// provisioning simulator (4 states), live storefront simulator (4 preset
// stores × dual/desktop/mobile viewports, 8s cinematic auto-tour), template
// studio, DNS guide, claim bar and glass footer. Every CTA routes into the
// shared AuthModal (sign in / create store). /admin/login renders this same
// page with the Sign In tab open — there is exactly one home page.
// ============================================================================

const LOGO_SRC = '/images/go-julex-logo.png';
const WHATSAPP_URL = 'https://wa.me/919940415353';

const Mat = ({ children, className = '' }) => <span className={`lp-mat ${className}`}>{children}</span>;

const STORES = {
  botanicals: {
    label: 'Solstice Botanicals', icon: '🌿', domain: 'www.solstice-botanicals.in',
    logoText: 'SB', title: 'Solstice Botanicals & Wellness', tagline: 'Artisanal Fine Herbal Apothecary',
    bannerPill: 'Seasonal Small-Batch Harvest',
    bannerTitle: 'Pure Royal Kashmiri Saffron & Cold-Pressed Botanical Elixir',
    bannerDesc: 'Handpicked single-estate wellness botanicals with 100% transparency. Directly packed at source with no middleman margins.',
    bannerBtn: 'Shop Harvest 2025', graphicTitle: 'Sovereign Reserve', bannerIcon: '🌿',
    bagCount: '2 Items', bagTotal: '₹3,450', mobBanner: '1-Tap WhatsApp Checkout Enabled',
    products: [
      { cat: 'Harvest Reserve', name: 'Golden Saffron Elixir 50ml', desc: 'Pure Mogra saffron strands infused with sweet almond & vetiver extract.', price: '₹1,890', oldPrice: '₹2,400', badge: 'FREE SHIPPING', img: '/theme-images/organic-1.webp' },
      { cat: 'Vedic Restorative', name: 'Nilgiri Herbal Face Oil', desc: 'Wildcrafted cold-pressed botanical drops for daily skin rejuvenation.', price: '₹1,560', oldPrice: '', badge: 'BESTSELLER', img: '/theme-images/tea-2.jpg' },
      { cat: 'Artisan Keepsake', name: 'Botanical Brass Bath Tub Set', desc: 'Carved solid brass handcrafted vanity box for storing rare salts.', price: '₹2,490', oldPrice: '', badge: 'Low Stock • 4 left', img: '/theme-images/craft-1.webp' }
    ]
  },
  jewels: {
    label: 'Aura Heritage Jewels', icon: '✨', domain: 'www.auraheritage-jewels.in',
    logoText: 'AH', title: 'Aura Heritage Jewels Atelier', tagline: 'Handcrafted Polki & 22k Temple Gold',
    bannerPill: 'Bridal Atelier 2025 Release',
    bannerTitle: 'Handcrafted Royal Polki & Emerald Temple Heritage Sets',
    bannerDesc: 'Bespoke heirlooms meticulously crafted by generational master karigars in Jaipur & Bikaner.',
    bannerBtn: 'Explore Bridal Collection', graphicTitle: 'Royal Polki Atelier', bannerIcon: '✨',
    bagCount: '1 Heirloom', bagTotal: '₹14,850', mobBanner: 'Direct WhatsApp Concierge & Custom Sizing',
    products: [
      { cat: 'Temple Jewellery', name: 'Imperial Polki Choker Necklace', desc: 'Uncut real emerald and ruby cabochon setting on micro-engraved 22k gold foil.', price: '₹12,400', oldPrice: '₹15,000', badge: 'HANDCRAFTED', img: '/theme-images/jewelry-1.jpg' },
      { cat: 'Atelier Jhumkas', name: 'Filigree Bell Chandelier Earrings', desc: 'Delicate hand-hammered wirework finished with freshwater seed pearls.', price: '₹2,450', oldPrice: '₹3,200', badge: 'HOT SELLER', img: '/theme-images/jewelry-2.jpg' },
      { cat: 'Velvet Keepsake', name: 'Hand-Carved Peacock Treasure Chest', desc: 'Solid cast brass box with scarlet velvet lining for precious rings and coins.', price: '₹2,100', oldPrice: '', badge: 'LIMITED 2025', img: '/theme-images/jewelry-3.jpg' }
    ]
  },
  pantry: {
    label: 'Vedic Earth Millets', icon: '🌾', domain: 'www.vedicearth-pantry.in',
    logoText: 'VE', title: 'Vedic Earth Organic Millets & Pantry', tagline: 'Farm-Direct Ancient Grains & Stone-Ground Spices',
    bannerPill: 'Direct Farmer Collective',
    bannerTitle: 'Unpolished Foxtail Millets, Vedic Ghee & Lakadong Turmeric',
    bannerDesc: 'Sourced from organic certified marginal farmers in Rayalaseema & Meghalaya. 0% preservatives, 100% wholesome nutrition.',
    bannerBtn: 'Explore Pantry Bundles', graphicTitle: 'Pure Vedic Harvest', bannerIcon: '🌾',
    bagCount: '3 Bundles', bagTotal: '₹1,240', mobBanner: 'Auto-Replenish WhatsApp Subscription',
    products: [
      { cat: 'Heritage Grain', name: 'Unpolished Foxtail Millet (Pack of 3)', desc: 'Rich in dietary fiber and naturally low glycemic index grain.', price: '₹480', oldPrice: '₹600', badge: 'ORGANIC CERT', img: '/theme-images/tea-1.jpg' },
      { cat: 'Golden Spice', name: 'High-Curcumin Lakadong Turmeric (500g)', desc: 'Grown in the pristine hills of Jaintia with 8.5% natural curcumin.', price: '₹390', oldPrice: '', badge: 'HIGH CURCUMIN', img: '/theme-images/tea-3.jpg' },
      { cat: 'Pantry Crockery', name: 'Handcrafted Clay Spice Pot Trio', desc: 'Breathable terracotta jars seasoned with natural linseed oil.', price: '₹370', oldPrice: '', badge: 'EARTH MADE', img: '/theme-images/tea-4.jpg' }
    ]
  },
  couture: {
    label: 'Maison Privée Atelier', icon: '👗', domain: 'www.maisonprivee-couture.in',
    logoText: 'MP', title: 'Maison Privée Haute Couture', tagline: 'Modern Tailored Silhouettes & Handwoven Silks',
    bannerPill: 'Spring / Summer Runway',
    bannerTitle: 'Hand-Pleated Organza & Raw Mulberry Silk Ensembles',
    bannerDesc: 'Architectural drapes and quiet luxury tailoring crafted in conscious small-batch micro factories.',
    bannerBtn: 'View Runway Lookbook', graphicTitle: 'Maison Runway Drop', bannerIcon: '👗',
    bagCount: '1 Outfit', bagTotal: '₹18,500', mobBanner: 'Direct WhatsApp Custom Tailoring',
    products: [
      { cat: 'Couture Ensemble', name: 'Champagne Silk Hand-Pleated Overlay', desc: 'Raw Mulberry silk cape with gold Zari border and flowing side vents.', price: '₹14,500', oldPrice: '₹18,000', badge: 'RUNWAY LOOK 01', img: '/theme-images/fashion-1.png' },
      { cat: 'Jeweled Accent', name: 'Gold Dipped Architectural Cuff', desc: 'Minimalist statement cuff in solid brass finished with satin 24k polish.', price: '₹4,000', oldPrice: '', badge: 'LIMITED EDITION', img: '/theme-images/fashion-2.jpg' },
      { cat: 'Atelier Case', name: 'Gilded Velvet Lookbook Box', desc: 'Structured keepsakes with magnetic brass closure and gold monogram.', price: '₹1,950', oldPrice: '', badge: 'ATELIER EXCLUSIVE', img: '/theme-images/fashion-3.jpg' }
    ]
  }
};
const STORE_KEYS = Object.keys(STORES);
const TOUR_INTERVAL_MS = 8000;

// Simulator states for the custom-domain provisioning flow.
const SIM_STATES = {
  default: { label: 'Default Preview', pill: 'Default Preview', ring: 'text-[#B87309] bg-[#D88914]/15 border-[#D88914]/30' },
  validating: { label: 'Validating & Connecting', pill: 'Domain Provisioning & Edge Sync', ring: 'text-[#B87309] bg-[#D88914]/15 border-[#D88914]/30' },
  success: { label: 'Success / Live', pill: 'Storefront Live on Edge', ring: 'text-emerald-800 bg-emerald-100 border-emerald-300' },
  error: { label: 'Domain Taken Error', pill: 'Handle Unavailable', ring: 'text-rose-800 bg-rose-100 border-rose-300' }
};
const SIM_STATE_KEYS = Object.keys(SIM_STATES);

const NAV_LINKS = [
  ['#pricing-plans', 'Transparent Pricing'],
  ['#simulation-stage', 'Store Showcase'],
  ['#template-studio', 'Platform Features'],
  ['#dns-guide', 'Custom Domains']
];

const Nav = ({ onStart, onSignIn }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
  <header className="fixed top-0 left-0 right-0 w-full z-50 px-4 sm:px-8 py-3.5">
    <div className="max-w-7xl mx-auto lp-glass-card rounded-2xl px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 md:gap-4 shrink-0">
        <Link to="/" className="flex items-center gap-2 group" aria-label="Gojulex home">
          <img src={LOGO_SRC} alt="Gojulex Logo" className="h-9 sm:h-11 w-auto object-contain transition-transform group-hover:scale-105" />
        </Link>
      </div>
      <nav className="hidden xl:flex items-center gap-3 2xl:gap-4">
        <a className="font-semibold text-sm text-[#4E391A] hover:text-brand-amber transition-colors flex items-center gap-1 whitespace-nowrap" href="#pricing-plans">
          <span>Transparent Pricing</span>
          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-brand-gold/15 text-brand-amber">0% Fee</span>
        </a>
        <a className="font-semibold text-sm text-[#4E391A] hover:text-brand-amber transition-colors whitespace-nowrap" href="#simulation-stage">Store Showcase</a>
        <a className="font-semibold text-sm text-[#4E391A] hover:text-brand-amber transition-colors whitespace-nowrap hidden 2xl:inline" href="#template-studio">Platform Features</a>
        <a className="font-semibold text-sm text-[#4E391A] hover:text-brand-amber transition-colors whitespace-nowrap" href="#dns-guide">Custom Domains</a>
        <a className="font-semibold text-sm text-green-700 hover:text-green-800 transition-colors flex items-center gap-1.5 whitespace-nowrap bg-green-50/80 px-2.5 py-1 rounded-full border border-green-200" href={WHATSAPP_URL} target="_blank" rel="noreferrer">
          <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
          <span>WhatsApp Help</span>
        </a>
      </nav>
      <div className="flex items-center gap-2 sm:gap-3">
        <button type="button" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen} aria-label="Toggle navigation menu" className="xl:hidden w-10 h-10 rounded-full bg-white/90 border border-brand-gold/30 text-brand-brown flex items-center justify-center cursor-pointer">
          <Mat className="text-[22px]">{menuOpen ? 'close' : 'menu'}</Mat>
        </button>
        <button onClick={onSignIn} className="px-3.5 sm:px-4 py-2.5 rounded-full bg-white/90 hover:bg-amber-50 border border-brand-gold/30 text-xs sm:text-sm font-bold text-brand-brown transition-colors flex items-center gap-1.5 whitespace-nowrap shadow-sm cursor-pointer">
          <Mat className="text-[17px] text-brand-amber">lock</Mat><span>Sign In</span>
        </button>
        <button onClick={onStart} className="lp-gold-btn text-white text-xs sm:text-sm font-bold px-4 sm:px-5 py-2.5 rounded-full flex items-center gap-2 whitespace-nowrap shadow-md cursor-pointer">
          <span>Start Store Today</span>
          <Mat className="text-[17px]">arrow_forward</Mat>
        </button>
        <a className="hidden sm:flex items-center justify-center w-9 h-9 rounded-full bg-brand-cream border border-brand-gold/30 text-brand-brown hover:bg-brand-gold/20 transition-colors" href="tel:9940415353" title="Call Us Directly">
          <Mat className="text-[18px]">call</Mat>
        </a>
      </div>
    </div>
    {menuOpen && (
      <nav className="xl:hidden max-w-7xl mx-auto mt-2 lp-glass-card rounded-2xl p-3 flex flex-col gap-1" aria-label="Mobile navigation">
        {NAV_LINKS.map(([href, label]) => (
          <a key={href} href={href} onClick={() => setMenuOpen(false)} className="px-3 py-2.5 rounded-xl font-semibold text-sm text-[#4E391A] hover:bg-amber-50">{label}</a>
        ))}
        <a href={WHATSAPP_URL} target="_blank" rel="noreferrer" onClick={() => setMenuOpen(false)} className="px-3 py-2.5 rounded-xl font-semibold text-sm text-green-700 bg-green-50 border border-green-200 flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-green-500" /> WhatsApp Help</a>
      </nav>
    )}
  </header>
  );
};

// ---- Simulator state bar (top of hero) -------------------------------------
const SimulatorStateBar = ({ simState, setSimState }) => (
  <div className="max-w-7xl mx-auto px-4 sm:px-8 pt-4 pb-1">
    <div className="lp-glass-card rounded-2xl p-2.5 sm:px-5 sm:py-2 flex flex-wrap items-center justify-between gap-3 border border-brand-gold/30 shadow-md">
      <div className="flex items-center gap-2">
        <span className="flex h-2.5 w-2.5 relative">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-brand-gold" />
        </span>
        <span className="text-[11px] font-extrabold uppercase tracking-wider text-brand-brown">Simulator State:</span>
        <span className={`text-xs font-black px-2 py-0.5 rounded-full border ${SIM_STATES[simState].ring}`}>{SIM_STATES[simState].pill}</span>
      </div>
      <div className="flex items-center gap-1.5 flex-wrap">
        {SIM_STATE_KEYS.map((k) => (
          <button
            key={k}
            onClick={() => setSimState(k)}
            className={`px-3 py-1 rounded-full text-xs transition-all cursor-pointer ${simState === k
              ? 'px-3.5 font-extrabold bg-gradient-to-r from-[#D88914] to-[#B87309] text-white shadow-sm flex items-center gap-1.5 ring-2 ring-brand-gold/40'
              : 'font-semibold text-[#685233] hover:text-[#1F1608] hover:bg-amber-50'}`}
          >
            {simState === k && k === 'validating' && <span className="w-2 h-2 rounded-full bg-emerald-300 animate-pulse" />}
            {SIM_STATES[k].label}
          </button>
        ))}
      </div>
    </div>
  </div>
);

// ---- Domain provisioning status panel --------------------------------------
const StepCard = ({ tone, step, title, children, right }) => {
  const tones = {
    done: 'bg-emerald-50/90 border border-emerald-300',
    active: 'bg-amber-50/90 border-2 border-brand-gold shadow-md relative overflow-hidden',
    idle: 'bg-white/90 border border-slate-200',
    error: 'bg-rose-50/90 border border-rose-300'
  };
  const labelTone = { done: 'text-emerald-900', active: 'text-amber-900', idle: 'text-slate-500', error: 'text-rose-900' }[tone];
  return (
    <div className={`p-3.5 rounded-2xl shadow-xs space-y-1.5 ${tones[tone]}`}>
      <div className="flex items-center justify-between">
        <span className={`text-[11px] font-extrabold uppercase tracking-wider ${labelTone}`}>{step}</span>
        {right}
      </div>
      {title}
      {children}
    </div>
  );
};

const ProvisioningPanel = ({ simState, handle, domain }) => {
  const full = domain || `${handle}.gojulex.shop`;
  const live = simState === 'success';
  const taken = simState === 'error';
  const headerIcon = live ? 'verified' : taken ? 'error' : 'published_with_changes';
  const headerStatus = live ? 'State: Live' : taken ? 'State: Handle Taken' : 'State: Validating & Connecting';
  const check = <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[12px] font-black">✓</span>;
  return (
    <div className="relative z-40 mb-6 lp-glass-card rounded-3xl p-5 sm:p-7 border-2 border-brand-gold shadow-2xl bg-white/95">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-amber-200/70">
        <div className="flex items-start sm:items-center gap-3.5">
          <div className={`w-11 h-11 rounded-2xl text-white flex items-center justify-center shadow-md shrink-0 ${taken ? 'bg-gradient-to-br from-rose-500 to-rose-700' : 'bg-gradient-to-br from-[#D88914] to-[#B87309]'}`}>
            <Mat className={`text-[24px] ${live || taken ? '' : 'animate-spin'}`}>{headerIcon}</Mat>
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-black uppercase tracking-wider text-brand-amber bg-amber-100/80 px-2 py-0.5 rounded-full border border-amber-300/80">{headerStatus}</span>
              <span className="text-xs font-bold text-slate-500">Sample preview — not a real store</span>
            </div>
            <h3 className="text-lg sm:text-2xl font-black text-slate-900 mt-0.5 flex items-center gap-2 flex-wrap">
              <span>{live ? 'Storefront Live:' : 'Configuring Storefront:'}</span>
              <span className="font-mono text-brand-brown underline decoration-brand-gold break-all">{full}</span>
            </h3>
          </div>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-800 text-xs font-extrabold border border-emerald-300">
            <Mat className="text-[16px] text-emerald-600">verified</Mat> {live ? 'Cloudflare Edge Route Active' : 'Checking Cloudflare Edge Route'}
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 text-amber-900 text-xs font-extrabold border border-amber-200">
            <Mat className="text-[16px] text-brand-gold">payments</Mat> Direct Merchant Payouts
          </span>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5 pt-5">
        {taken ? (
          <StepCard tone="error" step="Step 1: Reservation" right={<span className="w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center text-[12px] font-black">!</span>} title={<div className="text-sm font-extrabold text-slate-900">Handle Already Taken</div>}>
            <p className="text-[11px] text-rose-800 font-medium leading-relaxed">&quot;{handle}&quot; belongs to another merchant. Try a different brand handle.</p>
          </StepCard>
        ) : (
          <StepCard tone="done" step="Step 1: Reservation" right={check} title={<div className="text-sm font-extrabold text-slate-900">Handle Reserved</div>}>
            <p className="text-[11px] text-emerald-800 font-medium leading-relaxed">&quot;{handle}&quot; handle locked with 0% platform transaction fee lock.</p>
          </StepCard>
        )}
        {live ? (
          <StepCard tone="done" step="Step 2: Edge DNS Propagation" right={check} title={<div className="text-sm font-extrabold text-slate-900">Propagated (100%)</div>}>
            <p className="text-[11px] text-emerald-800 font-medium leading-relaxed">Records synced across the edge network.</p>
          </StepCard>
        ) : taken ? (
          <StepCard tone="idle" step="Step 2: Edge DNS Propagation" right={<span className="w-2 h-2 rounded-full bg-slate-300" />} title={<div className="text-sm font-extrabold text-slate-700">Waiting for Handle</div>}>
            <p className="text-[11px] text-slate-500 font-medium leading-relaxed">DNS propagation starts once a free handle is reserved.</p>
          </StepCard>
        ) : (
          <StepCard tone="active" step="Step 2: Edge DNS Propagation" right={<Mat className="text-[18px] text-brand-gold animate-spin">progress_activity</Mat>}
            title={<div className="text-sm font-extrabold text-slate-900 flex items-center justify-between"><span>Propagating (92%)</span><span className="text-xs font-bold text-brand-amber font-mono">sample</span></div>}>
            <div className="w-full bg-amber-200/80 rounded-full h-1.5 overflow-hidden"><div className="bg-brand-gold h-1.5 rounded-full animate-pulse" style={{ width: '92%' }} /></div>
            <p className="text-[11px] text-amber-900 font-medium leading-relaxed">Records sync across the edge network after you add them.</p>
          </StepCard>
        )}
        {live ? (
          <StepCard tone="done" step="Step 3: SSL Certificate" right={check} title={<div className="text-sm font-extrabold text-slate-900">Wildcard SSL Issued</div>}>
            <p className="text-[11px] text-emerald-800 font-medium leading-relaxed">Let&apos;s Encrypt 256-bit TLS handshake bound and auto-renewing.</p>
          </StepCard>
        ) : (
          <StepCard tone="idle" step="Step 3: SSL Certificate" right={<span className="w-2 h-2 rounded-full bg-amber-400" />} title={<div className="text-sm font-extrabold text-slate-700">Wildcard SSL Queued</div>}>
            <p className="text-[11px] text-slate-500 font-medium leading-relaxed">Let&apos;s Encrypt 256-bit TLS handshake will auto-bind once DNS is confirmed.</p>
          </StepCard>
        )}
        {live ? (
          <StepCard tone="done" step="Step 4: WhatsApp Engine" right={check} title={<div className="text-sm font-extrabold text-slate-900">Cart Engine Online</div>}>
            <p className="text-[11px] text-emerald-800 font-medium leading-relaxed">1-tap WhatsApp checkout and direct merchant settlement are active.</p>
          </StepCard>
        ) : (
          <StepCard tone="idle" step="Step 4: WhatsApp Engine" right={<span className="w-2 h-2 rounded-full bg-slate-300" />} title={<div className="text-sm font-extrabold text-slate-700">Cart Engine Initializing</div>}>
            <p className="text-[11px] text-slate-500 font-medium leading-relaxed">Setting up 1-tap WhatsApp checkout and direct merchant settlement.</p>
          </StepCard>
        )}
      </div>
    </div>
  );
};

// ---- Storefront renderings inside the device frames ------------------------
const BADGE_STYLES = [
  'top-2 left-2 bg-emerald-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full',
  'top-2 right-2 bg-[#D88914] text-white text-[10px] font-black px-2 py-0.5 rounded-full',
  'bottom-2 left-2 bg-slate-900 text-white text-[10px] font-bold px-2 py-0.5 rounded-md'
];

const DesktopStore = ({ store }) => (
  <>
    <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-md px-6 py-3.5 border-b border-slate-200 flex items-center justify-between">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#D88914] to-[#8C5202] flex items-center justify-center text-white font-black text-sm shadow-sm">{store.logoText}</div>
        <div>
          <div className="font-extrabold text-sm sm:text-base text-slate-900 leading-tight tracking-tight">{store.title}</div>
          <div className="text-[10px] font-bold text-[#8C5202] uppercase tracking-wider">{store.tagline}</div>
        </div>
      </div>
      <div className="hidden md:flex items-center gap-6 text-xs font-bold text-slate-700">
        <span className="text-brand-amber font-extrabold">Featured</span>
        <span className="hover:text-brand-amber transition-colors cursor-pointer">Collections</span>
        <span className="hover:text-brand-amber transition-colors cursor-pointer">Origin Story</span>
        <span className="flex items-center gap-1 text-emerald-700"><span className="w-2 h-2 rounded-full bg-emerald-500" /> WhatsApp VIP</span>
      </div>
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1.5 bg-slate-100 px-3 py-1.5 rounded-full text-xs font-bold text-slate-800 border border-slate-200">
          <Mat className="text-[16px] text-brand-amber">shopping_bag</Mat>
          <span>{store.bagCount}</span>
          <span className="text-slate-300">|</span>
          <span className="text-emerald-700 font-extrabold">{store.bagTotal}</span>
        </div>
        <button className="lp-gold-btn text-white text-xs font-extrabold px-3.5 py-1.5 rounded-full shadow-sm flex items-center gap-1 cursor-pointer">
          <span>Checkout</span><Mat className="text-[14px]">arrow_forward</Mat>
        </button>
      </div>
    </div>

    <div className="relative p-6 sm:p-8 bg-gradient-to-r from-[#FFFBF2] via-[#FFF5E0] to-[#FEEDCE] border-b border-amber-100 overflow-hidden">
      <div className="relative z-10 max-w-lg space-y-2.5">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/95 text-[#8C5202] text-[11px] font-black tracking-wider uppercase border border-amber-300/80">
          <Mat className="text-[14px] text-amber-500">star</Mat><span>{store.bannerPill}</span>
        </div>
        <h2 className="text-2xl sm:text-3xl font-black text-slate-900 leading-tight tracking-tight">{store.bannerTitle}</h2>
        <p className="text-xs sm:text-sm text-slate-700 font-medium leading-relaxed">{store.bannerDesc}</p>
        <div className="pt-2 flex flex-wrap items-center gap-3">
          <button className="bg-[#1F1608] text-white hover:bg-[#3D2C12] px-4 py-2 rounded-xl text-xs font-extrabold shadow-md transition-all flex items-center gap-1.5 cursor-pointer">
            <span>{store.bannerBtn}</span><Mat className="text-[15px]">arrow_forward</Mat>
          </button>
          <span className="text-xs font-bold text-emerald-800 bg-emerald-100/80 px-2.5 py-1 rounded-lg flex items-center gap-1 border border-emerald-300">
            <Mat className="text-[15px] text-emerald-600">verified</Mat> 0% Fee Payout to Merchant
          </span>
        </div>
      </div>
      <div className="absolute right-6 top-1/2 -translate-y-1/2 hidden sm:block w-44 h-44 opacity-95">
        <div className="w-full h-full rounded-2xl bg-white p-3 shadow-xl border border-amber-200/90 flex flex-col items-center justify-center text-center space-y-1">
          <span className="text-3xl">{store.bannerIcon}</span>
          <div className="font-extrabold text-xs text-slate-900 mt-1">{store.graphicTitle}</div>
          <div className="text-[10px] font-bold text-brand-amber">Grade AAA Certified</div>
          <div className="mt-2 text-[10px] font-extrabold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">In Stock • Ships in 24h</div>
        </div>
      </div>
    </div>

    <div className="p-6 bg-slate-50/60">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">Curated Bestsellers &amp; Bundles</h3>
          <p className="text-xs text-slate-600 font-medium">Headless edge store with 0.1s page response</p>
        </div>
        <div className="flex items-center gap-2 text-xs font-bold text-slate-700 bg-white px-3 py-1.5 rounded-xl border border-slate-200">
          <span>Showing: Trending</span><Mat className="text-[16px] text-brand-amber">filter_list</Mat>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {store.products.map((p, i) => (
          <div key={p.name} className="bg-white p-3.5 rounded-2xl shadow-sm hover:shadow-md transition-all border border-slate-200 hover:border-amber-300 flex flex-col justify-between group">
            <div>
              <div className="relative w-full h-40 rounded-xl overflow-hidden bg-slate-100 mb-3 flex items-center justify-center">
                <img src={p.img} alt={p.name} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                <span className={`absolute shadow-xs ${BADGE_STYLES[i % BADGE_STYLES.length]}`}>{p.badge}</span>
              </div>
              <div className="text-[11px] font-extrabold uppercase text-[#8C5202] tracking-wider">{p.cat}</div>
              <div className="text-sm font-extrabold text-slate-900 truncate mt-0.5">{p.name}</div>
              <p className="text-xs text-slate-600 mt-1 line-clamp-2">{p.desc}</p>
            </div>
            <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-slate-100">
              <div>
                <span className="text-base font-black text-slate-900">{p.price}</span>
                {p.oldPrice && <span className="text-xs text-slate-400 line-through ml-1">{p.oldPrice}</span>}
              </div>
              <button className="bg-[#D88914] hover:bg-[#B87309] text-white w-8 h-8 rounded-xl flex items-center justify-center shadow-xs transition-transform active:scale-95 cursor-pointer" title="Add to Bag">
                <Mat className="text-[17px]">add_shopping_cart</Mat>
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-5 p-4 rounded-2xl bg-gradient-to-r from-emerald-50 via-emerald-100/60 to-white border border-emerald-200 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-sm"><Mat className="text-[24px]">chat</Mat></div>
          <div>
            <div className="text-sm font-black text-slate-900">Direct WhatsApp 1-Tap Ordering Flow</div>
            <div className="text-xs text-slate-600 font-medium">Customer clicks checkout → Pre-filled WhatsApp message opens → You receive verified payment instantly.</div>
          </div>
        </div>
        <a href={WHATSAPP_URL} target="_blank" rel="noreferrer" className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold transition-colors flex items-center gap-1.5 whitespace-nowrap shadow-sm">
          <span>Test Live WhatsApp Order</span><Mat className="text-[15px]">open_in_new</Mat>
        </a>
      </div>
    </div>
  </>
);

const MobileStore = ({ store }) => (
  <div className="bg-white rounded-[38px] overflow-hidden pt-8 pb-3 relative min-h-[580px] max-h-[620px] flex flex-col justify-between shadow-inner border border-slate-200">
    <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between bg-white/95 backdrop-blur-md">
      <div className="flex items-center gap-2">
        <Mat className="text-slate-800 text-[20px]">menu</Mat>
        <div>
          <div className="font-black text-xs text-slate-900 leading-tight">{store.title}</div>
          <div className="text-[9px] font-bold text-emerald-700">● 0% Commission Active</div>
        </div>
      </div>
      <div className="flex items-center gap-2.5">
        <Mat className="text-slate-700 text-[18px]">search</Mat>
        <div className="relative">
          <Mat className="text-brand-gold text-[22px]">shopping_bag</Mat>
          <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-emerald-600 text-white text-[9px] font-black flex items-center justify-center shadow-xs">2</span>
        </div>
      </div>
    </div>
    <div className="px-3 py-3 overflow-y-auto flex-1 space-y-3 bg-[#FAFAFA]">
      <div className="bg-gradient-to-r from-amber-500 to-[#C77502] rounded-2xl p-3 text-white shadow-sm relative overflow-hidden">
        <div className="flex items-center justify-between">
          <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-white/20 uppercase tracking-wider">Mobile Web PWA</span>
          <span className="text-[9px] font-extrabold text-amber-100">Zero App Install</span>
        </div>
        <div className="text-xs font-black mt-1 leading-snug">{store.mobBanner}</div>
        <div className="text-[10px] text-amber-100 font-medium">Auto-populates delivery address &amp; items</div>
      </div>
      <div className="space-y-2.5">
        {store.products.slice(0, 2).map((p, i) => (
          <div key={p.name} className="bg-white p-2.5 rounded-2xl flex items-center gap-3 shadow-xs border border-slate-200">
            <div className="w-16 h-16 rounded-xl bg-slate-100 overflow-hidden shrink-0 border border-slate-100">
              <img src={p.img} alt={p.name} loading="lazy" className="w-full h-full object-cover" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[10px] font-extrabold uppercase text-[#8C5202]">{p.cat}</div>
              <div className="text-xs font-black text-slate-900 truncate">{p.name}</div>
              <div className="flex items-center justify-between mt-1">
                <span className="text-xs font-black text-emerald-800">{p.price}</span>
                <span className={`text-[9px] font-bold ${i === 0 ? 'text-slate-500' : 'text-brand-gold'}`}>{i === 0 ? 'In Stock' : 'Bestseller'}</span>
              </div>
            </div>
            <button className="bg-emerald-600 hover:bg-emerald-700 text-white p-2 rounded-xl shrink-0 shadow-xs cursor-pointer" title="Instant Order"><Mat className="text-[16px]">chat</Mat></button>
          </div>
        ))}
      </div>
      <div className="p-3.5 rounded-2xl bg-gradient-to-br from-emerald-50 to-white border-2 border-emerald-400/80 shadow-md space-y-2">
        <div className="flex items-center justify-between text-xs font-extrabold text-slate-900">
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /><span>Subtotal (2 Items)</span></span>
          <span className="text-emerald-700 text-sm font-black">{store.bagTotal}</span>
        </div>
        <button className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-md flex items-center justify-center gap-1.5 transition-colors cursor-pointer">
          <Mat className="text-[16px]">bolt</Mat><span>1-Tap WhatsApp Checkout</span>
        </button>
      </div>
    </div>
    <div className="border-t border-slate-200 px-6 pt-2 pb-1 flex items-center justify-between bg-white text-slate-600">
      <div className="flex flex-col items-center text-brand-amber font-bold"><Mat className="text-[18px]">home</Mat><span className="text-[9px]">Home</span></div>
      <div className="flex flex-col items-center"><Mat className="text-[18px]">grid_view</Mat><span className="text-[9px] font-semibold">Catalog</span></div>
      <div className="flex flex-col items-center"><Mat className="text-[18px]">shopping_bag</Mat><span className="text-[9px] font-semibold">Bag (2)</span></div>
      <div className="flex flex-col items-center text-emerald-700 font-extrabold"><Mat className="text-[18px]">chat</Mat><span className="text-[9px]">WhatsApp</span></div>
    </div>
    <div className="w-24 h-1 bg-slate-300 rounded-full mx-auto mt-1.5" />
  </div>
);

const THEMES = [
  {
    name: 'Sovereign Glass', active: true, store: null,
    desc: 'Filled glassmorphic cards, luminous amber accents, and editorial typography. Perfect for luxury wellness & beauty.',
    tags: ['Frosted Grids', 'WhatsApp Cart', 'Razorpay Direct'], speed: 'Speed 99/100', footer: 'Current Theme',
    thumb: 'bg-gradient-to-br from-[#FFF8EE] to-[#FAF0DC] border-brand-gold/25', dot: 'bg-brand-gold', label: 'text-brand-brown', speedTone: 'text-emerald-700'
  },
  {
    name: 'Artisan Earth', active: false, store: 'pantry',
    desc: 'Warm terracotta textures, high-density pantry cards, and subscription tags. Ideal for organic millets, teas & spices.',
    tags: ['Organic Forms', 'Subscription Flow', 'Millet Bundles'], speed: 'Speed 98/100', footer: 'Free with Plan',
    thumb: 'bg-gradient-to-br from-[#F5EBE1] to-[#EBD9C7] border-[#B36838]/20', dot: 'bg-[#B36838]', label: 'text-[#6B3714]', speedTone: 'text-emerald-700'
  },
  {
    name: 'Minimalist Luxe', active: false, store: 'couture',
    desc: 'Monochrome studio backdrop with champagne gold borders and full-bleed lookbooks. Designed for high fashion & perfumery.',
    tags: ['Editorial Scrims', 'Lookbook Flow', 'Curated Drops'], speed: 'Speed 99/100', footer: 'Free with Plan',
    thumb: 'bg-[#1C1813] border-[#4F4232]', dot: 'bg-[#FFB865]', label: 'text-[#FFB865]', speedTone: 'text-emerald-500'
  },
  {
    name: 'Quick Commerce Pro', active: false, store: 'jewels',
    desc: 'Rapid sticky drawers, lightning SKU filtering, and 1-tap checkout. Engineered for high volume sellers with fast turnovers.',
    tags: ['Instant Drawer', 'Bulk Inventory', 'Sub-100ms Search'], speed: 'Speed 100/100', footer: 'Free with Plan',
    thumb: 'bg-gradient-to-br from-[#FFF5E6] to-[#FFE0B2] border-brand-gold/30', dot: 'bg-emerald-600', label: 'text-emerald-800', speedTone: 'text-emerald-700'
  }
];

const ThemeThumb = ({ t }) => (
  <div className={`h-40 rounded-2xl p-3 flex flex-col justify-between border shadow-inner overflow-hidden ${t.thumb}`}>
    <div className="flex items-center justify-between">
      <span className={`w-3 h-3 rounded-full ${t.dot}`} />
      <span className={`text-[9px] font-bold uppercase ${t.label}`}>{t.name}</span>
    </div>
    {t.name === 'Quick Commerce Pro' ? (
      <div className="grid grid-cols-2 gap-1.5">
        <div className="h-11 rounded-lg bg-white/90 p-1 flex items-center gap-1 shadow-xs"><div className="w-5 h-5 rounded bg-brand-gold/30" /><div className="w-10 h-2 bg-slate-400 rounded" /></div>
        <div className="h-11 rounded-lg bg-white/90 p-1 flex items-center gap-1 shadow-xs"><div className="w-5 h-5 rounded bg-emerald-300" /><div className="w-10 h-2 bg-slate-400 rounded" /></div>
      </div>
    ) : t.name === 'Minimalist Luxe' ? (
      <div className="space-y-1.5">
        <div className="w-4/5 h-3 rounded bg-[#FFB865]/30" /><div className="w-1/3 h-2 rounded bg-white/20" /><div className="h-10 rounded bg-[#2B231A] shadow-xs" />
      </div>
    ) : t.name === 'Artisan Earth' ? (
      <div className="space-y-1.5">
        <div className="w-2/3 h-3 rounded bg-[#B36838]/30" /><div className="w-1/2 h-2 rounded bg-[#B36838]/20" />
        <div className="grid grid-cols-2 gap-2 pt-1"><div className="h-10 rounded bg-[#FAF2EB] shadow-xs" /><div className="h-10 rounded bg-[#FAF2EB] shadow-xs" /></div>
      </div>
    ) : (
      <div className="space-y-1.5">
        <div className="w-3/4 h-3 rounded bg-amber-400/30" /><div className="w-1/2 h-2 rounded bg-amber-300/20" />
        <div className="grid grid-cols-3 gap-1 pt-1"><div className="h-10 rounded bg-white/90 shadow-xs" /><div className="h-10 rounded bg-white/90 shadow-xs" /><div className="h-10 rounded bg-white/90 shadow-xs" /></div>
      </div>
    )}
    <div className={`text-right text-[10px] font-black ${t.speedTone}`}>{t.speed}</div>
  </div>
);

export const PlatformLandingPage = ({ initialAuth = null }) => {
  const [auth, setAuth] = useState({ open: !!initialAuth, mode: initialAuth || 'signin' });
  const openAuth = (mode = 'signin') => setAuth((a) => ({ ...a, open: true, mode }));
  const [storeKey, setStoreKey] = useState('botanicals');
  const [view, setView] = useState('dual');
  const [simState, setSimState] = useState('default');
  const [domain, setDomain] = useState('auraboutique.gojulex.shop');
  const [browserUrl, setBrowserUrl] = useState(STORES.botanicals.domain);
  const [claim, setClaim] = useState('');
  const [handleCheck, setHandleCheck] = useState({ state: 'idle', message: '' });
  const [plans, setPlans] = useState([]);
  const [playing, setPlaying] = useState(() => !(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches));
  const [fading, setFading] = useState(false);
  const store = STORES[storeKey];
  const handle = claim.trim() || 'auraboutique';

  const switchStore = (k) => {
    setStoreKey(k);
    setDomain(STORES[k].domain);
    setBrowserUrl(STORES[k].domain);
  };
  const cycle = (d) => {
    const i = STORE_KEYS.indexOf(storeKey);
    switchStore(STORE_KEYS[(i + d + STORE_KEYS.length) % STORE_KEYS.length]);
  };

  // Cinematic auto-tour: advance to the next preset store every 8s with a brief crossfade.
  const cycleRef = useRef(cycle);
  cycleRef.current = cycle;
  useEffect(() => {
    if (!playing) return undefined;
    let swapTimer;
    const id = setInterval(() => {
      setFading(true);
      swapTimer = setTimeout(() => { cycleRef.current(1); setFading(false); }, 200);
    }, TOUR_INTERVAL_MS);
    return () => { clearInterval(id); clearTimeout(swapTimer); setFading(false); };
  }, [playing]);

  // Real, debounced availability check against the backend (public endpoint)
  useEffect(() => {
    const h = claim.trim();
    if (!h) { setHandleCheck({ state: 'idle', message: '' }); return undefined; }
    setHandleCheck({ state: 'checking', message: 'Checking availability…' });
    const t = setTimeout(async () => {
      const r = await api.domains.checkHandle(h);
      if (r?.success) setHandleCheck({ state: r.available ? 'available' : 'taken', message: r.message || '' });
      else setHandleCheck({ state: 'error', message: 'Could not check availability right now.' });
    }, 400);
    return () => clearTimeout(t);
  }, [claim]);

  // Plans shown in the footer come from the database, never hard-coded
  useEffect(() => {
    let off = false;
    api.plans.list().then((r) => { if (!off && r?.success) setPlans((r.data || []).filter((p) => p.priceINR > 0)); });
    return () => { off = true; };
  }, []);

  const start = () => openAuth('signup');
  const chip = {
    default: { text: 'Handle Available ✓', cls: 'text-emerald-700 bg-emerald-50 border-emerald-200', dot: 'bg-emerald-500' },
    validating: { text: 'Handle Available ✓', cls: 'text-emerald-700 bg-emerald-50 border-emerald-200', dot: 'bg-emerald-500 animate-pulse' },
    success: { text: 'Live ✓', cls: 'text-emerald-700 bg-emerald-50 border-emerald-200', dot: 'bg-emerald-500' },
    error: { text: 'Handle Taken', cls: 'text-rose-700 bg-rose-50 border-rose-200', dot: 'bg-rose-500' }
  }[simState];
  const sslChip = {
    default: { icon: 'lock', label: 'HTTPS Secured', cls: 'text-emerald-800 bg-emerald-50 border-emerald-200', iconCls: 'text-emerald-600' },
    validating: { icon: 'sync', label: 'Validating SSL', cls: 'text-amber-900 bg-amber-100/80 border-amber-300/80', iconCls: 'text-amber-600 animate-spin' },
    success: { icon: 'lock', label: 'HTTPS Secured', cls: 'text-emerald-800 bg-emerald-50 border-emerald-200', iconCls: 'text-emerald-600' },
    error: { icon: 'error', label: 'SSL Not Issued', cls: 'text-rose-800 bg-rose-50 border-rose-200', iconCls: 'text-rose-600' }
  }[simState];
  // Real claim-bar status (backend check), independent of the demo simulator
  const claimStatus = {
    idle: { icon: 'storefront', tone: 'bg-white text-slate-900 border-amber-200', title: 'Claim your store handle', desc: 'Type a handle to see if yourhandle.gojulex.shop is free. Setup starts right after sign-up.', badge: 'Free to try', chip: null },
    checking: { icon: 'sync', spin: true, tone: 'bg-amber-50 text-amber-950 border-amber-300', title: `Checking ${handle}.gojulex.shop`, desc: 'Looking it up now…', badge: '…', chip: { text: 'Checking…', cls: 'bg-amber-100 text-amber-800 border-amber-300', dot: 'bg-amber-500 animate-pulse' } },
    available: { icon: 'check_circle', tone: 'bg-emerald-100 text-emerald-950 border-emerald-300', title: `${handle}.gojulex.shop is available`, desc: 'Create your store to reserve it.', badge: 'AVAILABLE', chip: { text: 'Available ✓', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300', dot: 'bg-emerald-500' } },
    taken: { icon: 'error', tone: 'bg-rose-50 text-rose-950 border-rose-300', title: `${handle} is not available`, desc: handleCheck.message || 'Try a variation of your brand name.', badge: 'TAKEN', chip: { text: 'Taken', cls: 'bg-rose-100 text-rose-800 border-rose-300', dot: 'bg-rose-500' } },
    error: { icon: 'cloud_off', tone: 'bg-slate-50 text-slate-900 border-slate-300', title: 'Could not check right now', desc: handleCheck.message, badge: 'OFFLINE', chip: null }
  }[handleCheck.state];
  const claimBtn = { icon: 'arrow_forward', label: 'Claim & Launch', spin: false };

  const onClaim = (e) => {
    e.preventDefault();
    if (handleCheck.state === 'taken') return;
    openAuth('signup');
  };

  const btnBase = 'lp-store-btn px-3.5 py-1.5 rounded-full text-xs font-extrabold flex items-center gap-1.5 cursor-pointer';

  return (
    <div className="lp-root bg-gradient-to-b from-[#FFF9ED] via-[#FDF3E1] to-[#FAF0DD] text-[#2C2112] font-sans antialiased selection:bg-[#F5A623]/30 min-h-screen relative overflow-x-hidden" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
      {/* glowing orbs */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <div className="absolute -top-32 -left-32 w-[650px] h-[650px] rounded-full bg-gradient-to-br from-[#FFE3A8]/60 via-[#FDD383]/40 to-transparent blur-3xl" />
        <div className="absolute top-[28%] -right-40 w-[700px] h-[700px] rounded-full bg-gradient-to-bl from-[#F6BA47]/30 via-[#FFE8B8]/40 to-transparent blur-3xl" />
        <div className="absolute top-[65%] left-[10%] w-[580px] h-[580px] rounded-full bg-gradient-to-tr from-[#FFDFA3]/40 via-[#FDF0D0]/50 to-transparent blur-3xl" />
        <div className="absolute -bottom-40 right-[15%] w-[750px] h-[750px] rounded-full bg-gradient-to-t from-[#F8C663]/30 via-[#FFF1D6]/40 to-transparent blur-3xl" />
      </div>

      <Nav onStart={start} onSignIn={() => openAuth('signin')} />
      <AuthModal open={auth.open} mode={auth.mode} initialStoreName={claim} onClose={() => setAuth((a) => ({ ...a, open: false }))} />

      <main className="relative z-10 pt-28 sm:pt-32 pb-16 flex flex-col w-full">
        <SimulatorStateBar simState={simState} setSimState={setSimState} />

        {/* HERO + SIMULATOR CONSOLE */}
        <section className="relative px-4 sm:px-8 py-6 sm:py-10 max-w-7xl mx-auto w-full">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-white/80 border border-brand-gold/30 shadow-sm backdrop-blur-md">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-ping" />
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 -ml-5" />
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-brand-brown">{simState === 'default' ? 'LIVE STOREFRONT SIMULATOR • SAMPLE STORES' : `DOMAIN SETUP DEMO • ${handle}.gojulex.shop`}</span>
              <span className="text-amber-300">|</span>
              <span className="text-xs font-bold text-brand-amber flex items-center gap-1"><Mat className={`text-[15px] ${simState === 'validating' ? 'animate-spin' : ''}`}>{simState === 'validating' ? 'sync' : 'verified'}</Mat> {simState === 'validating' ? 'Validating Edge DNS...' : '0% Commission Guaranteed'}</span>
            </div>
            <div className="hidden md:flex items-center gap-3 text-xs font-semibold text-[#4E391A] bg-white/80 px-4 py-1.5 rounded-full shadow-sm border border-amber-200/60 backdrop-blur-md">
              <span className="flex items-center gap-1.5 text-emerald-700 font-bold bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200"><Mat className="text-[16px]">verified</Mat><span>0% platform commission</span></span>
              <span className="text-amber-200">|</span>
              <span className="flex items-center gap-1 text-brand-amber"><Mat className="text-[16px]">devices</Mat> Interactive sample stores</span>
              <span className="text-amber-200">|</span>
              <span className="flex items-center gap-1 text-brand-brown font-bold"><Mat className="text-[16px] text-green-600">call</Mat> 99404 15353</span>
            </div>
          </div>

          <div className="max-w-4xl space-y-3 mb-8">
            <h1 className="text-3xl sm:text-5xl font-black text-[#1F1608] tracking-tight leading-tight" style={{ fontFamily: 'Outfit, sans-serif' }}>
              Experience Your Brand Storefront <br className="hidden sm:inline" />
              <span className="bg-gradient-to-r from-brand-amber via-brand-gold to-[#A56303] bg-clip-text text-transparent">Across Every Screen in High Definition</span>
            </h1>
            <p className="text-base sm:text-lg text-[#5C4524] max-w-3xl leading-relaxed font-medium">
              Preview how your independent boutique renders with crystal-clear contrast, WhatsApp 1-tap ordering, HTTPS-ready store links, and zero commissions. Slide across distinct live store themes below:
            </p>
          </div>

          {/* console */}
          <div className="lp-glass-card rounded-3xl p-4 sm:p-6 shadow-xl relative z-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
              <div className="lg:col-span-5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-white/95 p-2 rounded-2xl border border-brand-gold/30 shadow-inner">
                <div className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl whitespace-nowrap border ${sslChip.cls}`}>
                  <Mat className={`text-[17px] ${sslChip.iconCls}`}>{sslChip.icon}</Mat><span>{sslChip.label}</span>
                </div>
                <div className="flex-1 flex items-center gap-1 px-2">
                  <span className="text-xs font-bold text-[#8C7654]">https://</span>
                  <input
                    value={domain}
                    onChange={(e) => { setDomain(e.target.value); setBrowserUrl(e.target.value.trim() || 'yourbrand.in'); }}
                    className="w-full bg-transparent text-sm sm:text-base font-extrabold text-[#111827] focus:outline-none placeholder-[#A68F74] py-1 border-0"
                    placeholder="yourstore.com" type="text" id="domain-input" aria-label="Store domain"
                  />
                </div>
                <div className={`flex items-center gap-1 px-2 text-xs font-bold py-1 rounded-lg border whitespace-nowrap ${chip.cls}`}>
                  <span className={`w-2 h-2 rounded-full ${chip.dot}`} /><span>{chip.text}</span>
                </div>
              </div>
              <div className="lg:col-span-7 flex flex-wrap items-center justify-between sm:justify-end gap-2">
                <div className="items-center gap-1.5 text-xs font-bold uppercase text-[#735A36] tracking-wider mr-1 hidden sm:flex">
                  <Mat className="text-[18px] text-brand-gold">store</Mat><span>Select Preset Store:</span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {STORE_KEYS.map((k) => (
                    <button key={k} onClick={() => switchStore(k)} className={`${btnBase} ${storeKey === k ? 'lp-store-btn-active' : 'bg-white hover:bg-amber-50 text-[#3B2912] border border-amber-200/80 shadow-xs !font-bold'}`}>
                      <span>{STORES[k].icon}</span> {k === 'botanicals' ? 'Botanicals & Elixirs' : k === 'jewels' ? 'Fine Jewelry' : k === 'pantry' ? 'Vedic Pantry' : 'Haute Couture'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="mt-4 pt-4 border-t border-brand-gold/15 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="inline-flex items-center gap-2 bg-[#FFF6E3] px-3 py-1 rounded-xl border border-brand-gold/30">
                  <button onClick={() => cycle(-1)} aria-label="Previous Storefront" className="w-6 h-6 rounded-lg bg-white text-brand-brown hover:bg-brand-gold hover:text-white transition-colors flex items-center justify-center shadow-xs cursor-pointer"><Mat className="text-[15px]">arrow_back</Mat></button>
                  <div className="text-xs font-extrabold text-[#1F1608] flex items-center gap-1.5">
                    <span className="text-brand-amber font-bold">Simulating:</span>
                    <span className="text-emerald-900 font-extrabold underline decoration-brand-gold">{store.label}</span>
                  </div>
                  <button onClick={() => cycle(1)} aria-label="Next Storefront" className="w-6 h-6 rounded-lg bg-white text-brand-brown hover:bg-brand-gold hover:text-white transition-colors flex items-center justify-center shadow-xs cursor-pointer"><Mat className="text-[15px]">arrow_forward</Mat></button>
                </div>
                <div className="hidden md:flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100/80 border border-amber-300/80 text-amber-900 text-[10px] font-extrabold tracking-wide uppercase shadow-xs">
                    <span className={`w-2 h-2 rounded-full bg-amber-500 ${playing ? 'animate-ping' : ''}`} />
                    <span>Cinematic Tour • {playing ? 'Auto-playing (8s)' : 'Paused'}</span>
                  </span>
                  <button onClick={() => setPlaying((p) => !p)} className="px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-[10px] font-bold text-brand-brown hover:bg-brand-gold hover:text-white transition-colors flex items-center gap-1 shadow-xs cursor-pointer">
                    <Mat className="text-[13px]">{playing ? 'pause' : 'play_arrow'}</Mat><span>{playing ? 'Pause' : 'Play'}</span>
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold text-[#735A36] uppercase tracking-wider hidden sm:inline">Viewport:</span>
                <div className="inline-flex p-1 bg-white/90 rounded-xl border border-amber-200/70 shadow-xs">
                  {[['dual', 'view_quilt', 'Dual Screen'], ['desktop', 'laptop_mac', 'Desktop iMac'], ['mobile', 'phone_iphone', 'iPhone 16 Pro']].map(([m, icon, label]) => (
                    <button key={m} onClick={() => setView(m)} className={`px-3 py-1 rounded-lg text-xs transition-all flex items-center gap-1.5 cursor-pointer ${view === m ? 'font-bold bg-[#FAF0DD] text-[#2C2112] shadow-xs' : 'font-semibold text-[#685233] hover:text-[#1F1608]'}`}>
                      <Mat className={`text-[16px] ${view === m ? 'text-brand-amber' : ''}`}>{icon}</Mat> {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* DEVICE STAGE */}
        <section className="relative px-4 sm:px-8 py-4 max-w-7xl mx-auto w-full">
          <div className="relative">
            {simState !== 'default' && <ProvisioningPanel simState={simState} handle={handle} domain={domain.includes('.') ? domain : ''} />}

            <div className="lp-float-chip absolute -top-5 right-6 sm:right-12 z-50 hidden md:flex items-center gap-3 px-4 py-2.5 rounded-2xl">
              <div className="w-8 h-8 rounded-full bg-emerald-500 text-white flex items-center justify-center font-bold shadow-sm"><Mat className="text-[18px]">payments</Mat></div>
              <div>
                <div className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider">Example • Direct Merchant Settlement</div>
                <div className="text-xs font-black text-slate-900 flex items-center gap-1.5"><span>₹1,50,000 Sales = ₹0 Gojulex Fee</span><span className="bg-emerald-100 text-emerald-800 text-[10px] px-1.5 py-0.5 rounded-full font-bold">100% Retained</span></div>
              </div>
            </div>
            <div className="lp-float-chip lp-float-chip-rev absolute -bottom-5 left-4 sm:left-12 z-50 hidden md:flex items-center gap-3 px-4 py-2.5 rounded-2xl">
              <div className="w-8 h-8 rounded-full bg-[#25D366] text-white flex items-center justify-center font-bold shadow-sm"><Mat className="text-[18px]">chat</Mat></div>
              <div>
                <div className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider">Fast 1-Tap Checkout</div>
                <div className="text-xs font-black text-slate-900">Pre-filled WhatsApp Cart • Zero Cart Drops</div>
              </div>
            </div>

            <div id="simulation-stage" className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start transition-all duration-300 scroll-mt-28">
              {(view === 'dual' || view === 'desktop') && (
                <div className={`w-full transition-all duration-300 ${view === 'dual' ? 'lg:col-span-8' : 'lg:col-span-12 max-w-5xl mx-auto'}`}>
                  <div className="bg-gradient-to-b from-[#1F1912] to-[#120E0A] p-3 sm:p-4 rounded-[28px] shadow-floating-device border-4 border-[#3D3222] relative overflow-hidden">
                    <div className="flex items-center justify-between px-3 py-2 bg-[#2D2318] rounded-2xl mb-3 text-xs text-[#E5D2BA] border border-white/5">
                      <div className="flex items-center gap-2">
                        <span className="w-3 h-3 rounded-full bg-[#FF5F56]" /><span className="w-3 h-3 rounded-full bg-[#FFBD2E]" /><span className="w-3 h-3 rounded-full bg-[#27C93F]" />
                        <div className="hidden sm:flex items-center gap-1.5 text-[#A68F74] ml-2">
                          <Mat className="text-[14px]">arrow_back</Mat><Mat className="text-[14px]">arrow_forward</Mat><Mat className="text-[14px]">replay</Mat>
                        </div>
                      </div>
                      <div className="flex items-center justify-center gap-2 bg-[#140F0A] px-2 sm:px-4 py-1.5 rounded-xl text-center flex-1 min-w-0 max-w-md mx-2 sm:mx-3 border border-amber-900/40">
                        <Mat className="text-[14px] text-emerald-400 shrink-0">lock</Mat>
                        <span className="font-mono text-xs font-bold text-white tracking-wide truncate">https://{browserUrl}</span>
                        <span className="hidden sm:inline-block bg-[#D88914] text-white text-[9px] font-black px-1.5 py-0.5 rounded">0% COMM</span>
                      </div>
                      <div className="hidden sm:flex items-center gap-2 text-[#CBB499]">
                        <Mat className="text-[16px]">share</Mat><Mat className="text-[16px]">bookmark</Mat><Mat className="text-[16px] text-emerald-400">verified</Mat>
                      </div>
                    </div>
                    <div
                      className="bg-white rounded-2xl overflow-hidden shadow-2xl max-h-[620px] overflow-y-auto border border-slate-200"
                      style={{ opacity: fading ? 0.65 : 1, transform: fading ? 'scale(0.995)' : 'scale(1)', transition: 'opacity 0.2s ease, transform 0.2s ease' }}
                    >
                      <DesktopStore store={store} />
                    </div>
                  </div>
                </div>
              )}
              {(view === 'dual' || view === 'mobile') && (
                <div className={`w-full flex justify-center ${view === 'dual' ? 'lg:col-span-4' : 'lg:col-span-12'}`}>
                  <div className="w-full max-w-[340px] sm:max-w-[370px] bg-gradient-to-b from-[#221B13] to-[#120E0A] p-3.5 rounded-[50px] shadow-floating-device border-4 border-[#453724] relative">
                    <div className="absolute top-5 left-1/2 -translate-x-1/2 w-28 h-5 bg-black rounded-full z-40 flex items-center justify-end px-3">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    </div>
                    <MobileStore store={store} />
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* TEMPLATE STUDIO */}
        <section id="template-studio" className="relative px-4 sm:px-8 py-12 max-w-7xl mx-auto w-full scroll-mt-24">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-gold/15 text-brand-brown text-xs font-extrabold uppercase tracking-wider mb-2">
                <Mat className="text-[16px] text-brand-amber">palette</Mat> Designer Template Studio
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-[#1F1608] tracking-tight" style={{ fontFamily: 'Outfit, sans-serif' }}>Architectural Storefront Themes</h2>
              <p className="text-sm text-[#5C4524] font-medium mt-1">Engineered for high conversion, tactile aesthetics, and frictionless mobile checkouts. Switch anytime with zero lock-in.</p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-[#8C7654]">All themes include:</span>
              <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-extrabold">0% Comm.</span>
              <span className="px-2.5 py-1 rounded-full bg-white text-[#3B2912] border border-amber-200 text-xs font-bold">Custom Domain on paid plans</span>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {THEMES.map((t) => (
              <div key={t.name} className={`${t.active ? 'lp-glass-card-popular border-2 border-brand-gold shadow-xl' : 'lp-glass-card shadow-lg'} rounded-3xl p-5 flex flex-col justify-between relative group hover:-translate-y-1 transition-transform`}>
                {t.active && (
                  <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-brand-gold text-white text-[10px] font-black uppercase tracking-wider px-3.5 py-1 rounded-full shadow-md flex items-center gap-1 whitespace-nowrap">
                    <Mat className="text-[13px]">check_circle</Mat> Active Preview
                  </div>
                )}
                <div className={`space-y-4 ${t.active ? 'pt-2' : ''}`}>
                  <ThemeThumb t={t} />
                  <div>
                    <div className="text-base font-black text-slate-900">{t.name}</div>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">{t.desc}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {t.tags.map((tag) => <span key={tag} className="text-[10px] font-bold bg-white px-2 py-0.5 rounded-md text-slate-700 border border-slate-200">{tag}</span>)}
                  </div>
                </div>
                <div className={`pt-5 mt-4 border-t flex items-center justify-between ${t.active ? 'border-brand-gold/20' : 'border-slate-200'}`}>
                  <span className={`text-xs ${t.active ? 'font-black text-brand-brown' : 'font-bold text-slate-600'}`}>{t.footer}</span>
                  {t.active ? (
                    <button disabled className="lp-gold-btn text-white text-xs font-bold px-3 py-1.5 rounded-full shadow-sm cursor-default">Active Now</button>
                  ) : (
                    <button
                      onClick={() => { switchStore(t.store); document.getElementById('simulation-stage')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}
                      className="bg-white hover:bg-brand-gold hover:text-white text-slate-800 text-xs font-bold px-3 py-1.5 rounded-full border border-slate-200 transition-colors shadow-xs cursor-pointer"
                    >
                      Apply Theme
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* DNS GUIDE */}
        <section id="dns-guide" className="relative px-4 sm:px-8 py-8 max-w-7xl mx-auto w-full scroll-mt-24">
          <div className="lp-glass-card rounded-3xl p-6 sm:p-10 shadow-xl border border-white/90">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-5 space-y-4">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-extrabold">
                  <Mat className="text-[16px]">dns</Mat> DNS Ownership Check
                </div>
                <h3 className="text-2xl sm:text-3xl font-black text-slate-900 leading-tight" style={{ fontFamily: 'Outfit, sans-serif' }}>Connect Your Custom Domain In 3 Simple Steps</h3>
                <p className="text-sm text-slate-700 leading-relaxed font-medium">Keep 100% of your sovereign brand identity. No clunky redirection. Verify ownership with one DNS record and we confirm it for you. HTTPS for your domain is set up once DNS points to us.</p>
                <div className="space-y-3 pt-2">
                  {[
                    ['Enter Your Registered Domain Name', 'Use any registrar: GoDaddy, Namecheap, Google, or Cloudflare.', 'bg-brand-gold'],
                    ['Add a CNAME / A-Record + TXT', <>Point @ or www to <code className="bg-amber-100 px-1 py-0.5 rounded text-amber-900 font-mono text-[10px] font-bold">edge.gojulex.shop</code></>, 'bg-brand-gold'],
                    ['Verify, then go live', 'Add one TXT record to prove you own the domain — we check it from your dashboard. DNS changes can take time to propagate.', 'bg-emerald-600']
                  ].map(([t, d, bg], i) => (
                    <div key={t} className="flex items-start gap-3">
                      <div className={`w-6 h-6 rounded-full ${bg} text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5`}>{i + 1}</div>
                      <div>
                        <div className="text-xs font-black text-slate-900">{t}</div>
                        <div className="text-[11px] text-slate-600">{d}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="lg:col-span-7 bg-[#1C1813] p-5 sm:p-7 rounded-2xl shadow-xl border border-[#3E3427] text-[#EDE0D0] font-mono text-xs space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-[#3E3427]">
                  <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /><span className="text-amber-300 font-bold">Sample DNS Check</span></div>
                  <span className="text-[10px] text-[#A68F74] uppercase font-bold">Example output</span>
                </div>
                <div className="space-y-2 text-[11px] leading-relaxed">
                  <div className="text-[#A68F74]">{'// Example of what the verification shows:'}</div>
                  {[
                    ['CNAME record', 'www.yourbrand.in', 'edge.gojulex.shop', 'text-emerald-400', 'ACTIVE ✓'],
                    ['TXT ownership', '_gojulex-verify.yourbrand.in', 'token match', 'text-amber-300', 'VERIFIED ✓'],
                    ['Platform Fee', 'Direct Merchant Razorpay', '0.00%', 'text-[#FFDD99] font-bold', 'GUARANTEED ✓']
                  ].map(([a, b, c, cCls, d]) => (
                    <div key={a} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-[#2B231A] p-2.5 rounded-lg border border-[#433626]">
                      <span className="text-amber-200">{a}</span>
                      <span className="text-slate-300">{b}</span>
                      <span className={cCls}>{c}</span>
                      <span className="text-emerald-400 font-bold">{d}</span>
                    </div>
                  ))}
                </div>
                <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <span className="text-[11px] text-[#A68F74] font-sans">Need personal setup help? Our technical team connects it over a 5-min call.</span>
                  <a href={WHATSAPP_URL} target="_blank" rel="noreferrer" className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-sans font-extrabold text-xs transition-colors flex items-center justify-center gap-1.5 shadow-md">
                    <Mat className="text-[16px]">support_agent</Mat><span>Free DNS Setup Support</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* PRICING / CLAIM */}
        <section id="pricing-plans" className="relative px-4 sm:px-8 py-10 max-w-7xl mx-auto w-full scroll-mt-24">
          <div className="lp-glass-card-popular rounded-3xl p-6 sm:p-12 shadow-2xl relative overflow-hidden">
            <div className="relative z-10 max-w-3xl mx-auto text-center space-y-6">
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/95 border border-brand-gold/30 shadow-sm">
                <Mat className="text-brand-gold text-[18px]">verified</Mat>
                <span className="text-xs font-black text-[#1F1608]">Instant Setup • No Coding Required • Zero Platform Fee</span>
              </div>
              <h2 className="text-3xl sm:text-4xl font-black text-slate-900 leading-tight" style={{ fontFamily: 'Outfit, sans-serif' }}>Ready to Launch Your Sovereign Storefront in Minutes?</h2>
              <p className="text-base sm:text-lg text-slate-700 max-w-2xl mx-auto font-medium">Claim your brand store handle today. Start selling with WhatsApp 1-tap ordering and keep 100% of every rupee you earn.</p>
              <form onSubmit={onClaim} className="max-w-xl mx-auto bg-white p-2 rounded-2xl shadow-lg border border-brand-gold/30 flex flex-col sm:flex-row gap-2">
                <div className="flex-1 flex items-center gap-2 px-3">
                  <span className="font-mono text-xs font-black text-brand-brown">gojulex.shop/</span>
                  <input value={claim} onChange={(e) => setClaim(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} className="w-full text-xs sm:text-sm font-black text-slate-900 focus:outline-none placeholder-slate-400 py-2 border-0 bg-transparent min-w-0" placeholder="mybrandname" required type="text" aria-label="Store handle" />
                  {claimStatus.chip && (
                    <span className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase whitespace-nowrap border ${claimStatus.chip.cls}`}>
                      <span className={`w-2 h-2 rounded-full ${claimStatus.chip.dot}`} /> {claimStatus.chip.text}
                    </span>
                  )}
                </div>
                <button type="submit" disabled={handleCheck.state === 'taken' || handleCheck.state === 'checking'} className="lp-gold-btn text-white text-xs sm:text-sm font-black px-6 py-3 rounded-xl shadow-md whitespace-nowrap flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed">
                  <Mat className={`text-[18px] ${claimBtn.spin ? 'animate-spin' : ''}`}>{claimBtn.icon}</Mat><span>{claimBtn.label}</span>
                </button>
              </form>
              <div className="pt-4 flex flex-wrap items-center justify-center gap-4 text-xs font-bold text-slate-700">
                <a href={WHATSAPP_URL} target="_blank" rel="noreferrer" className="flex items-center gap-2 bg-white px-4 py-2 rounded-full border border-emerald-300 text-slate-900 hover:text-emerald-700 transition-colors shadow-xs">
                  <Mat className="text-emerald-600 text-[20px]">chat</Mat><span>Direct WhatsApp: <strong>99404 15353</strong></span>
                </a>
                <span className="text-amber-300">•</span>
                <span className="flex items-center gap-1.5 text-slate-800 font-semibold"><Mat className="text-brand-gold text-[18px]">support</Mat> Personal 1-on-1 Onboarding Included</span>
              </div>

              <div role="status" aria-live="polite" className={`max-w-xl mx-auto p-3.5 rounded-2xl text-xs font-extrabold shadow-lg border flex items-center justify-between gap-3 text-left ${claimStatus.tone}`}>
                <div className="flex items-center gap-2.5">
                  <Mat className={`text-[22px] text-brand-gold ${claimStatus.spin ? 'animate-spin' : ''}`}>{claimStatus.icon}</Mat>
                  <div>
                    <div className="font-black text-slate-900">{claimStatus.title}</div>
                    <div className="text-[11px] text-amber-800 font-medium">{claimStatus.desc}</div>
                  </div>
                </div>
                <span className="px-2.5 py-1 bg-white font-mono text-[10px] font-bold text-slate-800 rounded-lg border border-amber-200 shadow-xs shrink-0">{claimStatus.badge}</span>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-12">
        <div className="lp-glass-card rounded-3xl p-6 sm:p-10 border border-white/95 shadow-xl space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
            <div className="md:col-span-5 space-y-3">
              <Link to="/" className="flex items-center gap-2" aria-label="Gojulex home">
                <img src={LOGO_SRC} alt="Gojulex Logo" className="h-10 w-auto object-contain" />
              </Link>
              <p className="text-xs sm:text-sm text-[#6A522E] max-w-sm leading-relaxed font-medium">Bigger Ideas • Brighter Businesses Together. Next-generation multi-tenant eCommerce infrastructure for growing brands, luxury ateliers, and independent makers.</p>
              <div className="pt-2 flex flex-wrap gap-2 text-[11px] font-bold text-brand-amber">
                <span className="lp-glass-pill px-2.5 py-1 rounded-full border border-amber-200">0% Platform Commission</span>
                <span className="lp-glass-pill px-2.5 py-1 rounded-full border border-amber-200">Instant Setup</span>
                <span className="lp-glass-pill px-2.5 py-1 rounded-full border border-amber-200">Personal Support</span>
              </div>
            </div>
            <div className="md:col-span-3 space-y-2">
              <div className="text-xs font-black text-[#2A1D0D] uppercase tracking-wider mb-2">Transparent Plans</div>
              <ul className="text-xs space-y-1.5 font-bold text-[#66502E]">
                {plans.length > 0 ? plans.map((pl) => (
                  <li key={pl.id}><Link className="hover:text-brand-amber transition-colors" to="/plans">{pl.name} (₹{Number(pl.priceINR).toLocaleString('en-IN')}{pl.billingPeriod ? ` / ${String(pl.billingPeriod).toLowerCase()}` : ''})</Link></li>
                )) : (
                  <li><Link className="hover:text-brand-amber transition-colors" to="/plans">View plans &amp; pricing</Link></li>
                )}
                <li><a className="hover:text-brand-amber transition-colors" href="#dns-guide">Custom Domain DNS Guide</a></li>
              </ul>
            </div>
            <div className="md:col-span-4 lp-glass-pill p-4 rounded-2xl border border-amber-200/80 space-y-2.5">
              <div className="text-xs font-black text-brand-brown uppercase tracking-wider">Direct Assistance</div>
              <div className="flex items-center gap-2 text-sm font-black text-[#2A1E0D]"><Mat className="text-green-600 text-[20px]">chat</Mat><span>WhatsApp: 99404 15353</span></div>
              <div className="flex items-center gap-2 text-xs font-bold text-[#6E542D]"><Mat className="text-brand-amber text-[18px]">mail</Mat><span>support@gojulex.shop</span></div>
              <a href={WHATSAPP_URL} target="_blank" rel="noreferrer" className="block w-full py-2 px-3 text-center rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-sm transition-colors">Chat on WhatsApp Now</a>
            </div>
          </div>
          <div className="pt-6 border-t border-brand-amber/15 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#7A623B] font-semibold">
            <div className="flex items-center gap-4 flex-wrap">
              <span className="flex items-center gap-1 font-bold"><Mat className="text-[16px] text-brand-amber">lock</Mat><span>HTTPS Everywhere</span></span>
              <span className="flex items-center gap-1 font-bold"><Mat className="text-[16px] text-brand-amber">verified_user</Mat><span>Multi-Tenant Partitioned</span></span>
            </div>
            <div>© {new Date().getFullYear()} Gojulex Technologies. All Rights Reserved.</div>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default PlatformLandingPage;
