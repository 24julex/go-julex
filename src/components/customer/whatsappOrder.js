import { useEffect, useState } from 'react';
import { api } from '../../services/api';

// ============================================================================
// WhatsApp 1-tap ordering helpers (customer cart / checkout).
//
// The merchant's WhatsApp number is stored on the Tenant (whatsappNumber) and is
// saved from the merchant console. The storefront reads it from the PUBLIC store
// status endpoint (GET /api/store/public-status/:subdomain -> data.whatsappNumber)
// and, as a fallback, from a locally cached store profile. When no number can be
// found the "Order via WhatsApp" option is hidden entirely.
// ============================================================================

const cache = new Map();

const cleanSub = (v) =>
  String(v || '')
    .toLowerCase()
    .replace(/\.go\.julex\.shop$/, '')
    .replace(/\.gojulex\.com$/, '')
    .replace(/^store_/, '');

// "+91 98765-43210" -> "919876543210" (wa.me wants digits only, with country code).
// A bare 10-digit Indian mobile gets the 91 prefix; anything that is not 10-15
// digits is rejected so we never build a broken link.
export const normalizeWhatsappNumber = (raw) => {
  let digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  if (digits.length < 11 || digits.length > 15) return '';
  return digits;
};

const readLocalProfileNumber = (sub) => {
  try {
    const raw =
      localStorage.getItem(`gojulex_store_profile_${sub}`) ||
      localStorage.getItem(`gojulex_store_profile_store_${sub}`);
    if (!raw) return '';
    return normalizeWhatsappNumber(JSON.parse(raw)?.whatsappNumber);
  } catch {
    return '';
  }
};

// Returns the merchant's normalised WhatsApp number ('' when none) for a store.
export const useStoreWhatsapp = (subdomain) => {
  const sub = cleanSub(subdomain);
  const [number, setNumber] = useState(() => (sub ? cache.get(sub) ?? readLocalProfileNumber(sub) : ''));

  useEffect(() => {
    if (!sub) return undefined;
    if (cache.has(sub)) {
      setNumber(cache.get(sub));
      return undefined;
    }
    let cancelled = false;
    api
      .storePublicStatus(sub)
      .then((res) => {
        const fromApi = normalizeWhatsappNumber(res?.data?.whatsappNumber);
        const value = fromApi || readLocalProfileNumber(sub);
        // Only cache a positive answer so a later merchant update is picked up on reload.
        if (fromApi) cache.set(sub, value);
        if (!cancelled) setNumber(value);
      })
      .catch(() => {
        if (!cancelled) setNumber(readLocalProfileNumber(sub));
      });
    return () => {
      cancelled = true;
    };
  }, [sub]);

  return number;
};

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

// Builds the prefilled https://wa.me/<digits>?text=<encoded> link.
export const buildWhatsappOrderUrl = ({
  number,
  storeName,
  orderNumber,
  items = [],
  subtotal = 0,
  discount = 0,
  couponCode,
  total = 0,
  customer = {}
}) => {
  const lines = [];
  lines.push(`Hi ${storeName || 'there'}! I'd like to place an order (Cash on Delivery).`);
  lines.push('');
  if (orderNumber) lines.push(`*Order ${orderNumber}*`);
  items.forEach((it, i) => {
    const qty = Number(it.quantity) || 1;
    const unit = Number(it.finalPrice ?? it.price ?? 0);
    const variant = it.variant ? ` (${it.variant})` : '';
    lines.push(`${i + 1}. ${it.name}${variant} x ${qty} - ${inr(unit * qty)}`);
  });
  lines.push('');
  lines.push(`Subtotal: ${inr(subtotal)}`);
  if (Number(discount) > 0) lines.push(`Discount${couponCode ? ` (${couponCode})` : ''}: -${inr(discount)}`);
  lines.push(`*Total (pay on delivery): ${inr(total)}*`);

  const detailLines = [];
  if (customer.name) detailLines.push(`Name: ${customer.name}`);
  if (customer.phone) detailLines.push(`Phone: ${customer.phone}`);
  const addr = [customer.street, customer.city, customer.state].filter(Boolean).join(', ');
  const fullAddr = [addr, customer.zipCode].filter(Boolean).join(' - ');
  if (fullAddr) detailLines.push(`Address: ${fullAddr}`);
  if (detailLines.length) {
    lines.push('');
    lines.push(...detailLines);
  }

  return `https://wa.me/${number}?text=${encodeURIComponent(lines.join('\n'))}`;
};
