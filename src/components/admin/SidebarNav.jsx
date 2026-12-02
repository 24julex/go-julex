import React, { useState } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import {
  Home,
  ShoppingBag,
  Layers,
  Users,
  Tag,
  BarChart3,
  Globe,
  Settings,
  Zap,
  ChevronDown,
  ChevronRight,
  Palette,
  Link as LinkIcon,
  FileText,
  Eye,
  ExternalLink,
  CreditCard
} from 'lucide-react';
import { useMerchantAdmin } from '../../context/MerchantAdminContext';
import { useAuth } from '../../context/AuthContext';

export const SidebarNav = ({ onCloseMobile }) => {
  const { currentStore, kpis } = useMerchantAdmin();
  const { isSuperAdmin } = useAuth();
  const location = useLocation();

  const isOnlineStoreActive =
    location.pathname.includes('/channels/online-store') ||
    location.pathname.includes('/channels/themes') ||
    location.pathname.includes('/channels/domains');
  const [onlineStoreExpanded, setOnlineStoreExpanded] = useState(true);

  const navItems = [
    { name: 'Home', path: '/admin/dashboard', icon: Home },
    {
      name: 'Orders',
      path: '/admin/orders',
      icon: ShoppingBag,
      badge: kpis.unfulfilledOrdersCount > 0 ? kpis.unfulfilledOrdersCount : null,
    },
    {
      name: 'Products',
      path: '/admin/products',
      icon: Layers,
      badge: kpis.lowStockItemsCount > 0 ? `${kpis.lowStockItemsCount} low` : null,
    },
    { name: 'Customers', path: '/admin/customers', icon: Users },
    { name: 'Discounts', path: '/admin/discounts', icon: Tag },
    { name: 'Analytics', path: '/admin/analytics', icon: BarChart3 },
    { name: 'Billing', path: '/admin/billing', icon: CreditCard }
  ];

  const liveSlug = (currentStore?.subdomain || '')
    .toLowerCase()
    .replace(/\.gojulex\.com$/, '')
    .replace(/\.go\.julex\.shop$/, '');

  return (
    <aside className="w-full h-full flex flex-col justify-between select-none overflow-hidden bg-transparent">
      {/* Brand Header */}
      <div
        className="h-14 px-4 shrink-0 flex items-center justify-between border-b"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <Link to="/admin" onClick={onCloseMobile} className="flex items-center gap-2 group">
          <img
            src="/images/go-julex-logo.png"
            alt="Go Julex"
            className="h-7 w-auto object-contain transition-opacity group-hover:opacity-85"
          />
        </Link>
        <span
          className="px-2 py-0.5 rounded-full text-[10px] font-semibold tracking-wide"
          style={{ backgroundColor: 'rgba(196, 136, 20, 0.10)', color: 'var(--accent)' }}
        >
          0% fee
        </span>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5 scrollbar-thin">
        <div className="space-y-0.5">
          <div className="sb-label px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em]">
            Workspace
          </div>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isHomeAlias = item.path === '/admin/dashboard' && location.pathname === '/admin';
            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={onCloseMobile}
                className={({ isActive }) =>
                  `flex items-center justify-between px-2.5 py-2 rounded-lg text-[13px] transition ${
                    isActive || isHomeAlias ? 'sb-item-active font-medium' : 'sb-item font-normal'
                  }`
                }
              >
                <div className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.name}</span>
                </div>
                {item.badge && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#D4A017]/15 text-[#E8BE4B]">
                    {item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </div>

        <div className="space-y-0.5">
          <div className="sb-label px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em]">
            Storefront
          </div>

          <div>
            <button
              type="button"
              onClick={() => setOnlineStoreExpanded(!onlineStoreExpanded)}
              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg cursor-pointer text-[13px] transition ${
                isOnlineStoreActive ? 'sb-item-active font-medium' : 'sb-item font-normal'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Globe className="w-4 h-4 shrink-0" />
                <span>Online Store</span>
              </div>
              {onlineStoreExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 opacity-60" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 opacity-60" />
              )}
            </button>

            {onlineStoreExpanded && (
              <div
                className="pl-3 mt-0.5 space-y-0.5 ml-3.5 border-l"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <NavLink
                  to="/admin/channels/online-store/themes"
                  onClick={onCloseMobile}
                  className={({ isActive }) =>
                    `flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs transition ${
                      isActive ? 'sb-item-active font-medium' : 'sb-item font-normal'
                    }`
                  }
                >
                  <Palette className="w-3.5 h-3.5 shrink-0" />
                  <span>Themes</span>
                </NavLink>

                <NavLink
                  to="/admin/channels/online-store/domains"
                  onClick={onCloseMobile}
                  className={({ isActive }) =>
                    `flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs transition ${
                      isActive ? 'sb-item-active font-medium' : 'sb-item font-normal'
                    }`
                  }
                >
                  <LinkIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>Domains</span>
                </NavLink>

                <a
                  href={`/store/${liveSlug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sb-item flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition"
                >
                  <div className="flex items-center gap-2">
                    <Eye className="w-3.5 h-3.5 shrink-0" />
                    <span>View Store</span>
                  </div>
                  <ExternalLink className="w-3 h-3 opacity-50" />
                </a>
              </div>
            )}
          </div>

          <NavLink
            to="/admin/settings/invoices"
            onClick={onCloseMobile}
            className={({ isActive }) =>
              `flex items-center justify-between px-2.5 py-2 rounded-lg text-[13px] transition ${
                isActive ? 'sb-item-active font-medium' : 'sb-item font-normal'
              }`
            }
          >
            <div className="flex items-center gap-2.5">
              <FileText className="w-4 h-4 shrink-0" />
              <span>Invoices</span>
            </div>
            <span className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>GST</span>
          </NavLink>

          <NavLink
            to="/admin/settings"
            onClick={onCloseMobile}
            className={({ isActive }) =>
              `flex items-center justify-between px-2.5 py-2 rounded-lg text-[13px] transition ${
                isActive ? 'sb-item-active font-medium' : 'sb-item font-normal'
              }`
            }
          >
            <div className="flex items-center gap-2.5">
              <Settings className="w-4 h-4 shrink-0" />
              <span>Settings</span>
            </div>
          </NavLink>
        </div>
      </nav>

      {/* Super Admin Switch */}
      {isSuperAdmin && (
        <div className="p-3 mt-auto shrink-0 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          <Link
            to="/super-admin/overview"
            onClick={onCloseMobile}
            className="sb-item flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium"
          >
            <span className="flex items-center gap-2">
              <Zap className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              <span>Super Admin</span>
            </span>
            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Portal</span>
          </Link>
        </div>
      )}
    </aside>
  );
};
