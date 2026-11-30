// ----------------------------------------------------
// GST split for TAX-INCLUSIVE Indian pricing.
//
// Product prices already contain GST, so tax is "backed out" of the payable
// amount and the payable total is NEVER changed by it:
//
//   per line:   net      = lineTotal - (this line's share of the order discount)
//               tax      = round(net * rate / (100 + rate))          (integer paise, half-up)
//               taxable  = net - tax
//
// Rules (all arithmetic in integer paise - no floats):
//  * Discount apportionment: the order-level discount is spread over the lines in
//    proportion to their line totals using the largest-remainder method, so the parts
//    add up to the discount EXACTLY. Ties on the fractional remainder go to the
//    earlier line (stable, deterministic).
//  * Per-rate rows sum the per-line tax. Order tax = sum of the rows.
//  * Intra-state (seller state == shipping state): per rate row
//    CGST = ceil(tax / 2) paise, SGST = tax - CGST, i.e. the odd paise goes to CGST,
//    and CGST + SGST == tax exactly. Order CGST / SGST are the sums of the rows.
//  * Inter-state: IGST = the whole tax.
//  * Seller state unknown (or either state not recognisable): NO split is invented -
//    supplyType 'UNKNOWN', cgst/sgst/igst stay null; only "GST included" is shown.
//  * Shipping is not taxed here (shipping fee is always 0 at checkout today).
// ----------------------------------------------------

// GST state / UT codes (first two digits of a GSTIN) -> canonical name
const STATES = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh',
  '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram',
  '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha',
  '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu',
  '34': 'Puducherry', '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh'
};

// alias (letters only, lower-case, no spaces) -> GST code
const ABBR = {
  jk: '01', hp: '02', pb: '03', ch: '04', uk: '05', ut: '05', ua: '05', hr: '06', dl: '07', rj: '08', up: '09',
  br: '10', sk: '11', ar: '12', nl: '13', mn: '14', mz: '15', tr: '16', ml: '17', as: '18', wb: '19',
  jh: '20', od: '21', or: '21', cg: '22', ct: '22', mp: '23', gj: '24', dn: '26', dd: '26', dnhdd: '26',
  mh: '27', ka: '29', ga: '30', ld: '31', kl: '32', tn: '33', py: '34', pn: '34', an: '35', ts: '36', tg: '36',
  ap: '37', la: '38'
};
const NAME_ALIAS = {
  newdelhi: '07', nctofdelhi: '07', delhinct: '07', orissa: '21', pondicherry: '34', uttaranchal: '05',
  chattisgarh: '22', tamilnadu: '33', jammuandkashmir: '01', jammukashmir: '01', jandk: '01',
  damananddiu: '26', dadraandnagarhaveli: '26', dadranagarhavelianddamandiu: '26',
  andamannicobarislands: '35', andamanandnicobar: '35', andhrapradesh: '37'
};
const keyOf = (s) => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '');
const NAME_TO_CODE = Object.fromEntries(Object.entries(STATES).map(([code, name]) => [keyOf(name), String(code).padStart(2, '0')]));

/** 'TN' / 'tamil  nadu' / 'Tamilnadu' -> { code: '33', name: 'Tamil Nadu', key } ; unknown text -> { code: null, name: null, key } */
export const resolveState = (raw) => {
  const key = keyOf(raw);
  if (!key) return { code: null, name: null, key: '' };
  const code = NAME_TO_CODE[key] || NAME_ALIAS[key] || ABBR[key] || null;
  return { code, name: code ? STATES[code] : null, key };
};

/** State code encoded in the first two digits of a GSTIN (null when it is not a plausible GSTIN). */
export const stateFromGstin = (gstin) => {
  const m = /^(\d{2})[A-Z0-9]{13}$/i.exec(String(gstin || '').replace(/\s+/g, ''));
  if (!m) return null;
  return STATES[m[1]] ? resolveState(STATES[m[1]]) : null;
};

/**
 * Seller state: Tenant.state first (the field merchants already fill), then the state code in the
 * store's GSTIN. Returns { code, name, key } or null when neither yields anything.
 */
export const resolveSellerState = (tenant, config) => {
  const fromTenant = resolveState(tenant?.state);
  if (fromTenant.code) return fromTenant;
  const fromGstin = stateFromGstin(config?.storeGstin);
  if (fromGstin) return fromGstin;
  return fromTenant.key ? fromTenant : null;   // unrecognised free text: only usable for an exact-text match
};

/** true / false when both sides are comparable, null when we cannot tell (never guess). */
const sameState = (a, b) => {
  if (!a || !b || !a.key || !b.key) return null;
  if (a.code && b.code) return a.code === b.code;
  if (a.key === b.key) return true;
  return null;
};

const rupees = (paise) => paise / 100;

