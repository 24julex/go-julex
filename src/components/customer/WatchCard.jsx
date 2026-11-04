import React from 'react';
import { Link } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { formatCurrency, calculateDiscount } from '../../utils/formatters';
import { Heart, ShoppingBag } from 'lucide-react';
import { FOCUS_RING } from '../common/amberUi';

export const WatchCard = ({ product, storeSubdomain }) => {
  const { addToCart, toggleWishlist, isInWishlist, showToast } = useCart();
  const { finalPrice } = calculateDiscount(product.price, product.discountPercent);
  const isFavorited = isInWishlist(product.id);
  const isOutOfStock = (Number(product.stockQuantity ?? product.stock ?? 0) <= 0) || product.status === 'No' || product.status === false || product.available === false;

  // Live-database products don't carry a subdomain, so the catalog page passes
  // one explicitly — the detail view must stay inside the merchant's store.
  const storeSlug = String(storeSubdomain || product.storeSubdomain || '').toLowerCase().replace(/\.gojulex\.com$/, '');
  const detailUrl = storeSlug ? `/store/${storeSlug}/product/${product.id}` : `/product/${product.id}`;

  const handleAddToCart = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (isOutOfStock) return;
    addToCart(product, 1);
    showToast(`Added "${product.name}" to cart!`);
  };

  const handleWishlistToggle = (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleWishlist(product);
    showToast(isFavorited ? `Removed from wishlist.` : `Saved to wishlist!`);
  };

  return (
    <Link
      to={detailUrl}
      className={`group rounded-2xl border p-4 transition-all duration-300 flex flex-col justify-between hover:shadow-xl hover:-translate-y-0.5 relative cursor-pointer ${FOCUS_RING}`}
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-card)',
        color: 'var(--text-primary)',
        boxShadow: 'var(--shadow-card)'
      }}
    >
      <div>
        {/* Thumbnail & Badges */}
        <div className="relative aspect-square rounded-xl overflow-hidden mb-3.5 border" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}>
          <img
            src={product.images?.[0] || product.imageUrl || 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=600&q=80'}
            alt={product.name}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
          />

          {/* Discount & 0% Fee Badges */}
          <div className="absolute top-2.5 left-2.5 flex flex-col gap-1.5">
            {product.discountPercent > 0 && (
              <span
                className="px-2 py-0.5 rounded-md text-[11px] font-bold shadow-md font-mono"
                style={{ backgroundColor: 'var(--accent)', color: '#FFFFFF' }}
              >
                {product.discountPercent}% OFF
              </span>
            )}
            {product.isNewArrival && (
              <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-600 text-white shadow-md">
                New
              </span>
            )}
          </div>

          {/* Wishlist Button */}
          <button
            type="button"
            onClick={handleWishlistToggle}
            className={`absolute top-2.5 right-2.5 p-2.5 rounded-xl backdrop-blur-md transition cursor-pointer ${FOCUS_RING}`}
            style={isFavorited ? { backgroundColor: '#E11D48', color: '#FFF' } : { backgroundColor: 'rgba(0,0,0,0.5)', color: '#FFF' }}
            title={isFavorited ? 'Remove Wishlist' : 'Add to Wishlist'}
            aria-label={isFavorited ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
            aria-pressed={isFavorited}
          >
            <Heart className={`w-3.5 h-3.5 ${isFavorited ? 'fill-current' : ''}`} aria-hidden="true" />
          </button>
        </div>

        {/* Brand & Category */}
        <div className="space-y-1 mb-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-bold uppercase tracking-widest truncate max-w-[140px]" style={{ color: 'var(--accent)' }}>
              {product.brand}
            </span>
            <span className="truncate max-w-[110px]" style={{ color: 'var(--text-muted)' }}>
              {product.category}
            </span>
          </div>

          {/* Product Title */}
          <span
            className="font-sans font-semibold text-xs transition-colors line-clamp-2 block"
            style={{ color: 'var(--text-primary)' }}
            title={product.name}
          >
            {product.name}
          </span>
        </div>
      </div>

      {/* Price & Add to Cart Footer */}
      <div className="pt-3 border-t flex items-end justify-between gap-2" style={{ borderColor: 'var(--border-subtle)' }}>
        <div>
          <div className="flex items-baseline gap-1.5">
            <span className="font-mono text-sm sm:text-base font-bold" style={{ color: 'var(--accent)' }}>
              {formatCurrency(finalPrice)}
            </span>
            {product.discountPercent > 0 && (
              <span className="font-mono text-[11px] line-through" style={{ color: 'var(--text-muted)' }}>
                {formatCurrency(product.price)}
              </span>
            )}
          </div>
          <span className="text-[11px] text-emerald-600 font-bold block">
            0% Platform Markup
          </span>
        </div>

        <button
          type="button"
          onClick={handleAddToCart}
          disabled={isOutOfStock}
          className={`p-2.5 rounded-xl font-bold text-xs transition flex items-center gap-1 ${FOCUS_RING} ${
            isOutOfStock ? 'opacity-50 cursor-not-allowed' : 'lp-gold-btn text-white cursor-pointer active:scale-95'
          }`}
          style={isOutOfStock ? { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' } : undefined}
          title={isOutOfStock ? 'Sold Out' : 'Add to Cart'}
          aria-label={isOutOfStock ? `${product.name} is sold out` : `Add ${product.name} to cart`}
        >
          <ShoppingBag className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </Link>
  );
};
