import React from 'react';
import { navItems } from '../_nav';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export default function AppSidebar({
  user,
  activeNav,
  onSelectNav,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  pendingRequestsCount = 0,
}) {
  const handleItemClick = (id) => {
    onSelectNav(id);
    if (mobileOpen) {
      onCloseMobile();
    }
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div className="sidebar-backdrop" onClick={onCloseMobile} />
      )}

      <aside className={`app-sidebar ${collapsed ? 'sidebar-collapsed' : ''} ${mobileOpen ? 'sidebar-mobile-show' : ''}`}>
        {/* Brand Header */}
        <div className="sidebar-brand">
          <div className="brand-logo-circle">
            <img src="/icons/icon-192.png" alt="LuxHome" />
          </div>
          {!collapsed && (
            <div className="brand-text-wrapper">
              <span className="brand-title">LuxHome</span>
              <span className="brand-badge-pro">HOTEL</span>
            </div>
          )}
        </div>

        {/* Navigation Items */}
        <div className="sidebar-nav-container">
          <ul className="sidebar-nav">
            {navItems
              .filter((item) => !item.adminOnly || user?.role === 'Admin')
              .map((item, idx) => {
              if (item.type === 'title') {
                if (collapsed) return <li key={idx} className="nav-divider" />;
                return (
                  <li key={idx} className="nav-title">
                    {item.name}
                  </li>
                );
              }

              const IconComponent = item.icon;
              const isActive = activeNav === item.id;

              return (
                <li key={idx} className="nav-item">
                  <button
                    type="button"
                    className={`nav-link ${isActive ? 'active' : ''}`}
                    onClick={() => handleItemClick(item.id)}
                    title={collapsed ? item.name : undefined}
                  >
                    {IconComponent && <IconComponent className="nav-icon" size={18} />}
                    {!collapsed && (
                      <span className="nav-text">
                        {item.name}
                        {item.id === 'service-requests' && pendingRequestsCount > 0 && (
                          <span className="nav-badge badge-warning" style={{ marginLeft: 6 }}>
                            {pendingRequestsCount}
                          </span>
                        )}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Footer Collapse Button */}
        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-toggler"
            onClick={onToggleCollapse}
            aria-label="Toggle Sidebar"
          >
            {collapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          </button>
        </div>
      </aside>
    </>
  );
}
