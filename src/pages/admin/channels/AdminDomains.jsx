import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Globe,
  CheckCircle2,
  ShieldCheck,
  ExternalLink,
  Copy,
  Check,
  Plus,
  Trash2,
  RefreshCw,
  AlertCircle,
  Server,
  Lock,
  Store,
  Save,
  Tag
} from 'lucide-react';
import { useMerchantAdmin } from '../../../context/MerchantAdminContext';
import { api } from '../../../services/api';

// Store name -> URL-safe slug, SAME rules as the backend
const makeSlug = (name) => String(name || '')
  .toLowerCase()
  .replace(/[\u2018\u2019']/g, '')
  .replace(/&/g, 'and')
  .replace(/[^a-z0-9]+/g, '')
  .slice(0, 40);

// ---------------------------------------------------------------------------
// Custom domain (DNS-verified). All state comes from the API; the tenant is the
// signed-in store - nothing here can address another merchant's domain.
// ---------------------------------------------------------------------------
const AUTO_CHECK_MS = 60 * 1000;          // keeps well under the server's per-store verify limit
const AUTO_CHECK_MAX = 15;                // stop auto-checking after ~15 minutes
const fmtTime = (iso) => { try { return iso ? new Date(iso).toLocaleString() : null; } catch (e) { return null; } };

const StatusPill = ({ data }) => {
  const base = 'px-2.5 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap';
  if (!data?.domain) return <span className={base + ' bg-[#FFF9ED] text-[#8C7654] border-[#F2D9A6]'}>Not connected</span>;
  if (data.verified) return <span className={base + ' bg-[#EAF5EC] text-[#2D6A4F] border-emerald-200'}>DNS verified</span>;
  if (data.status === 'FAILED') return <span className={base + ' bg-red-50 text-[#9B1C1C] border-rose-200'}>Verification failed</span>;
  return <span className={base + ' bg-[#FFF3CE] text-[#8C5202] border-[#F2D9A6]'}>Waiting for DNS</span>;
};

const CheckRow = ({ ok, label, detail }) => (
  <div className="flex items-start gap-2 text-[11px]">
    {ok ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-px" /> : <AlertCircle className="w-4 h-4 text-[#B87309] shrink-0 mt-px" />}
    <div>
      <span className="font-bold text-[#1F1608]">{label}</span>
      {detail && <span className="text-[#5C4524]"> — {detail}</span>}
    </div>
  </div>
);

const CustomDomainCard = ({ showToast, anchorRef }) => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [input, setInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState(null); // { tone: 'ok'|'warn'|'err', text }
  const [copiedKey, setCopiedKey] = useState('');
  const [autoChecks, setAutoChecks] = useState(0);
  const [retryAt, setRetryAt] = useState(0);
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    const res = await api.domains.customStatus();
    if (res?.success) { setData(res.data); setLoadError(''); }
    else setLoadError(res?.message || 'Could not load custom domain settings.');
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const copy = async (text, key) => {
    try { await navigator.clipboard.writeText(text); } catch (e) { /* clipboard may be blocked */ }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((k) => (k === key ? '' : k)), 1800);
  };

  const handleAdd = async (e) => {
    e.preventDefault();
    setFormError('');
    const value = input.trim();
    if (!value) { setFormError('Enter the domain you own, for example shop.mybrand.com.'); return; }
    setAdding(true);
    try {
      const res = await api.domains.addCustom(value);
      if (res?.success) { setData(res.data); setInput(''); setAutoChecks(0); setNotice({ tone: 'ok', text: res.message }); }
      else setFormError(res?.message || 'Could not add that domain.');
    } finally { setAdding(false); }
  };

  const runVerify = useCallback(async ({ auto = false } = {}) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setVerifying(true);
    try {
      const res = await api.domains.verifyCustom();
      if (res?.success) {
        setData(res.data);
        if (!auto || res.data?.verified) setNotice({ tone: res.data?.verified && res.data?.routingOk ? 'ok' : 'warn', text: res.message });
        if (res.data?.verified && res.data?.routingOk) setAutoChecks(AUTO_CHECK_MAX);
      } else if (res?.retryAfter) {
        setRetryAt(Date.now() + res.retryAfter * 1000);
        setNotice({ tone: 'warn', text: res.message });
      } else {
        setNotice({ tone: 'err', text: res?.message || 'Verification could not be completed.' });
        if (res?.code === 'PLAN_UPGRADE_REQUIRED') load();
      }
    } finally { busyRef.current = false; setVerifying(false); }
  }, [load]);

  // Live status: re-check DNS once a minute while the domain is unverified or not yet routed.
  const needsWatching = Boolean(data?.domain) && data?.planAllowsCustomDomain && (!data.verified || !data.routingOk);
  useEffect(() => {
    if (!needsWatching || autoChecks >= AUTO_CHECK_MAX) return undefined;
    const id = setInterval(() => {
      if (document.visibilityState !== 'visible' || Date.now() < retryAt) return;
      setAutoChecks((n) => n + 1);
      runVerify({ auto: true });
    }, AUTO_CHECK_MS);
    return () => clearInterval(id);
  }, [needsWatching, autoChecks, retryAt, runVerify]);

  const handleRemove = async () => {
    setRemoving(true);
    try {
      const res = await api.domains.removeCustom();
      if (res?.success) {
        setNotice({ tone: 'ok', text: res.message });
        setConfirmRemove(false);
        setAutoChecks(0);
        await load();
        if (showToast) showToast('Custom domain disconnected.', 'info');
      } else setNotice({ tone: 'err', text: res?.message || 'Could not remove the domain.' });
    } finally { setRemoving(false); }
  };

  const noticeStyle = {
    ok: 'bg-[#EAF5EC] text-[#2D6A4F] border-emerald-200',
    warn: 'bg-[#FFF3CE] text-[#8C5202] border-[#F2D9A6]',
    err: 'bg-red-50 text-[#9B1C1C] border-rose-200'
  };
  const check = data?.check;
  const hasDomain = Boolean(data?.domain);
  const gated = Boolean(data) && !data.planAllowsCustomDomain;

  return (
    <div ref={anchorRef} id="custom-domain" className="lp-glass-card rounded-3xl p-6 space-y-5 scroll-mt-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#FFF9ED] border border-[#F2D9A6] flex items-center justify-center text-[#B87309]">
            <Globe className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-sm text-[#1F1608] font-serif">Custom Domain</h3>
            <p className="text-xs text-[#5C4524]">Use your own domain after proving you own it with a DNS record.</p>
          </div>
        </div>
        {data && <StatusPill data={data} />}
      </div>

      {loading && <p className="text-xs text-[#8C7654]">Loading…</p>}
      {!loading && loadError && (
        <div className="p-3 rounded-xl border text-xs font-bold bg-red-50 text-[#9B1C1C] border-rose-200" role="alert">
          {loadError} <button type="button" onClick={load} className="underline ml-1 cursor-pointer">Retry</button>
        </div>
      )}

      {notice && (
        <div className={'p-3 rounded-xl border text-xs font-semibold ' + noticeStyle[notice.tone]} role="status">{notice.text}</div>
      )}

      {/* Plan gate */}
      {gated && !hasDomain && (
        <div className="p-4 rounded-2xl bg-[#FFF9ED] border border-[#F2D9A6] space-y-3">
          <div className="flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-[#B87309] shrink-0 mt-0.5" />
            <p className="text-xs text-[#5C4524]">{data.planMessage}</p>
          </div>
          <Link to="/admin/billing" className="lp-gold-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold text-white">
            View plans
          </Link>
        </div>
      )}

      {/* Add form */}
      {data && !hasDomain && !gated && (
        <form onSubmit={handleAdd} className="space-y-2.5" noValidate>
          <label htmlFor="custom-domain-input" className="text-xs font-extrabold uppercase tracking-wider text-[#735A36] block">Your domain</label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              id="custom-domain-input"
              type="text"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={input}
              onChange={(e) => { setInput(e.target.value); setFormError(''); }}
              placeholder="shop.mybrand.com"
              aria-invalid={Boolean(formError)}
              aria-describedby={formError ? 'custom-domain-error' : undefined}
              className="flex-1 px-3.5 py-2.5 bg-white border border-[#D88914]/30 rounded-xl text-[#1F1608] font-mono text-sm focus:outline-none focus:border-[#D88914] focus:ring-4 focus:ring-[#D88914]/15"
            />
            <button type="submit" disabled={adding} className="lp-gold-btn px-5 py-2.5 rounded-xl text-white font-extrabold text-xs flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer">
              {adding ? <><RefreshCw className="w-3.5 h-3.5 animate-spin" /> Adding…</> : <><Plus className="w-3.5 h-3.5" /> Add domain</>}
            </button>
          </div>
          {formError && <p id="custom-domain-error" className="text-[11px] font-bold text-[#9B1C1C]" role="alert">{formError}</p>}
          <p className="text-[11px] text-[#8C7654]">Enter just the domain (no https:// or path). You will then add the DNS records shown below at your domain registrar.</p>
        </form>
      )}

      {/* Connected domain */}
      {hasDomain && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-white/80 border border-[#F2D9A6] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono font-bold text-sm text-[#1F1608] break-all">{data.domain}</p>
              <p className="text-[11px] text-[#8C7654] mt-0.5">
                {data.verified ? `Verified ${fmtTime(data.verifiedAt) || ''}` : `Added ${fmtTime(data.addedAt) || ''}`}
                {data.lastCheckedAt ? ` · last check ${fmtTime(data.lastCheckedAt)}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {!confirmRemove ? (
                <button type="button" onClick={() => setConfirmRemove(true)} className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-50 hover:bg-rose-100 text-[#9B1C1C] border border-rose-200 text-xs font-bold cursor-pointer" aria-label={`Remove ${data.domain}`}>
                  <Trash2 className="w-3.5 h-3.5" /> Remove
                </button>
              ) : (
                <>
                  <button type="button" onClick={handleRemove} disabled={removing} className="px-3 py-2 rounded-xl bg-[#9B1C1C] hover:bg-[#7F1717] text-white text-xs font-bold disabled:opacity-60 cursor-pointer">
                    {removing ? 'Removing…' : 'Yes, disconnect'}
                  </button>
                  <button type="button" onClick={() => setConfirmRemove(false)} className="px-3 py-2 rounded-xl bg-white border border-[#F2D9A6] text-[#8C5202] text-xs font-bold cursor-pointer">Cancel</button>
                </>
              )}
            </div>
          </div>

          {gated && (
            <div className="p-3 rounded-xl border text-xs font-semibold bg-[#FFF3CE] text-[#8C5202] border-[#F2D9A6]">{data.planMessage} Your domain will not be served or re-verified until then.</div>
          )}

          {/* DNS records */}
          <div className="space-y-2">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#735A36]">DNS records to add at your registrar</h4>
            <div className="overflow-x-auto rounded-2xl border border-[#F2D9A6] bg-white/80">
              <table className="w-full text-[11px] min-w-[560px]">
                <thead>
                  <tr className="text-left text-[#8C7654] bg-[#FFF9ED]">
                    <th className="px-3 py-2 font-bold">Type</th>
                    <th className="px-3 py-2 font-bold">Name / Host</th>
                    <th className="px-3 py-2 font-bold">Value / Points to</th>
                    <th className="px-3 py-2 font-bold">Purpose</th>
                  </tr>
                </thead>
                <tbody>
                  {data.records.map((r) => (
                    <tr key={r.key} className="border-t border-[#F2D9A6]/70 align-top">
                      <td className="px-3 py-2.5 font-mono font-black text-[#B87309]">{r.type}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <code className="font-mono text-[#1F1608] break-all">{r.name}</code>
                          <button type="button" onClick={() => copy(r.name, `${r.key}-name`)} className="p-1 rounded-lg hover:bg-[#FFF3CE] text-[#8C7654] cursor-pointer shrink-0" aria-label={`Copy ${r.type} record name`}>
                            {copiedKey === `${r.key}-name` ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <code className="font-mono text-[#1F1608] break-all">{r.value}</code>
                          <button type="button" onClick={() => copy(r.value, `${r.key}-value`)} className="p-1 rounded-lg hover:bg-[#FFF3CE] text-[#8C7654] cursor-pointer shrink-0" aria-label={`Copy ${r.type} record value`}>
                            {copiedKey === `${r.key}-value` ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-[#5C4524] max-w-[220px]">
                        <span className="font-bold text-[#1F1608]">{r.purpose === 'ownership' ? 'Ownership' : 'Routing'}</span>
                        {r.alternativeTo ? ' (CNAME or A)' : ''}
                        <span className="block text-[10px] text-[#8C7654] mt-0.5">{r.help}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[10.5px] text-[#8C7654]">
              Some registrars add your domain automatically; if so, enter only the part before it (for example <code className="font-mono">_gojulex-verify</code>). DNS changes can take from a few minutes up to 48 hours.
            </p>
          </div>

          {/* Check results */}
          <div className="p-4 rounded-2xl bg-[#FFF9ED] border border-[#F2D9A6] space-y-2.5">
            <CheckRow
              ok={data.verified}
              label={data.verified ? 'Ownership verified' : 'Ownership not verified yet'}
              detail={data.verified ? 'the TXT record matched your verification token' : (data.lastError || 'add the TXT record above, then click “Verify now”')}
            />
            <CheckRow
              ok={data.routingOk}
              label={data.routingOk ? 'Routing points to Go Julex' : 'Routing not pointed at Go Julex yet'}
              detail={data.routingOk
                ? (check?.routing?.via ? `via ${check.routing.via} record` : 'CNAME / A record detected')
                : `add the CNAME to ${data.edgeHostname}${data.edgeIp ? ` (or an A record to ${data.edgeIp})` : ''}`}
            />
            {data.tls && <CheckRow ok={false} label="HTTPS" detail={data.tls.message} />}
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => runVerify()}
              disabled={verifying || gated || Date.now() < retryAt}
              className="lp-gold-btn px-5 py-2.5 rounded-xl text-white font-extrabold text-xs flex items-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {verifying
                ? <><RefreshCw className="w-3.5 h-3.5 animate-spin" /> Checking DNS…</>
                : <><ShieldCheck className="w-3.5 h-3.5" /> {data.verified ? 'Re-check DNS' : 'Verify now'}</>}
            </button>
            {needsWatching && (
              <span className="text-[11px] text-[#8C7654]" aria-live="polite">
                {autoChecks >= AUTO_CHECK_MAX
                  ? 'Auto-check paused. Click Verify now after you update DNS.'
                  : `Checking automatically every minute (${autoChecks}/${AUTO_CHECK_MAX}).`}
              </span>
            )}
            {data.verified && data.routingOk && data.tls?.autoConfigured && data.url && (
              <a href={data.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#F2D9A6] text-[#8C5202] text-xs font-bold hover:bg-[#FFF3CE]">
                <ExternalLink className="w-3.5 h-3.5" /> Open {data.domain}
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const AdminDomains = () => {
  const { currentStore, updateStoreProfile, showToast } = useMerchantAdmin();

  // Store profile fields
  // Load real store data from the database (same source as Dashboard/Settings)
  const [dbStore, setDbStore] = useState(null);
  useEffect(() => {
    api.storeStatus.get()
      .then((res) => { if (res?.success) setDbStore(res.data); })
      .catch(() => {});
  }, []);

  const [storeName, setStoreName] = useState('');
  const [categoryLabel, setCategoryLabel] = useState('');
  useEffect(() => {
    if (dbStore) {
      setStoreName(dbStore.name || 'My Store');
      setCategoryLabel(dbStore.category || 'Fine Jewelry & Luxury');
    }
  }, [dbStore]);
  // Active slug on the store (saved). Draft slug derives from the store name.
  const [activeSlug, setActiveSlug] = useState(
    (currentStore.subdomain || 'mystore').toLowerCase().replace(/\.go\.julex\.shop$/, '').replace(/\.gojulex\.com$/, '').replace(/[^a-z0-9]/g, '')
  );
  const [slugInfo, setSlugInfo] = useState(null); // { available, slug, message }
  const [slugChecking, setSlugChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const draftSlug = makeSlug(storeName);

  const [copiedSubdomain, setCopiedSubdomain] = useState(false);

  const customDomainRef = useRef(null);

  const handleCopy = (text) => {
    try { navigator.clipboard.writeText(text); } catch (e) { /* clipboard may be blocked */ }
    setCopiedSubdomain(true);
    setTimeout(() => setCopiedSubdomain(false), 2000);
    showToast('Domain URL copied to clipboard!', 'info');
  };

  // Live availability preview while the merchant types the store name
  useEffect(() => {
    if (!draftSlug) { setSlugInfo(null); return; }
    let cancelled = false;
    setSlugChecking(true);
    const t = setTimeout(() => {
      api.domains.checkSlug(draftSlug)
        .then((res) => { if (!cancelled) setSlugInfo(res); })
        .catch(() => { if (!cancelled) setSlugInfo(null); })
        .finally(() => { if (!cancelled) setSlugChecking(false); });
    }, 450);
    return () => { cancelled = true; clearTimeout(t); };
  }, [draftSlug]);

  // SAVE: store name -> backend generates unique slug -> {slug}.go.julex.shop
  const handleSaveBrandProfile = async (e) => {
    e.preventDefault();
    if (!draftSlug) { showToast('Please enter a valid store name.', 'error'); return; }
    setSaving(true);
    try {
      const res = await api.domains.setSubdomain({ name: storeName.trim() });
      if (res?.success && res.data?.slug) {
        setActiveSlug(res.data.slug);
        await updateStoreProfile({
          name: storeName.trim(),
          subdomain: res.data.subdomain,
          categoryLabel: categoryLabel.trim()
        });
        showToast(res.message || `Saved — ${res.data.subdomain}`, 'success');
      } else {
        showToast(res?.message || 'Could not save store identity.', 'error');
      }
    } catch (err) {
      showToast('Could not reach the server. Please try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const cleanSubdomainUrl = activeSlug || 'mystore';
  const liveSubdomainUrl = `https://${cleanSubdomainUrl}.go.julex.shop`;

  return (
    <div className="space-y-8 text-[#0F172A] pb-16">
      {/* 1. Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-[#E7D9B5] pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold text-[#0F172A] font-serif tracking-tight flex items-center gap-2.5">
              <Globe className="w-6 h-6 text-[#8A6200]" /> Store Identity & Domain Engine
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#FFFDF5] text-[#6B4D00] border border-[#DCC78B]">
              Subdomain active
            </span>
          </div>
          <p className="text-xs text-[#374151] mt-1">
            Customize your store brand name, personalize your Go Julex subdomain, and connect your own domain once DNS ownership is verified.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to={`/store/${cleanSubdomainUrl}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 px-4 py-2 rounded-2xl bg-[#FFFDF5] hover:bg-[#F8E8BD] text-[#6B4D00] border border-[#DCC78B] text-xs font-bold transition shadow-xs"
          >
            <ExternalLink className="w-3.5 h-3.5" /> View Live Storefront
          </Link>
          <button
            onClick={() => customDomainRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="lp-gold-btn flex items-center gap-2 px-4 py-2 rounded-2xl text-white font-bold text-xs whitespace-nowrap cursor-pointer"
          >
            <Globe className="w-4 h-4" /> Custom Domain
          </button>
        </div>
      </div>

      {/* 2. Brand Identity & Subdomain Customizer */}
      <form onSubmit={handleSaveBrandProfile} className="p-6 rounded-3xl bg-white border border-[#E7D9B5] space-y-4 shadow-xs">
        <div className="flex items-center justify-between border-b border-[#E7D9B5] pb-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#FFFDF5] border border-[#DCC78B] flex items-center justify-center text-[#8A6200]">
              <Store className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-[#0F172A] font-serif">Store Identity & Slug Settings</h3>
              <p className="text-xs text-[#374151]">Update your brand name and custom Go Julex subdomain slug</p>
            </div>
          </div>

          <button
            type="submit"
            className="flex items-center gap-1.5 px-4 py-2 rounded-2xl bg-[#8A6200] hover:bg-[#6B4D00] text-white font-bold text-xs transition shadow-xs"
          >
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="font-semibold text-[#0F172A] block mb-1.5">
              E-Commerce Store Name
            </label>
            <input
              type="text"
              required
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              placeholder="Enter your brand name"
              className="w-full px-3.5 py-2.5 bg-white border border-[#E7D9B5] rounded-2xl text-[#0F172A] font-bold focus:outline-none focus:border-[#A87A00]"
            />
          </div>

          <div>
            <label className="font-semibold text-[#0F172A] block mb-1.5">
              Go Julex Subdomain <span className="text-[#8A6200]">(auto-generated from your store name)</span>
            </label>
            <div className="flex items-center bg-white border border-[#E7D9B5] rounded-2xl overflow-hidden px-3 py-2">
              <span className="text-slate-400 font-mono text-[11px]">https://</span>
              <span className="px-1 text-[#8A6200] font-mono font-bold truncate">{draftSlug || 'yourstore'}</span>
              <span className="text-slate-400 font-mono text-[11px]">.go.julex.shop</span>
            </div>
            {slugChecking && <p className="text-[10px] text-slate-400 mt-1">Checking availability…</p>}
            {!slugChecking && slugInfo && (
              <p className={'text-[10px] mt-1 font-semibold ' + (slugInfo.available ? 'text-emerald-600' : 'text-[#8A6200]')}>
                {slugInfo.message || (slugInfo.slug ? `${slugInfo.slug}.go.julex.shop` : '')}
              </p>
            )}
          </div>

          <div>
            <label className="font-semibold text-[#0F172A] block mb-1.5">
              Store Category / Niche
            </label>
            <input
              type="text"
              value={categoryLabel}
              onChange={(e) => setCategoryLabel(e.target.value)}
              placeholder="e.g. Fine Jewelry & Luxury"
              className="w-full px-3.5 py-2.5 bg-white border border-[#E7D9B5] rounded-2xl text-[#0F172A] focus:outline-none focus:border-[#A87A00]"
            />
          </div>
        </div>
      </form>

      {/* 3. Default Go Julex Subdomain Card */}
      <div className="p-6 rounded-3xl bg-white border border-[#E7D9B5] space-y-4 shadow-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#FFFDF5] border border-[#DCC78B] flex items-center justify-center text-[#8A6200]">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-[#0F172A] font-serif">Active Store Subdomain</h3>
              <p className="text-xs text-[#374151]">Fast, high-availability hostname managed by Go Julex</p>
            </div>
          </div>

          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#EAF5EC] text-[#2D6A4F] border border-emerald-200">
            🟢 Active
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-[#E7D9B5] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs">
            <Lock className="w-4 h-4 text-emerald-600" />
            <span className="font-mono text-[#8A6200] font-bold text-sm">
              https://<span className="text-[#0F172A]">{cleanSubdomainUrl}</span><span className="text-slate-500">.go.julex.shop</span>
            </span>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              onClick={() => handleCopy(liveSubdomainUrl, 'sub')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-[#FFF3CE] border border-[#E7D9B5] text-xs font-semibold text-[#6B4D00] transition"
            >
              {copiedSubdomain ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                  <span>Copy URL</span>
                </>
              )}
            </button>

            <a
              href={liveSubdomainUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FFFDF5] hover:bg-[#F8E8BD] text-[#6B4D00] border border-[#DCC78B] text-xs font-bold transition"
            >
              <ExternalLink className="w-3.5 h-3.5" /> Visit Store
            </a>
          </div>
        </div>
      </div>

      {/* 4. Custom domain: DNS-verified */}
      <CustomDomainCard showToast={showToast} anchorRef={customDomainRef} />
    </div>
  );
};

export default AdminDomains;
