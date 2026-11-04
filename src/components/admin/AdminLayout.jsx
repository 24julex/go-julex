import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { SidebarNav } from './SidebarNav';
import { TopHeader } from './TopHeader';
import { ProductModal } from './ProductModal';

export const AdminLayout = ({ children }) => {
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [sidebarHidden, setSidebarHidden] = useState(() => {
    try { return localStorage.getItem('gojulex_sidebar_hidden') === '1'; } catch { return false; }
  });

  const toggleSidebar = () => {
    setSidebarHidden((prev) => {
      try { localStorage.setItem('gojulex_sidebar_hidden', prev ? '0' : '1'); } catch { /* private mode */ }
      return !prev;
    });
  };

  return (
    <div className="amber-shell relative flex h-screen w-screen overflow-hidden font-sans antialiased" style={{ backgroundColor: 'var(--bg-page)', color: 'var(--text-primary)' }}>
      {/* Luminous Amber atmosphere */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="amber-orb -top-32 -left-32 w-[560px] h-[560px] bg-gradient-to-br from-[#FFE3A8]/60 via-[#FDD383]/40 to-transparent" />
        <div className="amber-orb top-[30%] -right-40 w-[600px] h-[600px] bg-gradient-to-bl from-[#F6BA47]/25 via-[#FFE8B8]/40 to-transparent" />
        <div className="amber-orb -bottom-40 left-[20%] w-[560px] h-[560px] bg-gradient-to-tr from-[#FFDFA3]/35 via-[#FDF0D0]/40 to-transparent" />
      </div>
      {/* Product Add / Edit Modal */}
      <ProductModal isOpen={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} />

      {/* Left Sidebar (togglable from the header; choice persists) */}
      {!sidebarHidden && (
        <div className="hidden lg:flex flex-col h-full w-64 shrink-0 z-20 backdrop-blur-xl" style={{ backgroundColor: 'var(--bg-sidebar)', borderRight: '1px solid var(--border-subtle)' }}>
          <SidebarNav onOpenAddProduct={() => setIsAddModalOpen(true)} />
        </div>
      )}

      {/* Mobile Drawer Sidebar */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative w-64 h-full z-10 animate-fade-in shadow-2xl" style={{ backgroundColor: 'var(--bg-sidebar)', borderRight: '1px solid var(--border-subtle)' }}>
            <SidebarNav
              onOpenAddProduct={() => setIsAddModalOpen(true)}
              onCloseMobile={() => setMobileNavOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="relative flex-1 flex flex-col h-full min-w-0 overflow-hidden">
        <TopHeader
          onToggleMobileNav={() => setMobileNavOpen(!mobileNavOpen)}
          sidebarHidden={sidebarHidden}
          onToggleSidebar={toggleSidebar}
          searchQuery={globalSearch}
          setSearchQuery={setGlobalSearch}
        />
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 space-y-8">
          <div className="max-w-7xl w-full mx-auto space-y-8">
            {children || <Outlet context={{ onOpenAddProduct: () => setIsAddModalOpen(true), globalSearch }} />}
          </div>
        </main>
      </div>
    </div>
  );
};