/**
 * computeGstBreakdown({ items, discountPaise, sellerState, buyerState })
 *   items: [{ quantity, priceAtPurchase (rupees), gstPercent }]
 * Returns a JSON-safe breakdown (rupee amounts rounded to whole paise).
 */
export const computeGstBreakdown = ({ items, discountPaise = 0, sellerState = null, buyerState = '' }) => {
  const lines = (items || []).map((it) => ({
    gross: Math.round(Number(it.priceAtPurchase) * 100) * Number(it.quantity),
    rate: Math.max(0, Number(it.gstPercent) || 0)
  }));
  const subtotal = lines.reduce((s, l) => s + l.gross, 0);
  const discount = Math.max(0, Math.min(subtotal, Math.round(Number(discountPaise) || 0)));

  // largest-remainder apportionment of the discount (BigInt: discount * gross can exceed 2^53)
  const shares = lines.map(() => 0);
  if (discount > 0 && subtotal > 0) {
    const D = BigInt(discount);
    const S = BigInt(subtotal);
    const rem = lines.map((l, i) => {
      const prod = D * BigInt(l.gross);
      shares[i] = Number(prod / S);
      return { i, r: prod % S };
    });
    let left = discount - shares.reduce((a, b) => a + b, 0);
    rem.sort((x, y) => (x.r === y.r ? x.i - y.i : x.r > y.r ? -1 : 1));
    for (let k = 0; left > 0 && k < rem.length; k++, left--) shares[rem[k].i] += 1;
  }

  const rows = new Map();
  lines.forEach((l, i) => {
    const net = l.gross - shares[i];
    const tax = l.rate > 0 ? Math.floor((2 * net * l.rate + (100 + l.rate)) / (2 * (100 + l.rate))) : 0;  // round half up
    const row = rows.get(l.rate) || { rate: l.rate, grossPaise: 0, taxablePaise: 0, taxPaise: 0 };
    row.grossPaise += net;
    row.taxablePaise += net - tax;
    row.taxPaise += tax;
    rows.set(l.rate, row);
  });
  const ordered = [...rows.values()].sort((a, b) => a.rate - b.rate);

  const buyer = resolveState(buyerState);
  const same = sameState(sellerState, buyer);
  const supplyType = same === null ? 'UNKNOWN' : same ? 'INTRA' : 'INTER';

  let cgst = 0; let sgst = 0; let igst = 0;
  const byRate = ordered.map((r) => {
    const out = { rate: r.rate, grossValue: rupees(r.grossPaise), taxableValue: rupees(r.taxablePaise), tax: rupees(r.taxPaise), cgst: null, sgst: null, igst: null };
    if (supplyType === 'INTRA') {
      const c = Math.ceil(r.taxPaise / 2);
      const s = r.taxPaise - c;
      cgst += c; sgst += s;
      out.cgst = rupees(c); out.sgst = rupees(s);
    } else if (supplyType === 'INTER') {
      igst += r.taxPaise;
      out.igst = rupees(r.taxPaise);
    }
    return out;
  });
  const totalTaxPaise = ordered.reduce((s, r) => s + r.taxPaise, 0);

  return {
    version: 1,
    taxInclusive: true,
    supplyType,                                   // INTRA | INTER | UNKNOWN
    sellerState: sellerState?.name || null,
    sellerStateCode: sellerState?.code || null,
    placeOfSupply: buyer.name || String(buyerState || '').trim() || null,
    placeOfSupplyCode: buyer.code || null,
    totalTax: rupees(totalTaxPaise),              // GST contained in the payable total (not added on top)
    taxableValue: rupees(ordered.reduce((s, r) => s + r.taxablePaise, 0)),
    cgst: supplyType === 'INTRA' ? rupees(cgst) : null,
    sgst: supplyType === 'INTRA' ? rupees(sgst) : null,
    igst: supplyType === 'INTER' ? rupees(igst) : null,
    byRate,
    note: supplyType === 'UNKNOWN'
      ? 'GST included in the total. The split by state is not shown because the seller state is not on record.'
      : null
  };
};

/** Persisted snapshot when present, else a best-effort computation (legacy orders created before the snapshot existed). */
export const gstBreakdownForOrder = (order, tenant, config) => {
  if (order?.taxBreakdownJson) {
    try { const v = JSON.parse(order.taxBreakdownJson); if (v && typeof v === 'object') return v; } catch { /* fall through */ }
  }
  let addr = order?.shippingAddress;
  try { addr = typeof addr === 'string' ? JSON.parse(addr) : addr; } catch { addr = {}; }
  return computeGstBreakdown({
    items: order?.items || [],
    discountPaise: Math.round(Number(order?.discountAmount || 0) * 100),
    sellerState: resolveSellerState(tenant || order?.tenant, config),
    buyerState: addr?.state
  });
};
