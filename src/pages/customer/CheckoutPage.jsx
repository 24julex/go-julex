import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link, useParams, Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useProducts } from '../../context/ProductContext';
import { DEMO_STORES } from '../../data/multiVerticalMockData';
import { formatCurrency, formatINR, formatDateTime } from '../../utils/formatters';
import { StorefrontModeToggle } from '../../components/customer/StorefrontModeToggle';
import { api } from '../../services/api';
import { BOTAN, BOTAN_SERIF, BOTAN_SANS } from '../../data/botanicalTheme';
import confetti from 'canvas-confetti';
import {
  ShieldCheck,
  CreditCard,
  Building,
  CheckCircle2,
  Lock,
  Truck,
  ArrowRight,
  Printer,
  ShoppingBag,
  Clock,
  Sparkles,
  Smartphone,
  User,
  Mail,
  UserPlus,
  LogIn,
  AlertCircle,
  Tag,
  X,
  Percent,
  Copy,
  Check,
  Store,
  MapPin,
  Banknote,
  QrCode,
  MessageCircle
} from 'lucide-react';
import { FOCUS_RING } from '../../components/common/amberUi';
import { AmberFocusStyles } from '../../components/common/AmberFocusStyles';
import { buildWhatsappOrderUrl, useStoreWhatsapp } from '../../components/customer/whatsappOrder';

