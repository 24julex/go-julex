import React, { useState, useEffect } from 'react';
import {
  ShoppingBag,
  Globe,
  MessageSquare,
  Instagram,
  CheckCircle2,
  Send,
  ExternalLink,
  ArrowRight,
  ArrowUpRight,
  Plus
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useMerchantAdmin } from '../../context/MerchantAdminContext';
import { api } from '@/services/api';
import { PlansGateModal } from '@/components/common/PlansGateModal';
import { WelcomeStoreCard } from '@/components/admin/WelcomeStoreCard';
import { useAuth } from '../../context/AuthContext';
import { OrderDetailModal } from '../../components/admin/orders/OrderDetailModal';
import { InvoiceTemplate } from '../../components/admin/orders/InvoiceTemplate';
import { EditSalesChannelModal } from '../../components/admin/channels/EditSalesChannelModal';

export const AdminDashboard = () => {
  const [storeAuth, setStoreAuth] = useState(null);
  const [plansOpen, setPlansOpen] = useState(false);
  const navigate = useNavigate();

  // Welcome card shows ONLY for a merchant's first login — never for
  // super admins or impersonation sessions.
  const { currentUser, impersonatedTenant, refreshSession } = useAuth();
  const isImpersonating = Boolean(impersonatedTenant);
  const isMerchantOwner =
    currentUser?.role === 'MERCHANT_OWNER' ||
    currentUser?.role === 'MERCHANT_STAFF' ||
    currentUser?.role === 'ADMIN';
  const [showWelcomeCard, setShowWelcomeCard] = useState(() => {
    if (isImpersonating || !isMerchantOwner) return false;
    try {
      return !localStorage.getItem('gojulex_welcome_card_done');
    } catch {
      return false;
    }
  });

  useEffect(() => {
    api.storeStatus
      .get()
      .then((res) => {
        if (res?.success) setStoreAuth(res.data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (isImpersonating) setShowWelcomeCard(false);
  }, [isImpersonating]);

  const { currentStore, kpis, orders, products, sendInvoiceEmail } = useMerchantAdmin();
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [invoiceOrder, setInvoiceOrder] = useState(null);
  const [isChannelModalOpen, setChannelModalOpen] = useState(false);

  const cleanSubdomain = (currentStore?.subdomain || '')
    .toLowerCase()
    .replace(/\.go\.julex\.shop$/, '')
    .replace(/\.gojulex\.com$/, '');
  const liveStoreUrl = `/store/${cleanSubdomain}`;

  const displayStoreName = storeAuth?.name || currentStore?.name || 'My Store';
  const ownerName = (() => {
    const raw =
      currentUser?.role === 'SUPER_ADMIN'
        ? currentUser?.name || 'Super Admin'
        : currentUser?.name || currentStore?.ownerName || 'Store Owner';
    if (raw.includes('Eleanor') || raw.includes('Aditya') || raw.includes('Rajesh')) return 'Super Admin';
    return raw;
  })();

  const displayWhatsApp = storeAuth?.whatsappNumber || currentStore?.whatsappNumber || '';
  const displayInstagram = storeAuth?.instagramHandle || currentStore?.instagramHandle || '';
  const domainSlug = String(storeAuth?.subdomain || currentStore?.subdomain || '')
    .replace(/\.gojulex\.com$/, '')
    .replace(/\.go\.julex\.shop$/, '')
    .replace(/^store_/, '');
  const primaryDomain = domainSlug ? `${domainSlug}.go.julex.shop` : currentStore?.customDomain || 'Not configured';

  const recentOrders = orders.slice(0, 5);

  const checklistSteps = [
    { title: 'Storefront provisioned', completed: true, onClick: null },
    {
      title: 'Connect custom domain',
      completed: Boolean(storeAuth?.customDomainVerifiedAt || currentStore?.customDomainStatus === 'VERIFIED'),
      onClick: () => navigate('/admin/channels/online-store/domains')
    },
    {
      title: 'Add catalog products',
      completed: products.length > 0,
      onClick: () => navigate('/admin/products/new')
    },
    {
      title: 'Connect WhatsApp orders',
      completed: Boolean(displayWhatsApp),
      onClick: () => setChannelModalOpen(true)
    },
    {
      title: 'Configure GST invoicing',
      completed: Boolean(storeAuth?.legalName || storeAuth?.gstin),
      onClick: () => navigate('/admin/settings/invoices')
    }
  ];

  const completedCount = checklistSteps.filter((s) => s.completed).length;
  const progressPercent = Math.round((completedCount / checklistSteps.length) * 100);

  return (
    <div className="space-y-6">
      {/* 1. Unpublished Draft Notice (only when store cannot publish yet) */}
      {storeAuth && !storeAuth.canPublish && (
        <div
          className="px-4 py-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          style={{
            backgroundColor: 'rgba(212, 160, 23, 0.07)',
            borderColor: 'rgba(212, 160, 23, 0.25)'
          }}
        >
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            <strong style={{ color: 'var(--text-primary)' }}>Preview mode ({storeAuth.storeStatus || 'DRAFT'}):</strong>{' '}
            Activate a 0% commission plan to publish your storefront live.
          </p>
          <button
            onClick={() => setPlansOpen(true)}
            className="admin-gold-btn px-3.5 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer"
          >
            View Plans
          </button>
        </div>
      )}

      {/* 2. Minimalist Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight truncate" style={{ color: 'var(--text-primary)' }}>
              {displayStoreName}
            </h1>
            {storeAuth && storeAuth.canPublish && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-700">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Live
              </span>
            )}
          </div>
          <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
            Welcome back, {ownerName} · <span className="font-mono">{primaryDomain}</span> · 0% platform fee
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <Link
            to={liveStoreUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="h-9 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-card)',
              color: 'var(--text-primary)'
            }}
          >
            <span>Open Storefront</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-70" />
          </Link>
          <Link
            to="/admin/products/new"
            className="admin-gold-btn h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Product</span>
          </Link>
        </div>
      </div>

      {/* 3. Unified 4-Stat Metric Strip */}
      <div
        className="rounded-xl border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-card)',
          boxShadow: 'var(--shadow-card)'
        }}
      >
        <div className="p-5 space-y-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
          <span className="text-xs font-medium block" style={{ color: 'var(--text-muted)' }}>
            Today&apos;s Sales
          </span>
          <div className="text-2xl font-semibold tracking-tight tabular-nums" style={{ color: 'var(--text-primary)' }}>
            ₹{(kpis?.todaySalesINR ?? 0).toLocaleString('en-IN')}
          </div>
          <span className="text-[11px] block" style={{ color: 'var(--text-muted)' }}>
            Paid orders today
          </span>
        </div>

        <div className="p-5 space-y-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
          <span className="text-xs font-medium block" style={{ color: 'var(--text-muted)' }}>
            Total Orders
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight tabular-nums" style={{ color: 'var(--text-primary)' }}>
              {kpis?.totalOrdersCount ?? 0}
            </span>
            {kpis.unfulfilledOrdersCount > 0 && (
              <span className="text-[11px] font-medium text-amber-700">
                {kpis.unfulfilledOrdersCount} pending
              </span>
            )}
          </div>
          <span className="text-[11px] block" style={{ color: 'var(--text-muted)' }}>
            {kpis.unfulfilledOrdersCount > 0 ? 'Requires fulfillment' : 'All orders fulfilled'}
          </span>
        </div>

        <div className="p-5 space-y-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
          <span className="text-xs font-medium block" style={{ color: 'var(--text-muted)' }}>
            Low Stock Items
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight tabular-nums" style={{ color: 'var(--text-primary)' }}>
              {kpis?.lowStockItemsCount ?? 0}
            </span>
            {(kpis?.lowStockItemsCount ?? 0) > 0 && (
              <span className="text-[11px] font-medium text-rose-600">Restock</span>
            )}
          </div>
          <span className="text-[11px] block" style={{ color: 'var(--text-muted)' }}>
            ≤ 2 units remaining
          </span>
        </div>

        <Link
          to="/admin/customers"
          className="p-5 space-y-1.5 block group transition hover:opacity-85"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <span className="text-xs font-medium block" style={{ color: 'var(--text-muted)' }}>
            Active Customers
          </span>
          <div className="text-2xl font-semibold tracking-tight tabular-nums" style={{ color: 'var(--text-primary)' }}>
            {kpis?.activeCustomersCount ?? 0}
          </div>
          <span className="text-[11px] font-medium inline-flex items-center gap-1 group-hover:underline" style={{ color: 'var(--accent)' }}>
            View directory <ArrowUpRight className="w-3 h-3" />
          </span>
        </Link>
      </div>

      {/* 4. Main Workspace: Recent Orders + Setup & Channels */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 8 Cols: Recent Orders */}
        <div
          className="lg:col-span-8 rounded-xl border overflow-hidden"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }}
        >
          <div
            className="px-5 py-4 border-b flex items-center justify-between"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div>
              <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                Recent Orders
              </h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Latest customer transactions for this store
              </p>
            </div>
            <Link
              to="/admin/orders"
              className="text-xs font-medium inline-flex items-center gap-1 hover:underline"
              style={{ color: 'var(--accent)' }}
            >
              View all <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {recentOrders.length === 0 ? (
            <div className="py-14 px-6 text-center space-y-2">
              <ShoppingBag className="w-6 h-6 mx-auto opacity-40" style={{ color: 'var(--text-muted)' }} />
              <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                No orders yet
              </p>
              <p className="text-xs max-w-xs mx-auto" style={{ color: 'var(--text-muted)' }}>
                Orders placed through your storefront or WhatsApp checkout will appear here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto px-5 py-2">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr
                    className="border-b uppercase tracking-wider text-[10px] font-semibold"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                  >
                    <th className="py-3">Order</th>
                    <th className="py-3">Customer</th>
                    <th className="py-3">Channel</th>
                    <th className="py-3">Status</th>
                    <th className="py-3 text-right">Amount</th>
                    <th className="py-3 text-right">Invoice</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}>
                  {recentOrders.map((order) => (
                    <tr key={order.id} className="transition hover:opacity-90">
                      <td className="py-3 font-mono font-medium">
                        <button
                          onClick={() => setSelectedOrder(order)}
                          className="hover:underline cursor-pointer"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {order.orderNumber}
                        </button>
                      </td>
                      <td className="py-3" style={{ color: 'var(--text-primary)' }}>
                        {order.customerName}
                      </td>
                      <td className="py-3 uppercase text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>
                        {order.channel}
                      </td>
                      <td className="py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-medium uppercase ${
                            String(order.paymentStatus).toUpperCase() === 'PAID'
                              ? 'bg-emerald-500/10 text-emerald-700'
                              : 'bg-amber-500/10 text-amber-700'
                          }`}
                        >
                          {order.paymentStatus}
                        </span>
                      </td>
                      <td className="py-3 text-right font-mono font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        ₹{(order.totalAmountINR ?? order.totalAmount ?? 0).toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 text-right">
                        <button
                          onClick={() => sendInvoiceEmail(order)}
                          title="Send Tax Invoice Email"
                          className="p-1.5 rounded-lg transition cursor-pointer hover:opacity-80"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <Send className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right 4 Cols: Setup Checklist + Sales Channels */}
        <div className="lg:col-span-4 space-y-5">
          {/* Setup Progress */}
          <div
            className="rounded-xl border overflow-hidden"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }}
          >
            <div className="px-5 py-4 space-y-2.5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Setup
                </h2>
                <span className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>
                  {completedCount}/{checklistSteps.length}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${progressPercent}%`,
                    background: 'linear-gradient(90deg, #B57C0E 0%, #D49B24 100%)'
                  }}
                />
              </div>
            </div>

            <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {checklistSteps.map((step) => {
                const interactive = Boolean(step.onClick);
                return (
                  <button
                    key={step.title}
                    type="button"
                    disabled={!interactive}
                    onClick={step.onClick || undefined}
                    className={`w-full px-5 py-2.5 flex items-center justify-between gap-2 text-left text-xs transition ${
                      interactive ? 'cursor-pointer hover:opacity-80' : 'cursor-default'
                    }`}
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {step.completed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <span className="w-3.5 h-3.5 rounded-full border shrink-0" style={{ borderColor: 'var(--border-input)' }} />
                      )}
                      <span
                        className="truncate"
                        style={{ color: step.completed ? 'var(--text-muted)' : 'var(--text-primary)' }}
                      >
                        {step.title}
                      </span>
                    </div>
                    {interactive && !step.completed && (
                      <ArrowRight className="w-3 h-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Compact Sales Channels */}
          <div
            className="rounded-xl border overflow-hidden"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card)' }}
          >
            <div
              className="px-5 py-3.5 border-b flex items-center justify-between"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                Channels
              </h2>
              <button
                onClick={() => setChannelModalOpen(true)}
                className="text-xs font-medium cursor-pointer hover:underline"
                style={{ color: 'var(--accent)' }}
              >
                Configure
              </button>
            </div>

            <div className="divide-y text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
              <button
                type="button"
                onClick={() => setChannelModalOpen(true)}
                className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:opacity-80 transition"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Globe className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                  <div className="min-w-0">
                    <div className="font-medium" style={{ color: 'var(--text-primary)' }}>Online Store</div>
                    <div className="text-[11px] font-mono truncate" style={{ color: 'var(--text-muted)' }}>{primaryDomain}</div>
                  </div>
                </div>
                <span className="text-[11px] font-medium text-emerald-600 shrink-0">Active</span>
              </button>

              <button
                type="button"
                onClick={() => setChannelModalOpen(true)}
                className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:opacity-80 transition"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <MessageSquare className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium" style={{ color: 'var(--text-primary)' }}>WhatsApp</div>
                    <div className="text-[11px] font-mono truncate" style={{ color: 'var(--text-muted)' }}>
                      {displayWhatsApp || 'Not connected'}
                    </div>
                  </div>
                </div>
                <span
                  className="text-[11px] font-medium shrink-0"
                  style={{ color: displayWhatsApp ? '#059669' : 'var(--text-muted)' }}
                >
                  {displayWhatsApp ? 'Active' : 'Set up'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setChannelModalOpen(true)}
                className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:opacity-80 transition"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Instagram className="w-3.5 h-3.5 text-pink-600 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium" style={{ color: 'var(--text-primary)' }}>Instagram</div>
                    <div className="text-[11px] font-mono truncate" style={{ color: 'var(--text-muted)' }}>
                      {displayInstagram || 'Not connected'}
                    </div>
                  </div>
                </div>
                <span
                  className="text-[11px] font-medium shrink-0"
                  style={{ color: displayInstagram ? '#059669' : 'var(--text-muted)' }}
                >
                  {displayInstagram ? 'Active' : 'Set up'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Modals & Drawers */}
      <EditSalesChannelModal
        isOpen={isChannelModalOpen}
        onClose={() => {
          setChannelModalOpen(false);
          api.storeStatus.get().then((r) => {
            if (r?.success) setStoreAuth(r.data);
          });
        }}
      />

      <OrderDetailModal
        order={selectedOrder}
        isOpen={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        onOpenInvoice={(order) => {
          setSelectedOrder(null);
          setInvoiceOrder(order);
        }}
      />

      <InvoiceTemplate
        order={invoiceOrder}
        isOpen={Boolean(invoiceOrder)}
        onClose={() => setInvoiceOrder(null)}
      />

      {showWelcomeCard && (
        <WelcomeStoreCard
          storeData={storeAuth}
          onDone={() => {
            setShowWelcomeCard(false);
            api.storeStatus.get().then((r) => {
              if (r?.success) setStoreAuth(r.data);
            });
            refreshSession();
          }}
        />
      )}

      <PlansGateModal
        open={plansOpen}
        onClose={() => {
          setPlansOpen(false);
          api.storeStatus.get().then((r) => {
            if (r?.success) setStoreAuth(r.data);
          });
        }}
        storeStatusApi={api.storeStatus.get}
      />
    </div>
  );
};
