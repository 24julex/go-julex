import React, { useState, useMemo, useEffect } from 'react';
import { useSearchParams, useParams, Link } from 'react-router-dom';
import { useProducts } from '../../context/ProductContext';
import { WatchCard } from '../../components/customer/WatchCard';
import { FilterSidebar } from '../../components/customer/FilterSidebar';
import { calculateDiscount } from '../../utils/formatters';
import { StorefrontModeToggle } from '../../components/customer/StorefrontModeToggle';
import { INITIAL_PRODUCTS_BY_STORE, DEMO_STORES } from '../../data/multiVerticalMockData';
import { HARMONIOUS_THEME_PRESETS } from '../admin/channels/AdminThemeBuilder';
import { api } from '../../services/api';
import { BOTAN, BOTAN_SERIF, BOTAN_SANS } from '../../data/botanicalTheme';
import { SlidersHorizontal, ArrowUpDown, X, Store } from 'lucide-react';
import { DISPLAY_FONT, FOCUS_RING } from '../../components/common/amberUi';
import { AmberFocusStyles } from '../../components/common/AmberFocusStyles';

export const CatalogPage = () => {
  const { products: globalProducts, categories, brands } = useProducts();
  const [searchParams, setSearchParams] = useSearchParams();
  const { subdomain } = useParams();

  // On a store subdomain (beessweetssnacks.go.julex.shop/catalog) the catalog
  // belongs to THAT store even without the /store/:subdomain route prefix —
  // otherwise the platform showcase catalog would leak unrelated products
  // onto a merchant's storefront.
  const hostSubdomain = (() => {
    try {
      const host = window.location.hostname.toLowerCase();
      if (host.endsWith('.go.julex.shop') && host !== 'go.julex.shop') {
        return host.replace(/\.go\.julex\.shop$/, '');
      }
    } catch (e) {}
    return '';
  })();

  const cleanSubdomain = (subdomain || hostSubdomain || '').toLowerCase().replace(/\.gojulex\.com$/, '');
  const matchedStore = cleanSubdomain ? DEMO_STORES.find(s => s.subdomain?.includes(cleanSubdomain) || s.id?.includes(cleanSubdomain)) || { name: cleanSubdomain.toUpperCase() + ' STORE' } : null;

  // A merchant's catalog is the merchant's page — the browser tab must carry
  // the store's name, never the platform's.
  useEffect(() => {
    if (!matchedStore?.name) return undefined;
    const previousTitle = document.title;
    document.title = `${matchedStore.name} — Shop All`;
    return () => { document.title = previousTitle; };
  }, [matchedStore?.name]);

  // Mark <html> as a merchant storefront while mounted: the global light/dark
  // overrides are scoped away from .jx-storefront so the store's published
  // theme colors/fonts render exactly as designed (same as the storefront home).
  useEffect(() => {
    if (!cleanSubdomain) return undefined;
    const rootEl = document.documentElement;
    rootEl.classList.add('jx-storefront');
    return () => rootEl.classList.remove('jx-storefront');
  }, [cleanSubdomain]);

  // Resolve the store's saved theme. The PUBLISHED backend config is the
  // source of truth (same as the storefront home) so every visitor sees the
  // catalog in the template the merchant actually chose; the localStorage
  // draft only pre-paints instantly in the merchant's own browser and is
  // replaced as soon as the published config arrives.
  const [themeStyles, setThemeStyles] = useState(() => {
    if (!cleanSubdomain) return null;
    try {
      const storeId = matchedStore?.id || `store_${cleanSubdomain}`;
      const saved = localStorage.getItem(`gojulex_store_theme_${storeId}`) ||
                    localStorage.getItem(`gojulex_store_theme_store_${cleanSubdomain}`) ||
                    localStorage.getItem(`gojulex_store_theme_${cleanSubdomain}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.styles) return { ...HARMONIOUS_THEME_PRESETS[0], ...parsed.styles };
      }
    } catch (e) {}
    return { ...HARMONIOUS_THEME_PRESETS[0] };
  });

  useEffect(() => {
    if (!cleanSubdomain) return undefined;
    let cancelled = false;
    api.themes.getPublicConfig(cleanSubdomain)
      .then((res) => {
        if (cancelled) return;
        if (!res?.success || !res?.data?.styles) return;
        setThemeStyles({ ...HARMONIOUS_THEME_PRESETS[0], ...res.data.styles });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [cleanSubdomain]);

  // Map theme styles onto the CSS variables consumed by this page,
  // FilterSidebar and WatchCard. Unset values fall back to the global theme.
  const themeVars = (() => {
    if (!themeStyles) return {};
    const borderHex = (themeStyles.cardBorder || '').match(/#([0-9a-f]{3,8})/i)?.[0];
    const vars = {
      '--accent': themeStyles.accentColor,
      '--bg-page': themeStyles.backgroundColor,
      '--bg-surface': themeStyles.surfaceColor || themeStyles.cardSurface,
      '--bg-subtle': themeStyles.cardSurface || themeStyles.surfaceColor,
      '--bg-input': themeStyles.surfaceColor || themeStyles.backgroundColor,
      '--text-primary': themeStyles.headingColor,
      '--text-secondary': themeStyles.textColor,
      '--text-muted': themeStyles.textColor,
      '--border-card': borderHex,
      '--border-subtle': borderHex,
      '--border-input': borderHex
    };
    return Object.fromEntries(Object.entries(vars).filter(([, v]) => Boolean(v)));
  })();

  const accentButtonStyle = themeVars['--accent']
    ? { backgroundColor: themeVars['--accent'], color: '#FFFFFF' }
    : { background: 'linear-gradient(180deg, #F7BA35 0%, #E29315 50%, #C77502 100%)', color: '#FFFFFF', boxShadow: '0 8px 24px rgba(216,137,20,0.35)' };

  // Layout identity of the active theme — the catalog mirrors the storefront's structure
  const layoutStyle = themeStyles?.layoutStyle || 'haute_atelier';

  // Resolve store-specific products if in a store subdomain
  const localProducts = useMemo(() => {
    if (!cleanSubdomain) return globalProducts;
    try {
      const directKeys = [
        `gojulex_store_products_${cleanSubdomain}`,
        `gojulex_store_products_store_${cleanSubdomain}`,
        `gojulex_store_products_${matchedStore?.id}`
      ];
      for (const k of directKeys) {
        const raw = localStorage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      }
      const merchantProdsRaw = localStorage.getItem('gojulex_merchant_products');
      if (merchantProdsRaw) {
        const allByStore = JSON.parse(merchantProdsRaw);
        const directList = allByStore[cleanSubdomain] || allByStore[`store_${cleanSubdomain}`] || (matchedStore?.id && allByStore[matchedStore.id]);
        if (Array.isArray(directList) && directList.length > 0) return directList;
      }
      const initialFromData = INITIAL_PRODUCTS_BY_STORE[cleanSubdomain] || INITIAL_PRODUCTS_BY_STORE[`store_${cleanSubdomain}`] || (matchedStore?.id && INITIAL_PRODUCTS_BY_STORE[matchedStore.id]);
      if (Array.isArray(initialFromData) && initialFromData.length > 0) return initialFromData;
    } catch (e) {}
    return [];
  }, [cleanSubdomain, globalProducts, matchedStore]);

  // Live database catalog — stock reflects real orders (backend deducts on
  // checkout), so it takes priority over localStorage copies and mock data
  const [liveProducts, setLiveProducts] = useState([]);
  useEffect(() => {
    if (!cleanSubdomain) return undefined;
    let cancelled = false;
    const tenantId = matchedStore?.id || `store_${cleanSubdomain}`;
    api.products.getAll({ tenantId })
      .then(res => {
        if (!cancelled && res?.success && Array.isArray(res.data) && res.data.length > 0) {
          setLiveProducts(res.data);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [cleanSubdomain, matchedStore && matchedStore.id]);

  const products = cleanSubdomain && liveProducts.length > 0 ? liveProducts : localProducts;

  // Filter States initialized from URL params if available
  const [searchQuery, setSearchQuery] = useState(searchParams.get('search') || searchParams.get('q') || '');
  const [selectedCategory, setSelectedCategory] = useState(searchParams.get('cat') || searchParams.get('category') || '');
  const [selectedBrand, setSelectedBrand] = useState(searchParams.get('brand') || '');
  const [onlyDiscounted, setOnlyDiscounted] = useState(searchParams.get('discount') === 'true');
  const [priceRange, setPriceRange] = useState(200000); // ₹2,00,000 max
  const [sortBy, setSortBy] = useState('featured');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  // Sync URL search params
  useEffect(() => {
    const search = searchParams.get('search') || searchParams.get('q');
    if (search !== null) setSearchQuery(search);

    const cat = searchParams.get('cat') || searchParams.get('category');
    if (cat !== null) setSelectedCategory(cat);

    const br = searchParams.get('brand');
    if (br !== null) setSelectedBrand(br);

    const disc = searchParams.get('discount');
    if (disc === 'true') setOnlyDiscounted(true);
  }, [searchParams]);

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedCategory('');
    setSelectedBrand('');
    setOnlyDiscounted(false);
    setPriceRange(200000);
    setSortBy('featured');
    setSearchParams({});
  };

  // Filter and Sort Engine
  const filteredProducts = useMemo(() => {
    return products
      .filter((product) => {
        // Search query
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const matchesName = (product.name || '').toLowerCase().includes(q);
          const matchesBrand = (product.brand || '').toLowerCase().includes(q);
          const matchesCategory = (product.category || '').toLowerCase().includes(q);
          const matchesSku = (product.sku || '').toLowerCase().includes(q);
          if (!matchesName && !matchesBrand && !matchesCategory && !matchesSku) return false;
        }

        // Category filter
        if (selectedCategory && product.category !== selectedCategory) {
          return false;
        }

        // Brand filter
        if (selectedBrand && product.brand !== selectedBrand) {
          return false;
        }

        // Discount only filter
        if (onlyDiscounted && (!product.discountPercent || product.discountPercent <= 0)) {
          return false;
        }

        // Price range filter
        const { finalPrice } = calculateDiscount(product.price, product.discountPercent);
        if (finalPrice > priceRange) {
          return false;
        }

        return true;
      })
      .sort((a, b) => {
        const aPrice = calculateDiscount(a.price, a.discountPercent).finalPrice;
        const bPrice = calculateDiscount(b.price, b.discountPercent).finalPrice;

        if (sortBy === 'price-low') return aPrice - bPrice;
        if (sortBy === 'price-high') return bPrice - aPrice;
        if (sortBy === 'discount-high') return (b.discountPercent || 0) - (a.discountPercent || 0);
        if (sortBy === 'rating') return (b.rating || 0) - (a.rating || 0);
        if (sortBy === 'name') return (a.name || '').localeCompare(b.name || '');
        return 0;
      });
  }, [products, searchQuery, selectedCategory, selectedBrand, onlyDiscounted, priceRange, sortBy]);

  const hasActiveFilters = searchQuery || selectedCategory || selectedBrand || onlyDiscounted || priceRange < 200000;

  const storeCategories = useMemo(() => {
    if (cleanSubdomain) {
      const cats = Array.from(new Set(products.map(p => p.category).filter(Boolean)));
      return cats.length > 0 ? cats : [matchedStore?.categoryLabel || 'Fashion & Apparel'];
    }
    return categories;
  }, [cleanSubdomain, products, categories, matchedStore]);

  const storeBrands = useMemo(() => {
    if (cleanSubdomain) {
      // Single-brand stores (most merchants) have nothing to filter by brand —
      // return [] and FilterSidebar hides the section instead of showing the
      // store itself as its own only "brand".
      const brs = Array.from(new Set(products.map(p => p.brand).filter(Boolean)));
      return brs.length > 1 ? brs : [];
    }
    return brands;
  }, [cleanSubdomain, products, brands]);

  // ============================================================
  // BOTANICAL ATELIER CATALOG — the store's chosen template
  // owns every page: same greige canvas, Cormorant serif,
  // olive ink, filter pills and 4:5 curation cards as the
  // storefront home.
  // ============================================================
  if (themeStyles?.layoutStyle === 'botanical_atelier' && cleanSubdomain) {
    const visible = selectedCategory && selectedCategory !== ''
      ? products.filter(p => p.category === selectedCategory)
      : products;
    const searched = searchQuery
      ? visible.filter(p => String(p.name || '').toLowerCase().includes(searchQuery.toLowerCase()))
      : visible;
    return (
      <div className="min-h-screen jx-a11y" style={{ backgroundColor: BOTAN.bg, color: BOTAN.olive, fontFamily: BOTAN_SANS }}>
        <AmberFocusStyles />
        <StorefrontModeToggle accent={BOTAN.olive} />
        {/* Glass nav — same as the storefront home */}
        <header className="sticky top-0 z-40 border-b" style={{ backgroundColor: 'rgba(226,219,210,0.88)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)', borderColor: 'rgba(215,207,190,0.5)' }}>
          <div className="max-w-7xl mx-auto px-4 sm:px-8 h-20 flex items-center justify-between">
            <Link to={`/store/${cleanSubdomain}`} className="flex items-center gap-3 group">
              <span className="text-2xl font-light tracking-[0.2em]" style={{ fontFamily: BOTAN_SERIF, color: BOTAN.olive }}>
                {matchedStore?.name || 'Atelier'}
              </span>
            </Link>
            <div className="flex items-center gap-4">
              <Link to={`/store/${cleanSubdomain}`} className="border px-5 py-2 rounded-full text-xs uppercase tracking-widest transition-all" style={{ borderColor: BOTAN.olive, color: BOTAN.olive }} onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = BOTAN.olive; e.currentTarget.style.color = BOTAN.bg; }} onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = BOTAN.olive; }}>
                ← The Atelier
              </Link>
            </div>
          </div>
        </header>

        <section className="py-16 sm:py-24 px-4 sm:px-8 max-w-7xl mx-auto">
          <div className="flex flex-col md:flex-row md:items-end justify-between mb-12 gap-6">
            <div>
              <span className="text-xs uppercase tracking-[0.3em] font-semibold block mb-3" style={{ color: 'rgba(40,70,39,0.7)' }}>The Full Collection</span>
              <h1 className="text-4xl sm:text-6xl font-normal tracking-tight" style={{ fontFamily: BOTAN_SERIF, color: BOTAN.olive }}>Curated Botanical Works</h1>
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search the collection…"
              aria-label="Search the collection"
              className="w-full md:w-72 rounded-full px-5 py-3 text-xs focus:outline-none focus:ring-2 focus:ring-[#D88914]"
              style={{ backgroundColor: BOTAN.bgLight, border: `1px solid ${BOTAN.sand}`, color: BOTAN.olive }}
            />
          </div>

          <div className="flex flex-wrap gap-2 text-xs tracking-widest uppercase mb-12">
            <button type="button" onClick={() => setSelectedCategory('')} className={`px-4 py-2 rounded-full border transition-all cursor-pointer ${FOCUS_RING}`} style={selectedCategory === '' ? { backgroundColor: BOTAN.olive, color: BOTAN.bg, borderColor: BOTAN.olive } : { borderColor: 'rgba(40,70,39,0.4)', color: BOTAN.olive }}>All Editions</button>
            {storeCategories.filter(c => c && c !== 'Fashion & Apparel').map((c) => (
              <button type="button" key={c} onClick={() => setSelectedCategory(selectedCategory === c ? '' : c)} className={`px-4 py-2 rounded-full border transition-all cursor-pointer ${FOCUS_RING}`} style={selectedCategory === c ? { backgroundColor: BOTAN.olive, color: BOTAN.bg, borderColor: BOTAN.olive } : { borderColor: 'rgba(40,70,39,0.4)', color: BOTAN.olive }}>{c}</button>
            ))}
          </div>

          {searched.length === 0 ? (
            <p className="text-sm font-light py-16 text-center" style={{ color: 'rgba(40,70,39,0.7)' }}>No works match this edition yet — check back soon.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8 sm:gap-12">
              {searched.map((p) => (
                <Link key={p.id} to={`/store/${cleanSubdomain}/product/${p.id}`} className="group block">
                  <div className="relative aspect-[4/5] rounded-2xl overflow-hidden mb-4" style={{ backgroundColor: 'rgba(215,207,190,0.4)' }}>
                    <img src={(p.images && p.images[0]) || p.imageUrl || p.image} alt={p.name} className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105" />
                    {(p.tag || p.category) && (
                      <span className="absolute top-4 left-4 px-3 py-1 rounded-full text-[11px] tracking-wider uppercase backdrop-blur-sm" style={{ backgroundColor: 'rgba(226,219,210,0.9)', color: BOTAN.olive }}>{p.tag || p.category}</span>
                    )}
                    {p.discountPercent > 0 && (
                      <span className="absolute bottom-4 left-4 px-3 py-1 rounded-full text-[11px] tracking-wider uppercase" style={{ backgroundColor: BOTAN.olive, color: BOTAN.bg }}>{p.discountPercent}% OFF</span>
                    )}
                  </div>
                  <div className="flex justify-between items-baseline">
                    <h3 className="text-xl sm:text-2xl group-hover:underline" style={{ fontFamily: BOTAN_SERIF, color: BOTAN.olive }}>{p.name}</h3>
                    <span className="text-sm font-semibold" style={{ color: BOTAN.olive }}>
                      ₹{Number(p.sellingPriceINR || p.finalPrice || p.price || 0).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <p className="text-xs mt-1 font-light" style={{ color: 'rgba(40,70,39,0.7)' }}>{p.description || p.tagline || p.tag || ''}</p>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div
      className="jx-a11y max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8 min-h-screen"
      style={{ ...themeVars, backgroundColor: 'var(--bg-page)', color: 'var(--text-primary)', fontFamily: themeStyles?.bodyFont || undefined }}
    >
      <AmberFocusStyles />
      <StorefrontModeToggle accent="#D4A017" />
      {/* Header Banner */}
      <div className="pb-6 flex flex-col md:flex-row md:items-end justify-between gap-4 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
        <div>
          {cleanSubdomain && (
            <Link
              to={`/store/${cleanSubdomain}`}
              className="text-xs font-bold hover:underline flex items-center gap-1 mb-2"
              style={{ color: 'var(--accent)' }}
            >
              ← Back to {matchedStore?.name || 'Storefront'}
            </Link>
          )}

          {layoutStyle === 'editorial_zine' && (
            <>
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full shadow-md mb-2"
                style={{ backgroundColor: themeStyles.headingColor || '#141414', color: '#F5F2EC' }}>
                <span style={{ color: themeStyles.accentColor }}>✦</span>
                <span className="text-[11px] font-semibold uppercase tracking-[0.18em]">
                  {matchedStore?.name || 'Store'} — Shop All
                </span>
                <span style={{ color: themeStyles.accentColor }}>✦</span>
              </div>
              <h1
                className="text-4xl sm:text-5xl leading-[1.05] mt-2 uppercase"
                style={{ color: 'var(--text-primary)', fontFamily: themeStyles.headingFont || 'Fraunces', fontWeight: 450 }}
              >
                {cleanSubdomain ? `${matchedStore?.name} Catalog` : 'Artisan & Creator Catalog'}
              </h1>
            </>
          )}

          {layoutStyle === 'playful_pop' && (
            <>
              <span className="inline-block px-3.5 py-1 text-[11px] font-black uppercase tracking-widest text-black shadow-md rotate-[-2deg] mb-2"
                style={{ backgroundColor: themeStyles.accentColor || '#FFC700', borderRadius: '9999px' }}>
                ★ {matchedStore?.name || 'Store'} • Shop All
              </span>
              <h1
                className="text-3xl sm:text-5xl uppercase leading-[1.05] mt-1"
                style={{ color: 'var(--text-primary)', fontFamily: themeStyles.headingFont || 'Archivo Black' }}
              >
                {cleanSubdomain ? `${matchedStore?.name} Catalog` : 'Artisan & Creator Catalog'}
              </h1>
            </>
          )}

          {(layoutStyle === 'quiet_luxe' || layoutStyle === 'editorial_boutique') && (
            <>
              <div className="flex items-center gap-3 mb-1">
                <span className="w-10 h-px" style={{ backgroundColor: 'var(--accent)' }} />
                <span className="text-[11px] uppercase tracking-[0.3em] font-semibold" style={{ color: 'var(--accent)' }}>
                  {cleanSubdomain ? `${matchedStore?.name} • Shop All` : '0% Platform Fee D2C Showcase'}
                </span>
                <span className="w-10 h-px" style={{ backgroundColor: 'var(--accent)' }} />
              </div>
              <h1
                className={`text-3xl sm:text-5xl mt-1 ${layoutStyle === 'quiet_luxe' ? 'italic' : ''}`}
                style={{ color: 'var(--text-primary)', fontFamily: themeStyles?.headingFont || 'Playfair Display' }}
              >
                {cleanSubdomain ? `${matchedStore?.name} Catalog` : 'Artisan & Creator Catalog'}
              </h1>
            </>
          )}

          {(layoutStyle === 'haute_atelier' || layoutStyle === 'organic_artisan' || layoutStyle === 'modern_editorial' || layoutStyle === 'neo_tech') && (
            <>
              <span className="text-xs uppercase tracking-widest font-bold font-mono block" style={{ color: 'var(--accent)' }}>
                {cleanSubdomain ? `${matchedStore?.name || 'Store'} • 0% Platform Fee` : '0% Platform Fee D2C Showcase'}
              </span>
              <h1
                className="font-serif text-3xl sm:text-4xl font-bold mt-1"
                style={{ color: 'var(--text-primary)', fontFamily: themeStyles?.headingFont || 'Playfair Display' }}
              >
                {cleanSubdomain ? `${matchedStore?.name} Catalog` : 'Artisan & Creator Catalog'}
              </h1>
            </>
          )}

          <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
            {cleanSubdomain
              ? `Showing ${filteredProducts.length} authentic creation(s) directly from ${matchedStore?.name}`
              : `Showing ${filteredProducts.length} authentic handcrafted creations direct from verified independent makers`}
          </p>
        </div>

        {/* Sort Controls & Mobile Filter Trigger */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileFilterOpen(!mobileFilterOpen)}
            aria-expanded={mobileFilterOpen}
            aria-label="Open filters"
            className={`lg:hidden px-4 py-2 rounded-xl text-sm font-medium flex items-center gap-2 border cursor-pointer ${FOCUS_RING}`}
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
          >
            <SlidersHorizontal className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            Filters {hasActiveFilters && '•'}
          </button>

          <div
            className="flex items-center gap-2 border rounded-2xl px-3.5 py-2 text-xs shadow-2xs"
            style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-input)', color: 'var(--text-primary)' }}
          >
            <ArrowUpDown className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <span style={{ color: 'var(--text-muted)' }} className="hidden sm:inline">Sort:</span>
            <select
              aria-label="Sort products"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className={`bg-transparent font-semibold cursor-pointer rounded ${FOCUS_RING}`}
              style={{ color: 'var(--text-primary)' }}
            >
              <option value="featured" style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}>Featured & Curated</option>
              <option value="price-low" style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}>Price: Low to High (₹)</option>
              <option value="price-high" style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}>Price: High to Low (₹)</option>
              <option value="discount-high" style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}>Biggest Discount %</option>
              <option value="rating" style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}>Highest Maker Rating</option>
              <option value="name" style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}>Alphabetical (A-Z)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main Grid: Sidebar + Products */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
        {/* Desktop Sidebar */}
        <div className="hidden lg:block lg:col-span-1">
          <FilterSidebar
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            selectedCategory={selectedCategory}
            setSelectedCategory={setSelectedCategory}
            selectedBrand={selectedBrand}
            setSelectedBrand={setSelectedBrand}
            onlyDiscounted={onlyDiscounted}
            setOnlyDiscounted={setOnlyDiscounted}
            priceRange={priceRange}
            setPriceRange={setPriceRange}
            categories={storeCategories}
            brands={storeBrands}
            onReset={resetFilters}
          />
        </div>

        {/* Mobile Drawer Sidebar */}
        {mobileFilterOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-modal="true" aria-label="Filter catalog">
            <div
              className="fixed inset-0 bg-black/70 backdrop-blur-sm"
              aria-hidden="true"
              onClick={() => setMobileFilterOpen(false)}
            />
            <div
              className="relative ml-auto w-full max-w-xs h-full p-6 overflow-y-auto border-l space-y-6 shadow-2xl"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
            >
              <div className="flex items-center justify-between border-b pb-4" style={{ borderColor: 'var(--border-subtle)' }}>
                <h3 className="text-lg font-bold" style={{ ...DISPLAY_FONT, color: 'var(--text-primary)' }}>Filter Catalog</h3>
                <button
                  type="button"
                  onClick={() => setMobileFilterOpen(false)}
                  aria-label="Close filters"
                  className={`p-2 rounded-lg cursor-pointer ${FOCUS_RING}`}
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <FilterSidebar
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                selectedCategory={selectedCategory}
                setSelectedCategory={setSelectedCategory}
                selectedBrand={selectedBrand}
                setSelectedBrand={setSelectedBrand}
                onlyDiscounted={onlyDiscounted}
                setOnlyDiscounted={setOnlyDiscounted}
                priceRange={priceRange}
                setPriceRange={setPriceRange}
                categories={storeCategories}
                brands={storeBrands}
                onReset={resetFilters}
              />

              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                className={`w-full py-3 rounded-full font-bold text-xs shadow-md cursor-pointer ${FOCUS_RING}`}
                style={accentButtonStyle}
              >
                Apply Filters ({filteredProducts.length})
              </button>
            </div>
          </div>
        )}

        {/* Product Cards Grid */}
        <div className="lg:col-span-3 space-y-6">
          {filteredProducts.length === 0 ? (
            <div
              className="p-16 rounded-3xl text-center border space-y-4 shadow-xs"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-card)' }}
            >
              <Store className="w-12 h-12 mx-auto" style={{ color: 'var(--text-muted)' }} />
              <h3 className="text-xl font-bold" style={{ ...DISPLAY_FONT, color: 'var(--text-primary)' }}>No Creations Found</h3>
              <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
                No items match your active filters. Try expanding your search criteria or reset filters.
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className={`px-6 py-2.5 rounded-full font-bold text-xs shadow-xs cursor-pointer ${FOCUS_RING}`}
                style={accentButtonStyle}
              >
                Reset All Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6">
              {filteredProducts.map((product, idx) => (
                <div
                  key={product.id}
                  className={`transition duration-300 overflow-hidden ${
                    layoutStyle === 'playful_pop'
                      ? 'rounded-[1.75rem] border-2 border-black hover:-rotate-1 hover:-translate-y-1 shadow-sm'
                      : layoutStyle === 'editorial_zine'
                      ? 'rounded-xl p-2'
                      : layoutStyle === 'quiet_luxe'
                      ? 'rounded-sm border hover:shadow-lg'
                      : layoutStyle === 'editorial_boutique'
                      ? 'rounded-none border hover:shadow-lg'
                      : ''
                  }`}
                  style={layoutStyle === 'editorial_zine'
                    ? { backgroundColor: ['#F0EBE2', '#DCE5D2', '#EFE3D9', '#E8E4DB'][idx % 4] }
                    : layoutStyle === 'quiet_luxe' || layoutStyle === 'editorial_boutique'
                    ? { borderColor: themeStyles?.cardBorder?.match(/#[0-9a-f]{3,8}/i)?.[0] || '#E3D9CA' }
                    : {}}
                >
                  <WatchCard product={product} storeSubdomain={cleanSubdomain || undefined} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
