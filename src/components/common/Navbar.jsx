import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { ThemeSwitcher } from './ThemeSwitcher';
import { FOCUS_RING } from './amberUi';
import {
  ShoppingBag,
  Heart,
  User,
  Shield,
  Menu,
  X,
  Search,
  LogIn,
  LogOut,
  Layers,
  Store,
  Percent,
  Clock,
  Sparkles,
  Zap
} from 'lucide-react';

export const Navbar = () => {
  const { currentUser, logoutUser, isAuthenticated } = useAuth();
  const { getCartCount, wishlist } = useCart();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const navigate = useNavigate();
  const location = useLocation();

  const handleSearch = (e) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      const host = window.location.hostname.toLowerCase();
      const isStoreHost = host.endsWith('.go.julex.shop') && host !== 'go.julex.shop';
      if (isStoreHost) {
        navigate(`/catalog?search=${encodeURIComponent(searchQuery.trim())}`);
      } else {
        navigate('/');
      }
      setMobileMenuOpen(false);
    }
  };

  const isCurrentPath = (path) => location.pathname === path;

  return (
    <header className="sticky top-0 z-50 backdrop-blur-xl transition-all duration-300 shadow-[0_10px_30px_-18px_rgba(216,137,20,0.35)]" style={{ backgroundColor: 'var(--bg-nav)', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}>
      {/* 0% Platform Fee Announcement Banner */}
      <div className="py-1.5 px-4 text-center font-medium text-[11px]" style={{ background: 'linear-gradient(90deg, #F7BA35 0%, #E29315 55%, #D88914 100%)', color: '#1F1608' }}>
        <div className="max-w-7xl mx-auto flex items-center justify-center gap-2">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold text-[11px] uppercase tracking-wider" style={{ backgroundColor: 'rgba(31,22,8,0.14)', color: '#1F1608' }}>
            <Percent className="w-2.5 h-2.5" /> 0% Platform Fee
          </span>
          <span className="hidden sm:inline">Merchants keep 100% of revenue. Flat predictable SaaS subscriptions.</span>
          <Link to="/plans" className={`font-bold underline ml-1 hover:opacity-80 rounded ${FOCUS_RING}`} style={{ color: '#1F1608' }}>
            View 6-Mo & 1-Yr Plans →
          </Link>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-20 gap-4">
          {/* Brand Logo */}
          <Link to="/" aria-label="Go Julex home" className={`flex items-center gap-3 group shrink-0 rounded-xl ${FOCUS_RING}`}>
            <div className="flex flex-col">
              <div className="flex items-center gap-1.5">
                <img src="/images/go-julex-logo.png" alt="Go Julex" className="h-12 w-auto" />
                <span className="px-1.5 py-0.5 rounded-full text-[11px] font-bold" style={{ backgroundColor: 'rgba(216,137,20,0.14)', color: 'var(--accent)', border: '1px solid rgba(216,137,20,0.32)' }}>
                  0% FEE
                </span>
              </div>
              <span className="text-[11px] tracking-widest uppercase font-bold" style={{ color: 'var(--accent)' }}>
                D2C Commerce Cloud
              </span>
            </div>
          </Link>

          {/* Desktop Navigation Links */}
          <nav className="hidden lg:flex items-center gap-5 text-sm" aria-label="Primary">
            <Link
              to="/"
              className={`transition-colors rounded-md px-1 ${FOCUS_RING} ${isCurrentPath('/') ? 'font-bold' : ''}`}
              aria-current={isCurrentPath('/') ? 'page' : undefined}
              style={{ color: isCurrentPath('/') ? 'var(--accent)' : 'var(--text-secondary)' }}
            >
              Home
            </Link>
            <Link
              to="/plans"
              className={`transition-colors flex items-center gap-1.5 rounded-md px-1 ${FOCUS_RING} ${isCurrentPath('/plans') || isCurrentPath('/pricing') ? 'font-bold' : ''}`}
              aria-current={isCurrentPath('/plans') || isCurrentPath('/pricing') ? 'page' : undefined}
              style={{ color: isCurrentPath('/plans') ? 'var(--accent)' : 'var(--text-secondary)' }}
            >
              <Zap className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} /> 0% Fee SaaS Plans
            </Link>
          </nav>

          {/* Search Bar */}
          <form onSubmit={handleSearch} role="search" className="hidden md:flex items-center relative min-w-[200px] lg:min-w-[260px]">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search artisan goods, brands..."
              aria-label="Search"
              className="w-full pl-9 pr-4 py-2 text-xs rounded-2xl transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D88914]"
              style={{ backgroundColor: 'var(--bg-input)', border: '1px solid var(--border-input)', color: 'var(--text-primary)' }}
            />
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
          </form>

          {/* Right Action Icons */}
          <div className="flex items-center gap-2 sm:gap-3">
            <ThemeSwitcher />

            {/* Wishlist */}
            <Link
              to="/wishlist"
              className={`p-2.5 rounded-2xl relative transition cursor-pointer hover:-translate-y-0.5 ${FOCUS_RING}`}
              style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-card)', color: 'var(--accent)' }}
              title="Saved Items"
              aria-label={`Saved items${wishlist.length > 0 ? `, ${wishlist.length}` : ''}`}
            >
              <Heart className="w-4 h-4" />
              {wishlist.length > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-bold flex items-center justify-center" style={{ backgroundColor: 'var(--accent)', color: '#FFFFFF' }} aria-hidden="true">
                  {wishlist.length}
                </span>
              )}
            </Link>

            {/* Cart */}
            <Link
              to="/cart"
              className={`p-2.5 rounded-2xl relative transition cursor-pointer hover:-translate-y-0.5 ${FOCUS_RING}`}
              style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-card)', color: 'var(--accent)' }}
              title="Shopping Cart"
              aria-label={`Shopping cart${getCartCount() > 0 ? `, ${getCartCount()} items` : ''}`}
            >
              <ShoppingBag className="w-4 h-4" />
              {getCartCount() > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-bold flex items-center justify-center" style={{ backgroundColor: 'var(--accent)', color: '#FFFFFF' }} aria-hidden="true">
                  {getCartCount()}
                </span>
              )}
            </Link>

            {/* Auth — platform accounts are merchants/super admins only */}
            {isAuthenticated ? (
              <div className="flex items-center gap-2">
                <Link
                  to="/admin"
                  className={`hidden sm:flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-2xl text-xs font-semibold ${FOCUS_RING}`}
                  title="Merchant Console"
                  style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-card)', color: 'var(--text-primary)' }}
                >
                  <div className="w-6 h-6 rounded-lg flex items-center justify-center font-bold text-[11px]" style={{ backgroundColor: 'var(--accent)', color: '#FFFFFF' }}>
                    {currentUser.name?.charAt(0) || 'U'}
                  </div>
                  <span className="max-w-[90px] truncate">{currentUser.name}</span>
                </Link>
                <button
                  onClick={logoutUser}
                  className={`p-2.5 rounded-2xl transition cursor-pointer ${FOCUS_RING}`}
                  style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-card)', color: 'var(--accent)' }}
                  title="Sign Out"
                  aria-label="Sign out"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <Link
                to="/"
                className={`lp-gold-btn px-4 py-2 rounded-full font-bold text-xs flex items-center gap-1.5 text-white ${FOCUS_RING}`}
                title="Merchant Sign In"
              >
                <LogIn className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Sign In</span>
              </Link>
            )}

            {/* Mobile Hamburger */}
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className={`lg:hidden p-2.5 rounded-2xl transition cursor-pointer ${FOCUS_RING}`}
              style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-card)', color: 'var(--text-primary)' }}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t px-5 py-6 space-y-5 animate-fade-in" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
          <form onSubmit={handleSearch} role="search" className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search artisan goods, brands..."
              aria-label="Search"
              className="w-full pl-10 pr-4 py-2.5 text-xs rounded-xl transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D88914]"
              style={{ backgroundColor: 'var(--bg-input)', border: '1px solid var(--border-input)', color: 'var(--text-primary)' }}
            />
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
          </form>

          <nav aria-label="Mobile" className="flex flex-col gap-3 text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
            <Link to="/" onClick={() => setMobileMenuOpen(false)} className={`py-2 px-3 rounded-xl transition ${FOCUS_RING}`}>
              Home
            </Link>
            <Link to="/plans" onClick={() => setMobileMenuOpen(false)} className={`py-2 px-3 rounded-xl transition flex items-center gap-2 ${FOCUS_RING}`} style={{ color: 'var(--accent)' }}>
              <Zap className="w-4 h-4" /> 0% Fee SaaS Plans
            </Link>
          </nav>
        </div>
      )}
    </header>
  );
};
