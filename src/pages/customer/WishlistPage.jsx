import React from 'react';
import { Link } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { WatchCard } from '../../components/customer/WatchCard';
import { Heart, ArrowRight, ShoppingBag } from 'lucide-react';
import { DISPLAY_FONT, FOCUS_RING, GLASS_CARD } from '../../components/common/amberUi';

export const WishlistPage = () => {
  const { wishlist } = useCart();

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="pb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4" style={{ borderBottom: '1px solid var(--border-card)' }}>
        <div>
          <span className="text-xs uppercase tracking-widest font-bold" style={{ color: 'var(--accent)' }}>
            Personal Curation
          </span>
          <h1 className="text-3xl font-black mt-1" style={{ ...DISPLAY_FONT, color: 'var(--text-primary)' }}>
            Saved Items ({wishlist.length})
          </h1>
          <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
            Keep track of the pieces you are considering adding to your bag.
          </p>
        </div>

        <Link
          to="/catalog"
          className={`inline-flex items-center gap-2 text-xs font-semibold rounded-lg px-1 transition hover:opacity-80 ${FOCUS_RING}`}
          style={{ color: 'var(--accent)' }}
        >
          <ShoppingBag className="w-4 h-4" aria-hidden="true" /> Browse the catalog <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>

      {wishlist.length === 0 ? (
        <div className="p-12 sm:p-16 rounded-3xl text-center space-y-4" style={GLASS_CARD}>
          <div className="w-16 h-16 rounded-full mx-auto flex items-center justify-center" style={{ backgroundColor: 'rgba(216,137,20,0.12)', border: '1px solid rgba(216,137,20,0.32)' }}>
            <Heart className="w-8 h-8" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          </div>
          <h2 className="text-xl font-bold" style={{ ...DISPLAY_FONT, color: 'var(--text-primary)' }}>Your wishlist is empty</h2>
          <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
            Tap the heart on any product to build your personal shortlist.
          </p>
          <div className="pt-2">
            <Link
              to="/catalog"
              className={`lp-gold-btn inline-flex items-center gap-2 px-6 py-3 rounded-full text-white font-bold text-xs ${FOCUS_RING}`}
            >
              Explore the catalog <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {wishlist.map((watch) => (
            <WatchCard key={watch.id} product={watch} />
          ))}
        </div>
      )}
    </div>
  );
};