export const CheckoutPage = () => {
  const { currentUser, isAuthenticated } = useAuth();
  const {
    cartItems: allCartItems,
    getCartTotals,
    clearCart,
    appliedPromo,
    availableCoupons,
    applyPromoCode,
    removePromoCode,
    addToCart,
    showToast
  } = useCart();
  // STRICT MULTI-TENANT CART ISOLATION: this checkout only ever sees the
  // current store's items — no other store's products, no platform content.
  // (Derived from the route so it applies before any other logic runs.)
  const routeStoreSub = (window.location.pathname.match(/\/store\/([^/]+)\/checkout/) || [])[1] || '';
  const belongsToStore = (it) => {
    const s = String(it.storeSubdomain || it.tenantId || '').toLowerCase().replace(/\.gojulex\.com$/, '').replace(/\.go\.julex\.shop$/, '').replace(/^store_/, '');
    return !routeStoreSub || s === routeStoreSub;
  };
  const cartItems = allCartItems.filter(belongsToStore);
  const { createOrder } = useProducts();
  const navigate = useNavigate();

  const [checkoutPromoInput, setCheckoutPromoInput] = useState('');
  const [checkoutPromoError, setCheckoutPromoError] = useState('');
  const [showCouponsDrawer, setShowCouponsDrawer] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponBusy, setCouponBusy] = useState(false);

  const handleApplyCoupon = async () => {
    const code = checkoutPromoInput.trim().toUpperCase();
    if (!code) { setCheckoutPromoError('Please enter a coupon code.'); return; }
    setCouponBusy(true); setCheckoutPromoError('');
    try {
      const res = await api.coupons.validate(code, cartTotals.discountedSubtotal, resolvedSubdomain || subdomain);
      if (res?.success && res.data) {
        removePromoCode();
        setAppliedCoupon({ code: res.data.code, discountINR: Math.round(res.data.calculatedDiscount || 0), description: res.data.label || res.data.description });
        setCheckoutPromoInput('');
      } else {
        setAppliedCoupon(null);
        setCheckoutPromoError(res?.message || 'Invalid coupon code.');
      }
    } catch (e) {
      setCheckoutPromoError('Could not verify the coupon. Please try again.');
    }
    setCouponBusy(false);
  };

  const cartTotals = (typeof getCartTotals === 'function' ? getCartTotals(cartItems) : {}) || {};
  const {
    originalSubtotal = 0,
    productSavings = 0,
    promoSavings = 0,
    totalSavings = 0,
    finalAmount = 0,
    itemCount = 0
  } = cartTotals;

  // Payable after coupon discount (must come after cartTotals destructure)
  const payableAmount = Math.max(0, finalAmount - (appliedCoupon?.discountINR || 0));

  // Form State — no prefilled demo values; customers enter their own details
  const [formData, setFormData] = useState({
    fullName: currentUser?.name || '',
    email: currentUser?.email || '',
    phone: '',
    street: '',
    city: '',
    state: '',
    zipCode: '',
    country: 'India',
    paymentMethod: 'cod',
    upiId: '',
    cardNumber: '',
    cardExpiry: '',
    cardCvc: ''
  });

  useEffect(() => {
    try {
      const activeCustRaw = localStorage.getItem('gojulex_store_customer_active');
      if (activeCustRaw) {
        const cust = JSON.parse(activeCustRaw);
        if (cust) {
          setFormData((prev) => ({
            ...prev,
            fullName: cust.name || prev.fullName,
            email: cust.email || prev.email,
            phone: cust.phone || prev.phone
          }));
          return;
        }
      }
    } catch {}

    if (currentUser) {
      setFormData((prev) => ({
        ...prev,
        fullName: currentUser.name || prev.fullName,
        email: currentUser.email || prev.email
      }));
    }
  }, [currentUser]);

  const [isProcessing, setIsProcessing] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState(null);
  const checkoutKey = useRef(sessionStorage.getItem('gojulex_checkout_key') || window.crypto.randomUUID());
  sessionStorage.setItem('gojulex_checkout_key', checkoutKey.current);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  // opts.viaWhatsapp: place the real COD order, then hand the customer to WhatsApp
  // with a prefilled message to the merchant (1-tap ordering).
  const handleSubmitOrder = async (e, opts = {}) => {
    if (e && e.preventDefault) e.preventDefault();
    const viaWhatsapp = Boolean(opts && opts.viaWhatsapp);
    if (!formData.fullName.trim()) {
      showToast('Please enter your full name', 'error');
      return;
    }
    if (!formData.phone.trim()) {
      showToast('Please enter your phone number', 'error');
      return;
    }
    if (!formData.email.trim() || !formData.street.trim() || !formData.city.trim() || !formData.state.trim() || !/^\d{6}$/.test(formData.zipCode.trim())) {
      showToast('Enter a valid email and complete delivery address, including a six-digit PIN code.', 'error');
      return;
    }
    if (cartItems.length === 0) {
      showToast('Your cart is empty.', 'error');
      return;
    }
    if (formData.paymentMethod !== 'cod') {
      showToast('Online payment is being configured. Choose cash on delivery.', 'error');
      return;
    }

    if (viaWhatsapp && !waNumber) {
      showToast('This store has not set up WhatsApp ordering yet.', 'error');
      return;
    }

    // Open the WhatsApp tab NOW, inside the click gesture, so the browser's popup
    // blocker lets it through; it is pointed at the wa.me link once the order exists.
    let waWindow = null;
    if (viaWhatsapp) {
      try {
        waWindow = window.open('', '_blank');
        if (waWindow) waWindow.document.write('<p style="font-family:sans-serif;padding:24px">Placing your order, opening WhatsApp next...</p>');
      } catch { waWindow = null; }
    }

    setIsProcessing(true);

    try {
      const rawShipping = {
        fullName: formData.fullName.trim(),
        street: formData.street.trim(),
        city: formData.city.trim(),
        state: formData.state.trim(),
        zipCode: formData.zipCode.trim(),
        country: 'India'
      };

      const orderItems = cartItems.map((item) => ({
            id: item.id,
            productId: item.id,
            productName: item.name,
            name: item.name,
            brand: item.brand || 'Bespoke D2C',
            image: item.image || item.imageUrl || (item.images && item.images[0]) || 'https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=300&q=80',
            quantity: item.quantity || 1,
            price: Number(item.finalPrice || item.sellingPriceINR || item.price || 0),
            finalPrice: Number(item.finalPrice || item.sellingPriceINR || item.price || 0),
            storeSubdomain: item.storeSubdomain
          }));

      const baseFinal = finalAmount > 0 ? finalAmount : orderItems.reduce((acc, it) => acc + (it.price * it.quantity), 0);
      const calculatedFinal = Math.max(0, baseFinal - (appliedCoupon?.discountINR || 0));
      const firstItem = cartItems[0] || {};
      const activeStoreSubdomain = firstItem.storeSubdomain || (subdomain ? subdomain.replace(/^store_/, '') : '');
      const activeTenantId = firstItem.tenantId || (activeStoreSubdomain ? `store_${activeStoreSubdomain}` : '');
      if (!activeTenantId) throw new Error('The store for this cart could not be identified. Please return to the storefront.');

      const orderPayload = {
        checkoutKey: checkoutKey.current,
        id: `ORD-${Date.now().toString().slice(-6)}`,
        orderNumber: `ORD-${Date.now().toString().slice(-6)}`,
        customerName: formData.fullName.trim(),
        customerEmail: formData.email.trim(),
        customerPhone: formData.phone.trim(),
        totalAmount: calculatedFinal,
        totalAmountINR: calculatedFinal,
        discountAppliedINR: appliedCoupon?.discountINR || 0,
        couponCode: appliedCoupon?.code || appliedPromo?.code || null,
        totalINR: calculatedFinal,
        storeSubdomain: activeStoreSubdomain,
        tenantId: activeTenantId,
        storeName: matchedStore.name,
        items: orderItems,
        shippingAddress: rawShipping,
        deliveryMethod: 'Complimentary Express Delivery (0% Commission)',
        paymentMethod: 'Cash on Delivery',
        status: 'Processing',
        fulfillmentStatus: 'PROCESSING',
        paymentStatus: 'PENDING',
        channel: viaWhatsapp ? 'whatsapp' : 'web',
        notes: viaWhatsapp ? 'Placed via WhatsApp 1-tap order (cash on delivery)' : '',
        date: new Date().toISOString().split('T')[0],
        createdAt: new Date().toISOString()
      };

      // 1. Sync to Global ProductContext — the backend owns the official
      // order number; adopt it so the confirmation matches the invoice email
      const backendOrder = await createOrder(orderPayload);
      orderPayload.orderNumber = backendOrder.orderNumber;
      orderPayload.id = backendOrder.orderNumber;
      orderPayload.totalAmount = backendOrder.totalAmount;
      orderPayload.totalAmountINR = backendOrder.totalAmount;
      orderPayload.paymentStatus = backendOrder.paymentStatus;
      orderPayload.trackingNumber = backendOrder.trackingNumber;

      // 2. Sync to Merchant Orders Storage for every involved store
      try {
        const rawExisting = localStorage.getItem('gojulex_merchant_orders');
        const parsed = rawExisting ? JSON.parse(rawExisting) : {};
        
        const storeSubdomains = new Set(cartItems.map(it => it.storeSubdomain || it.tenantId).filter(Boolean));
        if (storeSubdomains.size === 0) storeSubdomains.add(activeStoreSubdomain);

        storeSubdomains.forEach(sub => {
          const cleanSub = String(sub).replace(/^store_/, '');
          const key1 = `store_${cleanSub}`;
          const key2 = cleanSub;
          parsed[key1] = [orderPayload, ...(Array.isArray(parsed[key1]) ? parsed[key1] : [])];
          parsed[key2] = [orderPayload, ...(Array.isArray(parsed[key2]) ? parsed[key2] : [])];
        });

        localStorage.setItem('gojulex_merchant_orders', JSON.stringify(parsed));
      } catch (e) {}

      const formattedConfirmedOrder = { ...orderPayload };

      if (viaWhatsapp) {
        const itemsTotal = orderItems.reduce((acc, it) => acc + it.price * it.quantity, 0);
        const waUrl = buildWhatsappOrderUrl({
          number: waNumber,
          storeName: matchedStore?.name || orderPayload.storeName,
          orderNumber: orderPayload.orderNumber,
          items: orderItems,
          subtotal: itemsTotal,
          discount: Math.max(0, itemsTotal - Number(orderPayload.totalAmount || 0)),
          couponCode: orderPayload.couponCode,
          total: orderPayload.totalAmount,
          customer: { name: rawShipping.fullName, phone: orderPayload.customerPhone, street: rawShipping.street, city: rawShipping.city, state: rawShipping.state, zipCode: rawShipping.zipCode }
        });
        formattedConfirmedOrder.whatsappUrl = waUrl;
        if (waWindow && !waWindow.closed) {
          try { waWindow.location.href = waUrl; } catch { window.open(waUrl, '_blank'); }
        }
      }

      setConfirmedOrder(formattedConfirmedOrder);
      clearCart();
      sessionStorage.removeItem('gojulex_checkout_key');
      showToast('Order placed. Payment is due on delivery.', 'success');

      // Trigger Celebration Fireworks
      try {
        confetti({
          particleCount: 150,
          spread: 90,
          origin: { y: 0.6 },
          colors: ['#8A6200', '#A87A00', '#FB7185', '#D4A017', '#10B981']
        });
      } catch (err) {}
    } catch (err) {
      console.error('Order placement error:', err);
      try { if (waWindow && !waWindow.closed) waWindow.close(); } catch {}
      showToast(err.message || 'Could not place your order. Please try again.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const { subdomain } = useParams();

  // Identify Current Store Context (Strict multi-tenant store awareness across cart & confirmed order)
  const resolvedSubdomain = (
    subdomain ||
    confirmedOrder?.storeSubdomain ||
    confirmedOrder?.tenantId ||
    confirmedOrder?.items?.[0]?.storeSubdomain ||
    cartItems[0]?.storeSubdomain ||
    cartItems[0]?.tenantId ||
    ''
  ).toLowerCase().replace(/\.gojulex\.com$/, '').replace(/^store_/, '');

  const resolvedItemBrand = (
    confirmedOrder?.items?.[0]?.brand ||
    cartItems[0]?.brand ||
    ''
  ).toLowerCase();

  const matchedStore = (() => {
    // 1. Check custom saved profile for this store in localStorage
    if (resolvedSubdomain) {
      try {
        const raw = localStorage.getItem(`gojulex_store_profile_${resolvedSubdomain}`) ||
                    localStorage.getItem(`gojulex_store_profile_store_${resolvedSubdomain}`);
        if (raw) return JSON.parse(raw);
      } catch (e) {}
    }

    // 2. Check DEMO_STORES by subdomain or id
    if (resolvedSubdomain) {
      const found = DEMO_STORES.find(
        (s) =>
          s.id?.toLowerCase().replace(/^store_/, '') === resolvedSubdomain ||
          s.subdomain?.toLowerCase().replace(/\.gojulex\.com$/, '') === resolvedSubdomain ||
          s.name?.toLowerCase().replace(/[^a-z0-9]/g, '').includes(resolvedSubdomain.replace(/[^a-z0-9]/g, ''))
      );
      if (found) return found;
    }

    // 3. Check DEMO_STORES by Brand name
    if (resolvedItemBrand) {
      const foundByBrand = DEMO_STORES.find(
        (s) =>
          s.name?.toLowerCase() === resolvedItemBrand ||
          resolvedItemBrand.includes(s.name?.toLowerCase()) ||
          s.name?.toLowerCase().replace(/[^a-z0-9]/g, '').includes(resolvedItemBrand.replace(/[^a-z0-9]/g, ''))
      );
      if (foundByBrand) return foundByBrand;
    }

    // 4. Default fallback if subdomain exists
    if (resolvedSubdomain) {
      return {
        id: `store_${resolvedSubdomain}`,
        name: resolvedSubdomain.toUpperCase() + ' STORE',
        subdomain: `${resolvedSubdomain}.go.julex.shop`,
        gstin: '',
        ownerEmail: '',
        ownerPhone: '',
        address: ''
      };
    }

    // 5. If no items or store context, check active store in localStorage
    try {
      const rawActive = localStorage.getItem('gojulex_active_store_profile');
      if (rawActive) return JSON.parse(rawActive);
    } catch (e) {}

    return DEMO_STORES.find(s => s.id === 'store_ramstshirt') || DEMO_STORES[0];
  })();

  const currentSubdomain = resolvedSubdomain || matchedStore.subdomain?.replace(/\.gojulex\.com$/, '').replace(/^store_/, '') || 'ramstshirt';

  // Mark <html> as a merchant storefront while mounted: the global light/dark
  // overrides are scoped away from .jx-storefront so the published theme's
  // colors render exactly as designed (same as every other store page).
  useEffect(() => {
    if (!currentSubdomain) return undefined;
    const rootEl = document.documentElement;
    rootEl.classList.add('jx-storefront');
    return () => rootEl.classList.remove('jx-storefront');
  }, [currentSubdomain]);

  // The store's PUBLISHED template owns this page too.
  const [botanTheme, setBotanTheme] = useState(null);
  useEffect(() => {
    if (!currentSubdomain) return undefined;
    let cancelled = false;
    api.themes.getPublicConfig(currentSubdomain)
      .then((res) => { if (!cancelled && res?.success && res?.data?.styles) setBotanTheme(res.data.styles); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [currentSubdomain]);

  // WhatsApp 1-tap ordering: only offered when the merchant saved a WhatsApp number.
  // (Hook stays above every early return below.)
  const waNumber = useStoreWhatsapp(resolvedSubdomain);
  const preferWhatsapp = (() => {
    try { return new URLSearchParams(window.location.search).get('channel') === 'whatsapp'; } catch { return false; }
  })();

  // Theme tokens from the store's PUBLISHED template — the selected theme
  // drives every page's colors/typography (single source of truth).
  const themeVars = (() => {
    const s = botanTheme;
    if (!s) return {};
    const borderHex = String(s.cardBorder || '').match(/#([0-9a-f]{3,8})/i)?.[0];
    const vars = {
      '--bg-page': s.backgroundColor,
      '--bg-soft': s.surfaceColor || s.backgroundColor,
      '--accent': s.accentColor,
      '--accent-dark': s.accentColor,
      '--heading': s.headingColor,
      '--text': s.textColor
    };
    if (borderHex) vars['--border'] = borderHex;
    if (s.bodyFont) vars.fontFamily = `'${s.bodyFont}', sans-serif`;
    return vars;
  })();

  // A store visitor who lands on the PLATFORM checkout route goes to their
  // store's own themed checkout (only while a cart is pending — confirmed
  // orders render their receipt here regardless of route).
  if (!subdomain && !confirmedOrder && resolvedSubdomain && cartItems.length > 0) {
    return <Navigate to={`/store/${resolvedSubdomain}/checkout`} replace />;
  }

  // ============================================================
  // BOTANICAL ATELIER CHECKOUT — the store's chosen template
  // owns this page: glass nav, greige canvas, olive ink, pill
  // form fields and an olive place-order action.
  // ============================================================
  if (botanTheme?.layoutStyle === 'botanical_atelier' && currentSubdomain) {
    const botanInput = 'w-full rounded-2xl px-5 py-3.5 text-sm focus:outline-none focus:ring-1';
    const botanInputStyle = { backgroundColor: BOTAN.bg, border: `1px solid ${BOTAN.sand}`, color: BOTAN.olive };

    const botanGlassNav = (
      <header className="sticky top-0 z-40 border-b" style={{ backgroundColor: 'rgba(226,219,210,0.88)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)', borderColor: 'rgba(215,207,190,0.5)' }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-20 flex items-center justify-between">
          <Link to={`/store/${currentSubdomain}`} className="text-2xl font-light tracking-[0.2em]" style={{ fontFamily: BOTAN_SERIF, color: BOTAN.olive }}>
            {matchedStore?.name || cartItems[0]?.storeName || 'Atelier'}
          </Link>
          <Link to={`/store/${currentSubdomain}/cart`} className="border px-5 py-2 rounded-full text-xs uppercase tracking-widest transition-all" style={{ borderColor: BOTAN.olive, color: BOTAN.olive }} onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = BOTAN.olive; e.currentTarget.style.color = BOTAN.bg; }} onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = BOTAN.olive; }}>
            ← The Bag
          </Link>
        </div>
      </header>
    );

    if (confirmedOrder) {
      return (
        <div className="min-h-screen jx-a11y" style={{ backgroundColor: BOTAN.bg, color: BOTAN.olive, fontFamily: BOTAN_SANS }}>
          <AmberFocusStyles />
      <StorefrontModeToggle accent={BOTAN.olive} />
          {botanGlassNav}
          <div className="max-w-2xl mx-auto px-4 py-20 text-center">
            <div className="w-16 h-16 rounded-full mx-auto mb-8 flex items-center justify-center border" style={{ borderColor: BOTAN.olive }}>
              <svg className="w-7 h-7" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24"><path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </div>
            <span className="text-xs uppercase tracking-[0.3em] font-semibold block mb-3" style={{ color: 'rgba(40,70,39,0.7)' }}>Commission Received</span>
            <h1 className="text-4xl sm:text-5xl font-light mb-4" style={{ fontFamily: BOTAN_SERIF }}>Thank you — your botanical works are on their way.</h1>
            <p className="text-sm font-light mb-2" style={{ color: 'rgba(40,70,39,0.8)' }}>
              Order <strong style={{ fontFamily: 'monospace' }}>{confirmedOrder.orderNumber || confirmedOrder.id}</strong> is confirmed.
            </p>
            <p className="text-xs font-light" style={{ color: 'rgba(40,70,39,0.7)' }}>Your GST tax invoice has been emailed to you. Payment is due on delivery.</p>
            <div className="mt-10 p-6 rounded-3xl border text-left inline-block" style={{ borderColor: BOTAN.sand, backgroundColor: BOTAN.bgLight }}>
              <div className="text-sm space-y-1.5">
                {(confirmedOrder.items || []).map((it, i) => (
                  <p key={i} className="flex justify-between gap-10"><span>{it.name}{it.variant ? ` (${it.variant})` : ''} × {it.quantity}</span><span>₹{Number((it.finalPrice || it.price) * it.quantity || 0).toLocaleString('en-IN')}</span></p>
                ))}
                <p className="flex justify-between gap-10 pt-2 border-t font-semibold" style={{ borderColor: BOTAN.sand }}><span>Total (COD)</span><span>₹{Number(confirmedOrder.totalAmount || cartTotals.finalAmount || 0).toLocaleString('en-IN')}</span></p>
              </div>
            </div>
            {confirmedOrder.whatsappUrl && (
              <div className="mt-8">
                <a href={confirmedOrder.whatsappUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-6 py-3 rounded-full text-xs font-semibold uppercase tracking-[0.15em] border-2" style={{ borderColor: BOTAN.olive, color: BOTAN.olive }}>
                  <MessageCircle className="w-4 h-4" aria-hidden="true" /> Send order details on WhatsApp
                </a>
                <p className="text-[11px] mt-2 font-light" style={{ color: 'rgba(40,70,39,0.7)' }}>Your order is already placed. If WhatsApp did not open, tap above to message the store.</p>
              </div>
            )}
            <div className="mt-10">
              <Link to={`/store/${currentSubdomain}`} className="inline-block px-8 py-4 rounded-full text-xs font-semibold uppercase tracking-[0.2em] shadow-md" style={{ backgroundColor: BOTAN.olive, color: BOTAN.bg }}>
                Return to the Atelier
              </Link>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen jx-a11y" style={{ backgroundColor: BOTAN.bg, color: BOTAN.olive, fontFamily: BOTAN_SANS }}>
        <AmberFocusStyles />
      <StorefrontModeToggle accent={BOTAN.olive} />
        {botanGlassNav}
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 sm:py-16">
          <span className="text-xs uppercase tracking-[0.3em] font-semibold block mb-3" style={{ color: 'rgba(40,70,39,0.7)' }}>Final Step</span>
          <h1 className="text-4xl sm:text-5xl font-light tracking-tight mb-10" style={{ fontFamily: BOTAN_SERIF }}>Checkout</h1>

          {cartItems.length === 0 ? (
            <p className="text-sm font-light py-12" style={{ color: 'rgba(40,70,39,0.7)' }}>
              Your bag is empty. <Link to={`/store/${currentSubdomain}/catalog`} className="underline">Browse the curations</Link> to continue.
            </p>
          ) : (
            <form onSubmit={handleSubmitOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
              {/* Delivery details */}
              <div className="lg:col-span-7 space-y-5">
                <div className="p-6 sm:p-8 rounded-3xl border space-y-5" style={{ borderColor: BOTAN.sand, backgroundColor: BOTAN.bgLight }}>
                  <h2 className="text-2xl font-light" style={{ fontFamily: BOTAN_SERIF }}>Delivery Details</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <input className={botanInput} style={botanInputStyle} placeholder="Full Name" value={formData.fullName} onChange={handleInputChange} name="fullName" aria-label="Full Name" required />
                    <input className={botanInput} style={botanInputStyle} placeholder="Phone" value={formData.phone} onChange={handleInputChange} name="phone" aria-label="Phone number" required />
                  </div>
                  <input className={botanInput} style={botanInputStyle} type="email" placeholder="Email Address" value={formData.email} onChange={handleInputChange} name="email" aria-label="Email address" required />
                  <input className={botanInput} style={botanInputStyle} placeholder="Street Address" value={formData.street} onChange={handleInputChange} name="street" aria-label="Street address" required />
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <input className={botanInput} style={botanInputStyle} placeholder="City" value={formData.city} onChange={handleInputChange} name="city" aria-label="City" required />
                    <input className={botanInput} style={botanInputStyle} placeholder="State" value={formData.state} onChange={handleInputChange} name="state" aria-label="State" required />
                    <input className={botanInput} style={botanInputStyle} placeholder="PIN Code" value={formData.zipCode} onChange={handleInputChange} name="zipCode" aria-label="PIN code" required pattern="\d{6}" title="Six-digit PIN code" />
                  </div>
                  <p className="text-[11px] font-light" style={{ color: 'rgba(40,70,39,0.6)' }}>Your invoice will be emailed to this address the moment the order is placed.</p>
                </div>

                <div className="p-6 sm:p-8 rounded-3xl border space-y-3" style={{ borderColor: BOTAN.olive, backgroundColor: 'rgba(40,70,39,0.06)' }}>
                  <h2 className="text-xl font-light" style={{ fontFamily: BOTAN_SERIF }}>Payment Method</h2>
                  <p className="text-sm font-medium">Cash on Delivery</p>
                  <p className="text-xs font-light" style={{ color: 'rgba(40,70,39,0.7)' }}>Online payment is being configured — pay the courier on arrival. 0% platform fee applies.</p>
                </div>
              </div>

              {/* Summary */}
              <div className="lg:col-span-5 lg:sticky lg:top-28 p-6 sm:p-8 rounded-3xl border space-y-5" style={{ borderColor: BOTAN.sand, backgroundColor: BOTAN.bgLight }}>
                <h2 className="text-2xl font-light" style={{ fontFamily: BOTAN_SERIF }}>Your Selection</h2>
                <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
                  {cartItems.map((item) => (
                    <div key={item.cartItemId || item.id} className="flex gap-3 items-center">
                      <div className="w-14 aspect-[4/5] rounded-xl overflow-hidden shrink-0" style={{ backgroundColor: 'rgba(215,207,190,0.4)' }}>
                        <img src={(item.images && item.images[0]) || item.image || item.imageUrl} alt={item.name} className="w-full h-full object-cover" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs truncate">{item.name}{item.variant ? ` · ${item.variant}` : ''}</p>
                        <p className="text-[11px] font-light" style={{ color: 'rgba(40,70,39,0.7)' }}>Qty {item.quantity || 1}</p>
                      </div>
                      <span className="text-xs font-semibold shrink-0">₹{Number((item.finalPrice || item.price) * (item.quantity || 1) || 0).toLocaleString('en-IN')}</span>
                    </div>
                  ))}
                </div>
                <div className="space-y-2 text-sm border-t pt-3" style={{ borderColor: BOTAN.sand }}>
                  <div className="flex justify-between"><span style={{ color: 'rgba(40,70,39,0.7)' }}>Subtotal</span><span>₹{Number(cartTotals.originalSubtotal || 0).toLocaleString('en-IN')}</span></div>
                  {appliedCoupon && <div className="flex justify-between"><span style={{ color: 'rgba(40,70,39,0.7)' }}>Coupon {appliedCoupon.code || ''}</span><span>− ₹{Number(cartTotals.promoSavings || 0).toLocaleString('en-IN')}</span></div>}
                  <div className="flex justify-between"><span style={{ color: 'rgba(40,70,39,0.7)' }}>Courier</span><span>FREE</span></div>
                  <div className="flex justify-between items-baseline pt-2 border-t" style={{ borderColor: BOTAN.sand }}>
                    <span className="text-xs uppercase tracking-[0.2em] font-semibold">Total</span>
                    <span className="text-xl font-semibold" style={{ fontFamily: BOTAN_SERIF }}>₹{Number(cartTotals.finalAmount || 0).toLocaleString('en-IN')}</span>
                  </div>
                </div>
                <div className="flex gap-2">
                  <input value={checkoutPromoInput} onChange={(e) => setCheckoutPromoInput(e.target.value)} placeholder="Coupon code" className="flex-1 rounded-full px-5 py-3 text-xs focus:outline-none focus:ring-1" style={{ backgroundColor: BOTAN.bg, border: `1px solid ${BOTAN.sand}`, color: BOTAN.olive }} />
                  <button type="button" onClick={handleApplyCoupon} disabled={couponBusy} className="px-5 py-3 rounded-full text-[11px] uppercase tracking-widest font-medium cursor-pointer disabled:opacity-50" style={{ backgroundColor: BOTAN.olive, color: BOTAN.bg }}>
                    {couponBusy ? '…' : 'Apply'}
                  </button>
                </div>
                {checkoutPromoError && <p className="text-[11px]" style={{ color: '#B3261E' }}>{checkoutPromoError}</p>}
                <button type="submit" disabled={isProcessing} className="w-full px-8 py-4 rounded-full text-xs font-semibold uppercase tracking-[0.2em] shadow-md transition hover:opacity-90 cursor-pointer disabled:opacity-60" style={{ backgroundColor: BOTAN.olive, color: BOTAN.bg }}>
                  {isProcessing ? 'Placing Order…' : 'Place Order · Cash on Delivery'}
                </button>
                {waNumber && (
                  <button
                    type="button"
                    onClick={(e) => handleSubmitOrder(e, { viaWhatsapp: true })}
                    disabled={isProcessing}
                    className="w-full px-8 py-4 rounded-full text-xs font-semibold uppercase tracking-[0.2em] border-2 transition hover:opacity-90 cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
                    style={{ borderColor: BOTAN.olive, color: BOTAN.olive }}
                  >
                    <MessageCircle className="w-4 h-4" aria-hidden="true" /> Order via WhatsApp
                  </button>
                )}
                {waNumber && <p className="text-[11px] text-center font-light" style={{ color: 'rgba(40,70,39,0.7)' }}>{preferWhatsapp ? 'Fill in your details, then tap Order via WhatsApp. ' : ''}We place your cash-on-delivery order and open WhatsApp with the details ready to send.</p>}
                <p className="text-[11px] text-center font-light" style={{ color: 'rgba(40,70,39,0.6)' }}>By placing this order you agree to the atelier's terms. Invoice arrives by email instantly.</p>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  // ----------------------------------------------------
  // ORDER CONFIRMED VIEW
  // ----------------------------------------------------
  if (confirmedOrder) {
    const shipping = confirmedOrder.shippingAddress || {};
    return (
      <div className="min-h-screen jx-a11y bg-[var(--bg-page,#FFF9ED)] py-10 px-4 text-[color:var(--heading,#1F1608)] animate-fade-in" style={themeVars}>
      <AmberFocusStyles />
      <StorefrontModeToggle accent="#D4A017" />
        <div className="max-w-3xl mx-auto space-y-6">
          {/* Top Brand Header */}
          <div className="flex items-center justify-between px-2">
            <Link to={currentSubdomain ? `/store/${currentSubdomain}` : '/'} className="flex items-center gap-2 text-xs font-bold text-[color:var(--heading,#8C5202)] hover:underline">
              ← Return to {matchedStore.name}
            </Link>
            <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100 px-3 py-1 rounded-full border border-emerald-300 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> Order recorded
            </span>
          </div>

          <div className="bg-white rounded-3xl border border-[var(--border,#F0DDB0)] p-6 sm:p-10 text-center space-y-6 shadow-sm relative overflow-hidden">
            {/* Top Success Badge */}
            <div className="w-20 h-20 rounded-3xl bg-emerald-50 text-emerald-600 border border-emerald-200 mx-auto flex items-center justify-center shadow-xs">
              <CheckCircle2 className="w-10 h-10 stroke-[2.5]" />
            </div>

            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> Order confirmed · pay on delivery
              </span>
              <h1 className="font-serif text-2xl sm:text-4xl font-bold text-[color:var(--heading,#1F1608)]">
                Thank You for Your Order!
              </h1>
              <p className="text-xs sm:text-sm text-[color:var(--text,#5C4524)] max-w-md mx-auto">
                Your order has been received. Payment is due when your order arrives.
              </p>
            </div>

            {/* Quick Summary Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-2xl bg-[var(--bg-page,#FFF9ED)] border border-[var(--border,#F0DDB0)] text-left text-xs">
              <div>
                <span className="text-[11px] text-[color:var(--text,#5C4524)] font-bold block uppercase">Order ID</span>
                <span className="font-mono font-bold text-[color:var(--accent,#B87309)] mt-0.5 block">{confirmedOrder.id}</span>
              </div>
              <div>
                <span className="text-[11px] text-[color:var(--text,#5C4524)] font-bold block uppercase">Status</span>
                <span className="text-emerald-700 font-bold mt-0.5 block">Processing · payment pending</span>
              </div>
              <div>
                <span className="text-[11px] text-[color:var(--text,#5C4524)] font-bold block uppercase">Due on delivery</span>
                <span className="font-mono font-bold text-[color:var(--heading,#1F1608)] mt-0.5 block">₹{Number(confirmedOrder.totalAmount || 0).toLocaleString('en-IN')}</span>
              </div>
              <div>
                <span className="text-[11px] text-[color:var(--text,#5C4524)] font-bold block uppercase">Tracking No.</span>
                <span className="font-mono text-[color:var(--heading,#1F1608)] text-[11px] font-bold mt-0.5 block">{confirmedOrder.trackingNumber || 'Provided when shipped'}</span>
              </div>
            </div>

            {/* Items List */}
            <div className="space-y-3 text-left">
              <h4 className="text-xs font-bold text-[color:var(--heading,#1F1608)] uppercase tracking-wider flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-[color:var(--accent,#B87309)]" /> Purchased Items ({confirmedOrder.items?.length || 0})
              </h4>
              <div className="divide-y divide-[#E7D9B5] border border-[var(--border,#F0DDB0)] rounded-2xl bg-white overflow-hidden">
                {confirmedOrder.items?.map((item, idx) => (
                  <div key={item.id || idx} className="p-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <img
                        src={item.image || item.productImage || 'https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=150&q=80'}
                        alt={item.name}
                        className="w-12 h-12 rounded-xl object-cover border border-[var(--border,#F0DDB0)] bg-stone-50 shrink-0"
                      />
                      <div>
                        <p className="font-bold text-xs text-[color:var(--heading,#1F1608)] line-clamp-1">{item.name}</p>
                        <p className="text-[11px] text-[color:var(--text,#5C4524)] font-mono">Qty: {item.quantity || 1} • {item.brand || matchedStore.name}</p>
                      </div>
                    </div>
                    <span className="font-mono font-bold text-xs text-[color:var(--accent,#B87309)] shrink-0">
                      ₹{((item.finalPrice || item.price || 0) * (item.quantity || 1)).toLocaleString('en-IN')}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Shipping & Payment Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-left text-xs p-4 rounded-2xl border border-[var(--border,#F0DDB0)] bg-[var(--bg-page,#FFF9ED)]">
              <div>
                <span className="text-[11px] font-bold text-[color:var(--text,#5C4524)] uppercase tracking-wider flex items-center gap-1.5 mb-1">
                  <MapPin className="w-3.5 h-3.5 text-[color:var(--accent,#B87309)]" /> Delivery Destination
                </span>
                <p className="font-bold text-[color:var(--heading,#1F1608)]">{shipping.fullName || confirmedOrder.customerName}</p>
                <p className="text-[color:var(--text,#5C4524)] mt-0.5">{shipping.street}, {shipping.city}, {shipping.state} - {shipping.zipCode}</p>
                <p className="text-[color:var(--text,#5C4524)]">Phone: {confirmedOrder.customerPhone}</p>
              </div>

              <div>
                <span className="text-[11px] font-bold text-[color:var(--text,#5C4524)] uppercase tracking-wider flex items-center gap-1.5 mb-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> Payment & Commission
                </span>
                <p className="font-bold text-[color:var(--heading,#1F1608)]">{confirmedOrder.paymentMethod}</p>
                <p className="text-emerald-700 font-medium mt-0.5">0% Platform Fee Applied (₹0 fee)</p>
                <p className="text-[color:var(--text,#5C4524)]">Contact email: {confirmedOrder.customerEmail}</p>
              </div>
            </div>

            {/* 3. Live Order Transit Timeline Tracker */}
            <div className="p-5 rounded-2xl border border-[var(--border,#F0DDB0)] bg-white text-left space-y-3 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[color:var(--heading,#1F1608)] uppercase tracking-wider flex items-center gap-2">
                  <Truck className="w-4 h-4 text-[color:var(--accent,#B87309)]" /> Live Shipment Tracker
                </span>
                <span className="text-[11px] font-mono font-bold text-[color:var(--accent,#B87309)]">
                  {confirmedOrder.trackingNumber || 'Pending dispatch'}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2 pt-2">
                <div className="text-center space-y-1">
                  <div className="w-7 h-7 rounded-full bg-emerald-500 text-white flex items-center justify-center mx-auto text-xs font-bold shadow-xs">
                    ✓
                  </div>
                  <span className="text-[11px] font-bold text-emerald-800 block leading-tight">Order Placed</span>
                  <span className="text-[11px] text-[color:var(--text,#5C4524)]">Just now</span>
                </div>
                <div className="text-center space-y-1">
                  <div className="w-7 h-7 rounded-full bg-emerald-500 text-white flex items-center justify-center mx-auto text-xs font-bold shadow-xs">
                    ✓
                  </div>
                  <span className="text-[11px] font-bold text-emerald-800 block leading-tight">Payment due</span>
                  <span className="text-[11px] text-[color:var(--text,#5C4524)]">On delivery</span>
                </div>
                <div className="text-center space-y-1">
                  <div className="w-7 h-7 rounded-full bg-[var(--accent,#B87309)] text-white flex items-center justify-center mx-auto text-xs font-bold shadow-xs animate-pulse">
                    3
                  </div>
                  <span className="text-[11px] font-bold text-[color:var(--accent,#B87309)] block leading-tight">Packing & Transit</span>
                  <span className="text-[11px] text-[color:var(--text,#5C4524)]">In Progress</span>
                </div>
                <div className="text-center space-y-1 opacity-50">
                  <div className="w-7 h-7 rounded-full bg-stone-200 text-stone-600 flex items-center justify-center mx-auto text-xs font-bold">
                    4
                  </div>
                  <span className="text-[11px] font-bold text-stone-600 block leading-tight">Doorstep Delivery</span>
                  <span className="text-[11px] text-stone-400">Date to be confirmed</span>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="pt-3 flex flex-wrap items-center justify-center gap-3">
              {confirmedOrder.whatsappUrl && (
                <a
                  href={confirmedOrder.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-6 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold transition shadow-md flex items-center gap-2"
                  style={{ color: '#FFFFFF' }}
                >
                  <MessageCircle className="w-4 h-4" aria-hidden="true" />
                  <span>Send order details on WhatsApp</span>
                </a>
              )}
              <Link
                to={currentSubdomain ? `/store/${currentSubdomain}` : '/'}
                className="px-6 py-3.5 rounded-2xl bg-white hover:bg-[var(--bg-page,#FFF9ED)] border border-[var(--border,#F0DDB0)] text-[color:var(--heading,#8C5202)] text-xs font-bold transition shadow-xs flex items-center gap-2"
              >
                <span>← Continue Shopping at {matchedStore.name}</span>
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ----------------------------------------------------
  // EMPTY CART FALLBACK
  // ----------------------------------------------------
  if (cartItems.length === 0) {
    return (
      <div className="min-h-[80vh] jx-a11y bg-[var(--bg-page,#FFF9ED)] flex items-center justify-center p-4" style={themeVars}>
        <div className="max-w-md w-full bg-white rounded-3xl border border-[var(--border,#F0DDB0)] p-8 text-center space-y-6 shadow-sm">
          <div className="w-20 h-20 rounded-3xl bg-[var(--bg-page,#FFF9ED)] text-[color:var(--accent,#B87309)] mx-auto flex items-center justify-center border border-[var(--border,#E8C77E)]">
            <ShoppingBag className="w-10 h-10 stroke-[2]" />
          </div>
          <div className="space-y-2">
            <h2 className="font-serif text-2xl font-bold text-[color:var(--heading,#1F1608)]">Your Shopping Bag is Empty</h2>
            <p className="text-xs text-[color:var(--text,#5C4524)] max-w-sm mx-auto leading-relaxed">
              Add a piece from the store to proceed, or click below to immediately test the complete 1-click checkout experience.
            </p>
          </div>
          <div className="pt-2 space-y-2.5">
            <button
              onClick={() => {
                addToCart({
                  id: `prod_test_${Date.now()}`,
                  name: 'Signature Artisan Craft Piece',
                  price: 1499,
                  sellingPriceINR: 1499,
                  comparePriceINR: 2499,
                  imageUrl: 'https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=400&q=80',
                  quantity: 1,
                  brand: 'Bespoke D2C',
                  storeSubdomain: 'bookstore'
                });
                showToast('Sample piece loaded! Ready for checkout testing 🚀', 'success');
              }}
              className="inline-flex items-center justify-center gap-2 w-full py-3.5 px-6 rounded-2xl bg-[var(--accent,#B87309)] hover:bg-[var(--accent-dark,#8C5202)] text-white font-bold text-xs shadow-md shadow-[#D88914]/30 transition transform active:scale-98 cursor-pointer"
            >
              <span>⚡ Load Sample Product (₹1,499) & Test Checkout</span>
            </button>
            <button
              onClick={() => window.history.back()}
              className="inline-flex items-center justify-center gap-2 w-full py-2.5 px-6 rounded-2xl bg-white border border-[var(--border,#F0DDB0)] hover:bg-[var(--bg-page,#FFF9ED)] text-[color:var(--heading,#8C5202)] font-semibold text-xs transition cursor-pointer"
            >
              <span>← Return to Storefront</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ----------------------------------------------------
  // CHECKOUT FORM VIEW
  // ----------------------------------------------------
  return (
    <div className="min-h-screen jx-a11y bg-[var(--bg-page,#FFF9ED)] text-[color:var(--heading,#1F1608)] py-6 sm:py-10" style={themeVars}>
      <AmberFocusStyles />
      <StorefrontModeToggle accent="#D4A017" />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Top Minimalist Brand Header */}
        <div className="flex items-center justify-between pb-2 border-b border-[var(--border,#F0DDB0)]">
          <Link
            to={currentSubdomain ? `/store/${currentSubdomain}` : '/'}
            className="flex items-center gap-2.5 group"
          >
            <div className="w-8 h-8 rounded-xl bg-[var(--accent,#B87309)] text-white flex items-center justify-center font-bold text-sm shadow-xs">
              {matchedStore.name?.charAt(0) || 'S'}
            </div>
            <div>
              <span className="font-bold text-sm text-[color:var(--heading,#1F1608)] group-hover:text-[color:var(--accent,#B87309)] transition">
                {matchedStore.name}
              </span>
              <span className="text-[11px] text-[color:var(--heading,#8C5202)] block">← Return to Store</span>
            </div>
          </Link>

          <div className="flex items-center gap-2 text-[11px] text-emerald-800 font-bold bg-emerald-100 px-3.5 py-1.5 rounded-full border border-emerald-300">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Order details are saved with your store</span>
          </div>
        </div>

        {/* Top Header */}
        <div className="p-6 rounded-3xl bg-white border border-[var(--border,#F0DDB0)] flex items-center justify-between shadow-xs">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-[color:var(--accent,#B87309)]">
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--bg-page,#FFF9ED)] border border-[var(--border,#E8C77E)]">
                STORE CHECKOUT
              </span>
            </div>
            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[color:var(--heading,#1F1608)] mt-1 tracking-tight">
              Finalize Your Order
            </h1>
            <p className="text-xs text-[color:var(--text,#5C4524)] mt-0.5">
              Review your order and delivery details before placing it.
            </p>
          </div>

          <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 font-medium">
            <span>Official Storefront Checkout</span>
          </div>
        </div>

        <form onSubmit={handleSubmitOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Contact, Shipping & Payment */}
          <div className="lg:col-span-8 space-y-6">
            {/* 1. Customer Details */}
            <div className="p-6 rounded-3xl bg-white border border-[var(--border,#F0DDB0)] space-y-4 shadow-xs">
              <h2 className="text-sm font-bold text-[color:var(--heading,#1F1608)] uppercase tracking-wider flex items-center gap-2">
                <User className="w-4 h-4 text-[color:var(--accent,#B87309)]" /> 1. Customer Information
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label htmlFor="co-fullName" className="text-xs font-semibold text-[color:var(--text,#5C4524)]">Full Name *</label>
                  <input
                    type="text"
                    required
                    id="co-fullName"
                    name="fullName"
                    value={formData.fullName}
                    onChange={handleInputChange}
                    placeholder="Enter your full name"
                    className="w-full px-3.5 py-2.5 text-xs bg-white border border-[var(--border,#F0DDB0)] rounded-xl text-[color:var(--heading,#1F1608)] focus:outline-none focus:border-[#A87A00] focus:ring-2 focus:ring-[#D88914]/25 font-medium"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="co-phone" className="text-xs font-semibold text-[color:var(--text,#5C4524)]">Phone Number (For Delivery Contact) *</label>
                  <input
                    type="text"
                    required
                    id="co-phone"
                    name="phone"
                    value={formData.phone}
                    onChange={handleInputChange}
                    placeholder="+91 98765 43210"
                    className="w-full px-3.5 py-2.5 text-xs bg-white border border-[var(--border,#F0DDB0)] rounded-xl text-[color:var(--heading,#1F1608)] focus:outline-none focus:border-[#A87A00] focus:ring-2 focus:ring-[#D88914]/25 font-medium"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <label htmlFor="co-email" className="text-xs font-semibold text-[color:var(--text,#5C4524)]">Email Address *</label>
                  <input
                    type="email"
                    required
                    id="co-email"
                    name="email"
                    value={formData.email}
                    onChange={handleInputChange}
                    placeholder="name@example.com"
                    className="w-full px-3.5 py-2.5 text-xs bg-white border border-[var(--border,#F0DDB0)] rounded-xl text-[color:var(--heading,#1F1608)] focus:outline-none focus:border-[#A87A00] focus:ring-2 focus:ring-[#D88914]/25 font-medium"
                  />
                </div>
              </div>
            </div>

            {/* 2. Shipping Address */}
            <div className="p-6 rounded-3xl bg-white border border-[var(--border,#F0DDB0)] space-y-4 shadow-xs">
              <h2 className="text-sm font-bold text-[color:var(--heading,#1F1608)] uppercase tracking-wider flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[color:var(--accent,#B87309)]" /> 2. Delivery Address
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2 space-y-1">
                  <label htmlFor="co-street" className="text-xs font-semibold text-[color:var(--text,#5C4524)]">Street Address / House No. *</label>
                  <input
                    type="text"
                    required
                    id="co-street"
                    name="street"
                    value={formData.street}
                    onChange={handleInputChange}
                    placeholder="Flat 402, Sunshine Residency, Studio Main Road"
                    className="w-full px-3.5 py-2.5 text-xs bg-white border border-[var(--border,#F0DDB0)] rounded-xl text-[color:var(--heading,#1F1608)] focus:outline-none focus:border-[#A87A00] focus:ring-2 focus:ring-[#D88914]/25 font-medium"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="co-city" className="text-xs font-semibold text-[color:var(--text,#5C4524)]">City *</label>
                  <input
                    type="text"
                    required
                    id="co-city"
                    name="city"
                    value={formData.city}
                    onChange={handleInputChange}
                    placeholder="Chennai"
                    className="w-full px-3.5 py-2.5 text-xs bg-white border border-[var(--border,#F0DDB0)] rounded-xl text-[color:var(--heading,#1F1608)] focus:outline-none focus:border-[#A87A00] focus:ring-2 focus:ring-[#D88914]/25 font-medium"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="co-state" className="text-xs font-semibold text-[color:var(--text,#5C4524)]">State *</label>
                  <input
                    type="text"
                    required
                    id="co-state"
                    name="state"
                    value={formData.state}
                    onChange={handleInputChange}
                    placeholder="Tamil Nadu"
                    className="w-full px-3.5 py-2.5 text-xs bg-white border border-[var(--border,#F0DDB0)] rounded-xl text-[color:var(--heading,#1F1608)] focus:outline-none focus:border-[#A87A00] focus:ring-2 focus:ring-[#D88914]/25 font-medium"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="co-zipCode" className="text-xs font-semibold text-[color:var(--text,#5C4524)]">PIN Code *</label>
                  <input
                    type="text"
                    required
                    id="co-zipCode"
                    name="zipCode"
                    value={formData.zipCode}
                    onChange={handleInputChange}
                    placeholder="600001"
                    className="w-full px-3.5 py-2.5 text-xs bg-white border border-[var(--border,#F0DDB0)] rounded-xl text-[color:var(--heading,#1F1608)] focus:outline-none focus:border-[#A87A00] focus:ring-2 focus:ring-[#D88914]/25 font-mono font-medium"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[color:var(--text,#5C4524)]">Country</label>
                  <input
                    type="text"
                    disabled
                    value="India"
                    className="w-full px-3.5 py-2.5 text-xs bg-[var(--bg-page,#FFF9ED)] border border-[var(--border,#F0DDB0)] rounded-xl text-[color:var(--text,#5C4524)] font-medium"
                  />
                </div>
              </div>
            </div>

            {/* 3. Payment Method */}
            <div className="p-6 rounded-3xl bg-white border border-[var(--border,#F0DDB0)] space-y-4 shadow-xs">
              <h2 className="text-sm font-bold text-[color:var(--heading,#1F1608)] uppercase tracking-wider flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-[color:var(--accent,#B87309)]" /> 3. Select Payment Method
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* UPI */}
                <label
                  aria-disabled="true"
                  className={`p-4 rounded-2xl border cursor-pointer flex items-center justify-between transition ${
                    formData.paymentMethod === 'upi'
                      ? 'bg-[var(--bg-page,#FFF9ED)] border-[#8A6200] ring-2 ring-[#D88914]/25'
                      : 'bg-white border-[var(--border,#F0DDB0)] hover:border-[#D4A017]'
                  } opacity-50 cursor-not-allowed`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-200">
                      <QrCode className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="font-bold text-xs text-[color:var(--heading,#1F1608)]">UPI / QR (Google Pay / PhonePe)</p>
                      <p className="text-[11px] text-[color:var(--text,#5C4524)] font-semibold">Coming soon</p>
                    </div>
                  </div>
                  <input
                    type="radio"
                    name="paymentMethod"
                    checked={false}
                    disabled
                    onChange={() => {}}
                    className="text-[color:var(--accent,#B87309)]"
                  />
                </label>

                {/* Cards */}
                <label
                  aria-disabled="true"
                  className={`p-4 rounded-2xl border cursor-pointer flex items-center justify-between transition ${
                    formData.paymentMethod === 'card'
                      ? 'bg-[var(--bg-page,#FFF9ED)] border-[#8A6200] ring-2 ring-[#D88914]/25'
                      : 'bg-white border-[var(--border,#F0DDB0)] hover:border-[#D4A017]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-[var(--bg-page,#FFF9ED)] text-[color:var(--accent,#B87309)] flex items-center justify-center border border-[var(--border,#E8C77E)]">
                      <CreditCard className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="font-bold text-xs text-[color:var(--heading,#1F1608)]">Credit & Debit Cards</p>
                      <p className="text-[11px] text-[color:var(--text,#5C4524)]">Visa, Mastercard, RuPay</p>
                    </div>
                  </div>
                  <input
                    type="radio"
                    name="paymentMethod"
                    checked={false}
                    disabled
                    onChange={() => {}}
                    className="text-[color:var(--accent,#B87309)]"
                  />
                </label>

                {/* COD */}
                <label
                  onClick={() => setFormData({ ...formData, paymentMethod: 'cod' })}
                  className={`p-4 rounded-2xl border cursor-pointer flex items-center justify-between transition ${
                    formData.paymentMethod === 'cod'
                      ? 'bg-[var(--bg-page,#FFF9ED)] border-[#8A6200] ring-2 ring-[#D88914]/25'
                      : 'bg-white border-[var(--border,#F0DDB0)] hover:border-[#D4A017]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200">
                      <Banknote className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="font-bold text-xs text-[color:var(--heading,#1F1608)]">Cash on Delivery (COD)</p>
                      <p className="text-[11px] text-[color:var(--text,#5C4524)]">Pay on arrival at doorstep</p>
                    </div>
                  </div>
                  <input
                    type="radio"
                    name="paymentMethod"
                    checked={formData.paymentMethod === 'cod'}
                    onChange={() => {}}
                    className="text-[color:var(--accent,#B87309)]"
                  />
                </label>

                {/* Net Banking */}
                <label
                  aria-disabled="true"
                  className={`p-4 rounded-2xl border cursor-pointer flex items-center justify-between transition ${
                    formData.paymentMethod === 'netbanking'
                      ? 'bg-[var(--bg-page,#FFF9ED)] border-[#8A6200] ring-2 ring-[#D88914]/25'
                      : 'bg-white border-[var(--border,#F0DDB0)] hover:border-[#D4A017]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center border border-purple-200">
                      <Building className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="font-bold text-xs text-[color:var(--heading,#1F1608)]">Net Banking & IMPS</p>
                      <p className="text-[11px] text-[color:var(--text,#5C4524)]">All Major Indian Banks</p>
                    </div>
                  </div>
                  <input
                    type="radio"
                    name="paymentMethod"
                    checked={false}
                    disabled
                    onChange={() => {}}
                    className="text-[color:var(--accent,#B87309)]"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Right Column: Order Summary & Place Order */}
          <div className="lg:col-span-4 space-y-6">
            {/* 0% Commission Badge */}
            <div className="p-4 rounded-3xl bg-emerald-50 border border-emerald-200 space-y-1.5 text-emerald-950 shadow-xs">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-800">
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
                <span>0% Commission Applied</span>
              </div>
              <p className="text-[11px] text-emerald-900 leading-relaxed">
                You are purchasing direct from the maker. No intermediary cuts applied.
              </p>
            </div>

            {/* Items in Checkout */}
            <div className="p-5 rounded-3xl bg-white border border-[var(--border,#F0DDB0)] space-y-3.5 shadow-xs">
              <h3 className="font-serif text-base font-bold text-[color:var(--heading,#1F1608)] flex items-center justify-between">
                <span>Items ({itemCount})</span>
                <Link to="/cart" className="text-xs text-[color:var(--accent,#B87309)] font-bold hover:underline">
                  Edit Bag
                </Link>
              </h3>

              <div className="divide-y divide-[#E7D9B5] max-h-56 overflow-y-auto pr-1">
                {cartItems.map((item) => {
                  const itemPrice = Number(item.finalPrice ?? item.sellingPriceINR ?? item.price ?? 0);
                  const itemImg = item.image || item.imageUrl || (item.images && item.images[0]) || 'https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=150&q=80';

                  return (
                    <div key={item.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={itemImg}
                          alt={item.name}
                          className="w-10 h-10 rounded-lg object-cover border border-[var(--border,#F0DDB0)] bg-stone-50 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="font-bold text-[color:var(--heading,#1F1608)] truncate text-[11px]">{item.name}</p>
                          <p className="text-[11px] text-[color:var(--text,#5C4524)]">Qty: {item.quantity || 1}</p>
                        </div>
                      </div>
                      <span className="font-mono font-bold text-[color:var(--accent,#B87309)] shrink-0 text-xs">
                        ₹{(itemPrice * (item.quantity || 1)).toLocaleString('en-IN')}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Price Calculations & Submit Button */}
            <div className="p-6 rounded-3xl bg-white border border-[var(--border,#F0DDB0)] space-y-4 shadow-xs">
              <h3 className="font-serif text-lg font-bold text-[color:var(--heading,#1F1608)]">Payment Valuation</h3>

              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between text-[color:var(--text,#5C4524)]">
                  <span>Item Subtotal</span>
                  <span className="font-mono font-bold text-[color:var(--heading,#1F1608)]">₹{originalSubtotal.toLocaleString('en-IN')}</span>
                </div>

                {productSavings > 0 && (
                  <div className="flex items-center justify-between text-emerald-700">
                    <span>Direct Maker Discount</span>
                    <span className="font-mono font-bold">-₹{productSavings.toLocaleString('en-IN')}</span>
                  </div>
                )}

                {promoSavings > 0 && (
                  <div className="flex items-center justify-between text-emerald-700">
                    <span>Voucher Privilege ({appliedPromo?.code})</span>
                    <span className="font-mono font-bold">-₹{promoSavings.toLocaleString('en-IN')}</span>
                  </div>
                )}

                <div className="flex items-center justify-between text-[color:var(--text,#5C4524)]">
                  <span>Insured Express Shipping</span>
                  <span className="text-emerald-700 font-bold">FREE (Complimentary)</span>
                </div>

                <div className="flex items-center justify-between text-sm font-bold text-[color:var(--heading,#1F1608)] pt-3 border-t border-[var(--border,#F0DDB0)]">
                  <span>Total Amount Payable</span>
                  <span className="font-mono text-xl text-[color:var(--accent,#B87309)] font-black">₹{finalAmount.toLocaleString('en-IN')}</span>
                </div>
              </div>

              <div className="pt-2">
                {/* Coupon / Promo Code — customer entry point */}
                  <div className="p-4 rounded-2xl bg-white border border-[var(--border,#F0DDB0)] space-y-2">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-[color:var(--text,#5C4524)]">
                      🎟️ Have a coupon?
                    </label>
                    {appliedCoupon ? (
                      <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                        <div className="text-xs">
                          <span className="font-black text-emerald-700">{appliedCoupon.code}</span>
                          <span className="text-emerald-600"> applied — you save ₹{appliedCoupon.discountINR.toLocaleString('en-IN')}</span>
                        </div>
                        <button type="button" onClick={() => setAppliedCoupon(null)} className="text-[11px] font-bold text-rose-500 hover:underline cursor-pointer">
                          Remove
                        </button>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={checkoutPromoInput}
                          onChange={(e) => { setCheckoutPromoInput(e.target.value); setCheckoutPromoError(''); }}
                          placeholder="Enter coupon code (e.g. WELCOME10)"
                          className="flex-1 px-3.5 py-2.5 rounded-xl border border-[var(--border,#F0DDB0)] text-xs font-semibold uppercase placeholder:normal-case placeholder:font-normal"
                        />
                        <button
                          type="button"
                          onClick={handleApplyCoupon}
                          disabled={couponBusy}
                          className="px-5 py-2.5 rounded-xl bg-[var(--accent,#B87309)] hover:bg-[var(--accent-dark,#8C5202)] text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
                        >
                          {couponBusy ? 'Checking…' : 'Apply'}
                        </button>
                      </div>
                    )}
                    {checkoutPromoError && (
                      <p className="text-[11px] font-semibold text-rose-600">{checkoutPromoError}</p>
                    )}
                    {appliedCoupon && (
                      <div className="flex justify-between text-xs pt-1 border-t border-dashed border-[var(--border,#F0DDB0)]">
                        <span className="text-[color:var(--text,#5C4524)]">Order total:</span>
                        <span className="line-through text-[color:var(--heading,#8C5202)]">₹{finalAmount.toLocaleString('en-IN')}</span>
                      </div>
                    )}
                    {appliedCoupon && (
                      <div className="flex justify-between text-xs">
                        <span className="font-bold text-[color:var(--heading,#1F1608)]">Payable after discount:</span>
                        <span className="font-black text-emerald-700">₹{payableAmount.toLocaleString('en-IN')}</span>
                      </div>
                    )}
                  </div>

                  <button
                  type="submit"
                  disabled={isProcessing}
                  className="w-full py-4 px-6 rounded-2xl bg-[var(--accent,#B87309)] hover:bg-[var(--accent-dark,#8C5202)] text-white font-bold text-sm shadow-md shadow-[#D88914]/30 flex items-center justify-center gap-2 transition transform active:scale-98 disabled:opacity-60"
                >
                  {isProcessing ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Confirming Direct Order (₹)...</span>
                    </>
                  ) : (
                    <>
                      <span>Place COD Order (₹{payableAmount.toLocaleString('en-IN')} due on delivery)</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                {waNumber && (
                  <div className={`mt-3 p-3 rounded-2xl border space-y-2 ${preferWhatsapp ? 'bg-emerald-50 border-emerald-300' : 'border-[var(--border,#F0DDB0)]'}`}>
                    <button
                      type="button"
                      onClick={(e) => handleSubmitOrder(e, { viaWhatsapp: true })}
                      disabled={isProcessing}
                      className="w-full py-3.5 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-700 font-bold text-sm shadow-md flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                      style={{ color: '#FFFFFF' }}
                    >
                      <MessageCircle className="w-4 h-4" aria-hidden="true" />
                      <span>Order via WhatsApp</span>
                    </button>
                    <p className="text-[11px] text-center text-[color:var(--text,#5C4524)]">
                      {preferWhatsapp ? 'Fill in your details above, then tap the green button. ' : ''}We place your cash-on-delivery order and open WhatsApp with the details ready to send to the store.
                    </p>
                  </div>
                )}
              </div>

              <div className="pt-2 flex items-center justify-center gap-3 text-[11px] text-[color:var(--text,#5C4524)]">
                <span>Payment will be collected on delivery.</span>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
