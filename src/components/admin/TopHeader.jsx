import React, { useState } from 'react';
import {
  Search,
  ChevronDown,
  Bell,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Store,
  KeyRound,
  LogOut,
  Zap,
  Check,
  Eye
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useMerchantAdmin } from '../../context/MerchantAdminContext';
import { useAuth } from '../../context/AuthContext';
import { ThemeSwitcher } from '../common/ThemeSwitcher';

export const TopHeader = ({ onToggleMobileNav, sidebarHidden, onToggleSidebar, searchQuery, setSearchQuery }) => {
  const { demoStores, currentStore, switchStore, showToast } = useMerchantAdmin();
  const { currentUser, logout, isSuperAdmin, impersonatedTenant, stopImpersonation } = useAuth();
  const [storeDropdownOpen, setStoreDropdownOpen] = useState(false);
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const navigate = useNavigate();

  const cleanSubdomain = (currentStore?.subdomain || '')
    .toLowerCase()
    .replace(/\.gojulex\.com$/, '')
    .replace(/\.go\.julex\.shop$/, '');
  const liveStoreUrl = `/store/${cleanSubdomain}`;
  const ownerDisplayName = currentUser?.name || currentStore?.ownerName || 'Store Owner';
  const ownerDisplayEmail = currentUser?.email || currentStore?.ownerEmail || '';
  const ownerDisplayAvatar = currentStore?.ownerAvatar || currentUser?.avatar || null;
  const ownerInitials = (ownerDisplayName || 'S')
    .split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  return (
    <header
      className="h-14 shrink-0 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-4 select-none z-10 transition-colors duration-200"
      style={{ backgroundColor: 'var(--bg-nav)', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}
    >
      {/* Left: Sidebar Toggle & Store Name */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          onClick={onToggleSidebar}
          className="hidden lg:flex w-8 h-8 items-center justify-center rounded-lg transition cursor-pointer hover:opacity-80"
          style={{ color: 'var(--text-secondary)' }}
          title={sidebarHidden ? 'Show sidebar' : 'Hide sidebar'}
          aria-label={sidebarHidden ? 'Show sidebar' : 'Hide sidebar'}
        >
          {sidebarHidden ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>

        <button
          onClick={onToggleMobileNav}
          className="lg:hidden w-8 h-8 flex items-center justify-center rounded-lg transition cursor-pointer"
          style={{ color: 'var(--text-primary)' }}
          aria-label="Open menu"
        >
          <Menu className="w-4 h-4" />
        </button>

        <div className="relative flex items-center gap-2 min-w-0">
          <button
            onClick={() => isSuperAdmin && setStoreDropdownOpen(!storeDropdownOpen)}
            className={`flex items-center gap-2 px-2.5 py-1 rounded-lg transition text-left ${isSuperAdmin ? 'cursor-pointer hover:opacity-85' : 'cursor-default'}`}
            style={{ backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)' }}
            title={isSuperAdmin ? 'Switch between stores (Super Admin)' : currentStore.name}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
            <span className="font-medium text-xs truncate max-w-[160px] sm:max-w-[220px]" style={{ color: 'var(--text-primary)' }}>
              {currentStore.name}
            </span>
            {isSuperAdmin && (
              <ChevronDown className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            )}
          </button>

          {impersonatedTenant && (
            <button
              onClick={() => {
                stopImpersonation();
                navigate('/super-admin/overview');
              }}
              className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-700 border border-amber-500/30 text-[11px] font-medium flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Zap className="w-3 h-3" />
              <span>Exit Impersonation</span>
            </button>
          )}

          {isSuperAdmin && storeDropdownOpen && (
            <div
              className="absolute left-0 top-full mt-2 w-68 rounded-xl shadow-lg p-1.5 z-50 animate-fade-in space-y-0.5"
              style={{ backgroundColor: 'var(--bg-dropdown)', border: '1px solid var(--border-card)' }}
            >
              <div className="px-2.5 py-1.5 text-[10px] uppercase tracking-wider font-semibold" style={{ color: 'var(--text-muted)' }}>
                Managed Stores ({demoStores.length})
              </div>
              <div className="max-h-64 overflow-y-auto space-y-0.5">
                {demoStores.map((store) => {
                  const isSelected = store.id === currentStore.id;
                  return (
                    <button
                      key={store.id}
                      onClick={() => {
                        switchStore(store.id);
                        setStoreDropdownOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg transition text-left cursor-pointer"
                      style={isSelected ? { backgroundColor: 'var(--bg-subtle)' } : {}}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Store className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                        <div className="min-w-0">
                          <p className="font-medium text-xs truncate" style={{ color: 'var(--text-primary)' }}>
                            {store.name}
                          </p>
                          <p className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                            {store.categoryLabel}
                          </p>
                        </div>
                      </div>
                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Center: Compact Search */}
      <div className="hidden md:flex flex-1 max-w-sm relative">
        <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--text-muted)' }} />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search orders, products, customers..."
          className="w-full h-8 pl-8.5 pr-3 rounded-lg text-xs transition focus:outline-none"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-primary)',
            paddingLeft: '2rem'
          }}
        />
      </div>

      {/* Right: Utilities & Profile */}
      <div className="flex items-center gap-1.5 shrink-0">
        <ThemeSwitcher className="w-8 h-8 rounded-lg" />

        <button
          onClick={() => showToast('All orders and storefront webhooks are operating normally', 'info')}
          className="w-8 h-8 rounded-lg transition relative cursor-pointer flex items-center justify-center hover:opacity-80"
          style={{ color: 'var(--text-secondary)' }}
          aria-label="Notifications"
        >
          <Bell className="w-4 h-4" />
          <span className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full" style={{ backgroundColor: 'var(--accent-light)' }} />
        </button>

        {/* Profile Dropdown */}
        <div className="relative pl-1">
          <button
            onClick={() => setProfileDropdownOpen(!profileDropdownOpen)}
            className="flex items-center gap-2 h-8 pl-1 pr-2 rounded-lg transition cursor-pointer hover:opacity-90"
            style={{ backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)' }}
          >
            {ownerDisplayAvatar ? (
              <img
                src={ownerDisplayAvatar}
                alt={ownerDisplayName}
                className="w-6 h-6 rounded-md object-cover"
              />
            ) : (
              <div
                className="w-6 h-6 rounded-md flex items-center justify-center text-[10px] font-semibold shrink-0"
                style={{ backgroundColor: 'rgba(212,160,23,0.14)', color: 'var(--accent)' }}
              >
                {ownerInitials}
              </div>
            )}
            <span className="hidden lg:inline font-medium text-xs max-w-[130px] truncate" style={{ color: 'var(--text-primary)' }}>
              {ownerDisplayName}
            </span>
            <ChevronDown className="w-3 h-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
          </button>

          {profileDropdownOpen && (
            <div
              className="absolute right-0 top-full mt-2 w-52 rounded-xl shadow-lg p-1.5 z-50 animate-fade-in space-y-0.5 text-xs"
              style={{ backgroundColor: 'var(--bg-dropdown)', border: '1px solid var(--border-card)', color: 'var(--text-primary)' }}
            >
              <div className="px-2.5 py-2 border-b mb-1" style={{ borderColor: 'var(--border-subtle)' }}>
                <p className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{ownerDisplayName}</p>
                <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>{ownerDisplayEmail}</p>
              </div>

              <Link
                to={liveStoreUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setProfileDropdownOpen(false)}
                className="flex items-center gap-2 px-2.5 py-2 rounded-lg transition hover:opacity-80"
                style={{ color: 'var(--text-primary)' }}
              >
                <Eye className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} /> View Storefront
              </Link>

              <Link
                to="/admin/settings"
                onClick={() => setProfileDropdownOpen(false)}
                className="flex items-center gap-2 px-2.5 py-2 rounded-lg transition hover:opacity-80"
                style={{ color: 'var(--text-primary)' }}
              >
                <KeyRound className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} /> Store Settings
              </Link>

              {impersonatedTenant && (
                <button
                  onClick={() => {
                    setProfileDropdownOpen(false);
                    stopImpersonation();
                    navigate('/super-admin');
                  }}
                  className="w-full text-left flex items-center gap-2 px-2.5 py-2 rounded-lg text-amber-700 font-medium text-xs cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5" /> Return to Super Admin
                </button>
              )}

              <div className="pt-1 mt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                <button
                  onClick={() => {
                    setProfileDropdownOpen(false);
                    logout();
                    window.location.href = '/';
                  }}
                  className="w-full text-left flex items-center gap-2 px-2.5 py-2 rounded-lg text-rose-600 hover:bg-rose-500/10 transition cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" /> Sign out
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
