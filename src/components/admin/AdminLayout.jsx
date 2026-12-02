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
    <div
      className="admin-console-shell relative flex h-screen w-screen overflow-hidden font-sans antialiased"
      style={{ backgroundColor: 'var(--bg-page)', color: 'var(--text-primary)' }}
    >
      <ProductModal isOpen={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} />

      {/* Left Sidebar */}
      {!sidebarHidden && (
        <div className="admin-sidebar hidden lg:flex flex-col h-full w-60 shrink-0 z-20">
          <SidebarNav onOpenAddProduct={() => setIsAddModalOpen(true)} />
        </div>
      )}

      {/* Mobile Drawer Sidebar */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="admin-sidebar relative w-60 h-full z-10 animate-fade-in shadow-2xl">
            <SidebarNav
              onOpenAddProduct={() => setIsAddModalOpen(true)}
              onCloseMobile={() => setMobileNavOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="relative flex-1 flex flex-col h-full min-w-0 overflow-hidden">
        <TopHeader
          onToggleMobileNav={() => setMobileNavOpen(!mobileNavOpen)}
          sidebarHidden={sidebarHidden}
          onToggleSidebar={toggleSidebar}
          searchQuery={globalSearch}
          setSearchQuery={setGlobalSearch}
        />
        <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-8 sm:py-7">
          <div className="max-w-6xl w-full mx-auto space-y-6">
            {children || <Outlet context={{ onOpenAddProduct: () => setIsAddModalOpen(true), globalSearch }} />}
          </div>
        </main>
      </div>
    </div>
  );
};
