import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/services/api';
import { PlansGateModal } from '@/components/common/PlansGateModal';
import { DISPLAY_FONT, FOCUS_RING, GLASS_CARD } from '@/components/common/amberUi';

// ============================================================================
// NEW STORE ONBOARDING WIZARD — identity → subdomain → plans → dashboard.
// Everything is saved to the backend as it is entered; the store stays DRAFT
// until a plan is paid for and publishing is authorised.
// ============================================================================
const CATEGORIES = [
  'Fashion & Apparel', 'Food & Sweets', 'Jewelry & Accessories', 'Beauty & Cosmetics',
  'Home & Living', 'Electronics & Audio', 'Books & Stationery', 'Toys & Gifts',
  'Handicrafts & Artisan', 'Other'
];

const FIELD = 'w-full px-3.5 py-2.5 rounded-2xl text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D88914]';
const FIELD_STYLE = { backgroundColor: 'var(--bg-input)', border: '1px solid var(--border-input)', color: 'var(--text-primary)' };
const LABEL = 'text-xs font-bold block mb-1';
const HINT = 'text-[11px] font-normal';

export const StoreOnboardingPage = () => {
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [storeName, setStoreName] = useState('');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [whatsapp, setWhatsapp] = useState('');
  const [instagram, setInstagram] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [profileUrl, setProfileUrl] = useState('');

  const makeSlug = (name) => String(name || '').toLowerCase().replace(/[‘’']/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '').slice(0, 40);
  const [slug, setSlug] = useState('');
  const [slugInfo, setSlugInfo] = useState(null);
  const [plansOpen, setPlansOpen] = useState(false);

  useEffect(() => {
    setSlug(makeSlug(storeName));
  }, [storeName]);

  useEffect(() => {
    if (!slug || step !== 2) return;
    let cancelled = false;
    const t = setTimeout(() => {
      api.domains.checkSlug(slug)
        .then((res) => { if (!cancelled) setSlugInfo(res); })
        .catch(() => { if (!cancelled) setSlugInfo(null); });
    }, 450);
    return () => { cancelled = true; clearTimeout(t); };
  }, [slug, step]);

  const readFile = (file, cb) => {
    const rd = new FileReader();
    rd.onload = () => cb(rd.result);
    rd.readAsDataURL(file);
  };

  const saveIdentity = async () => {
    if (!storeName.trim()) { setError('Please enter your store name.'); return false; }
    setSaving(true); setError('');
    try {
      const res = await api.storeStatus.saveProfile({
        name: storeName.trim(),
        category,
        whatsappNumber: whatsapp,
        instagramHandle: instagram,
        ownerPhone,
        logoUrl,
        profileImageUrl: profileUrl
      });
      if (!res?.success) { setError(res?.message || 'Could not save.'); return false; }
      return true;
    } catch (e) {
      setError('Could not reach the server.'); return false;
    } finally { setSaving(false); }
  };

  const finish = () => navigate('/admin');

  const uploadBtn = 'px-3 py-1.5 rounded-full text-[11px] font-bold cursor-pointer lp-glass-pill focus-within:ring-2 focus-within:ring-[#D88914]';
  const removeBtn = `text-[11px] font-bold cursor-pointer rounded px-1 hover:underline ${FOCUS_RING}`;

  return (
    <div className="amber-shell relative overflow-hidden min-h-screen py-10 px-4" style={{ backgroundColor: 'var(--bg-page)', color: 'var(--text-primary)' }}>
      <div className="amber-orb -top-28 -left-28 w-[460px] h-[460px] bg-gradient-to-br from-[#FFE3A8]/60 via-[#FDD383]/40 to-transparent" aria-hidden="true" />
      <div className="amber-orb top-1/3 -right-32 w-[480px] h-[480px] bg-gradient-to-bl from-[#F6BA47]/25 via-[#FFE8B8]/40 to-transparent" aria-hidden="true" />

      <div className="relative z-10 max-w-2xl mx-auto space-y-6">
        <div className="text-center space-y-1">
          <h1 className="text-2xl sm:text-3xl font-black" style={{ ...DISPLAY_FONT, color: 'var(--text-primary)' }}>Set up your store</h1>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>Everything saves as you go. Your store stays private (DRAFT) until you choose a plan and publish.</p>
        </div>

        <ol className="flex items-center justify-center gap-2 text-[11px] font-bold flex-wrap" aria-label="Setup progress">
          {['Store Identity', 'Domain', 'Plan'].map((label, i) => {
            const active = step === i + 1;
            return (
              <li
                key={label}
                aria-current={active ? 'step' : undefined}
                className={'px-3 py-1.5 rounded-full ' + (active ? 'lp-gold-btn' : 'lp-glass-pill')}
                style={active ? undefined : { color: '#8C5202' }}
              >
                {i + 1}. {label}
              </li>
            );
          })}
        </ol>

        <div className="rounded-3xl p-6 space-y-4" style={GLASS_CARD}>
          {step === 1 && (
            <div className="space-y-4">
              <div>
                <label htmlFor="ob-store-name" className={LABEL}>Store Name *</label>
                <input id="ob-store-name" value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="e.g. Bee's Sweets & Snacks" className={FIELD + ' font-bold'} style={FIELD_STYLE} />
              </div>
              <div>
                <label htmlFor="ob-category" className={LABEL}>Category</label>
                <select id="ob-category" value={category} onChange={(e) => setCategory(e.target.value)} className={FIELD} style={FIELD_STYLE}>
                  {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ob-whatsapp" className={LABEL}>WhatsApp Number <span className={HINT} style={{ color: 'var(--text-muted)' }}>(saved, not "connected")</span></label>
                  <input id="ob-whatsapp" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="+91 98765 43210" inputMode="tel" className={FIELD} style={FIELD_STYLE} />
                </div>
                <div>
                  <label htmlFor="ob-instagram" className={LABEL}>Instagram Handle <span className={HINT} style={{ color: 'var(--text-muted)' }}>(saved, not "connected")</span></label>
                  <input id="ob-instagram" value={instagram} onChange={(e) => setInstagram(e.target.value)} placeholder="@yourstore" className={FIELD} style={FIELD_STYLE} />
                </div>
              </div>
              <div>
                <label htmlFor="ob-owner-phone" className={LABEL}>Owner Phone</label>
                <input id="ob-owner-phone" value={ownerPhone} onChange={(e) => setOwnerPhone(e.target.value)} placeholder="+91 ..." inputMode="tel" className={FIELD} style={FIELD_STYLE} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <span className="text-xs font-bold block">Store Logo</span>
                  {logoUrl ? <img src={logoUrl} alt="Store logo preview" className="h-16 w-16 rounded-2xl object-cover" style={{ border: '1px solid var(--border-card)' }} /> : null}
                  <div className="flex gap-2 items-center">
                    <label className={uploadBtn} style={{ color: '#8C5202' }}>
                      {logoUrl ? 'Replace' : 'Upload'}
                      <input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f, setLogoUrl); }} />
                    </label>
                    {logoUrl && <button type="button" onClick={() => setLogoUrl('')} className={removeBtn} style={{ color: 'var(--text-muted)' }}>Remove</button>}
                  </div>
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-bold block">Store Profile Picture</span>
                  {profileUrl ? <img src={profileUrl} alt="Store profile picture preview" className="h-16 w-16 rounded-full object-cover" style={{ border: '1px solid var(--border-card)' }} /> : null}
                  <div className="flex gap-2 items-center">
                    <label className={uploadBtn} style={{ color: '#8C5202' }}>
                      {profileUrl ? 'Replace' : 'Upload'}
                      <input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f, setProfileUrl); }} />
                    </label>
                    {profileUrl && <button type="button" onClick={() => setProfileUrl('')} className={removeBtn} style={{ color: 'var(--text-muted)' }}>Remove</button>}
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <label htmlFor="ob-slug" className={LABEL}>Your Go Julex subdomain</label>
                <div className="flex items-center rounded-2xl px-3 py-2 focus-within:ring-2 focus-within:ring-[#D88914]" style={FIELD_STYLE}>
                  <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>https://</span>
                  <input id="ob-slug" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, ''))} className="flex-1 min-w-0 bg-transparent px-1 font-mono font-bold focus:outline-none" style={{ color: 'var(--accent)', backgroundColor: 'transparent' }} />
                  <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>.go.julex.shop</span>
                </div>
                {slugInfo && (
                  <p role="status" className="text-[11px] mt-1 font-semibold" style={{ color: slugInfo.available ? '#059669' : 'var(--accent)' }}>{slugInfo.message}</p>
                )}
              </div>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Auto-generated from your store name — edit it if you like. Availability is checked live against the platform. Your domain is reserved now and goes public when your store is published.</p>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <p className="text-sm font-bold">Choose a plan for your store</p>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>You can explore and build your entire store first — payment is only needed to publish. Plans load live from Go Julex.</p>
              <button type="button" onClick={() => setPlansOpen(true)} className={`lp-gold-btn px-5 py-3 rounded-full text-white font-bold text-xs cursor-pointer ${FOCUS_RING}`}>View Go Julex Plans</button>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>The payment gateway is currently being configured — selecting a plan now records your choice and keeps your store saved as a draft.</p>
            </div>
          )}

          {error && <p role="alert" className="text-xs font-bold" style={{ color: '#B91C1C' }}>{error}</p>}

          <div className="flex justify-between pt-3" style={{ borderTop: '1px solid var(--border-card)' }}>
            <button
              type="button"
              onClick={() => (step > 1 ? setStep(step - 1) : navigate('/admin'))}
              className={`lp-glass-pill px-5 py-2 rounded-full text-xs font-bold cursor-pointer ${FOCUS_RING}`}
              style={{ color: '#8C5202' }}
            >Back</button>
            {step < 3 ? (
              <button
                type="button"
                onClick={async () => { const ok = step === 1 ? await saveIdentity() : true; if (ok) setStep(step + 1); }}
                disabled={saving}
                className={`lp-gold-btn px-6 py-2 rounded-full text-white text-xs font-bold disabled:opacity-60 cursor-pointer ${FOCUS_RING}`}
              >{saving ? 'Saving…' : 'Continue'}</button>
            ) : (
              <button type="button" onClick={finish} className={`lp-gold-btn px-6 py-2 rounded-full text-white text-xs font-bold cursor-pointer ${FOCUS_RING}`}>Go to Dashboard</button>
            )}
          </div>
        </div>
      </div>

      <PlansGateModal open={plansOpen} onClose={() => setPlansOpen(false)} />
    </div>
  );
};
