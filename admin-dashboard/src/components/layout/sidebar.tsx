'use client';

import { useSyncExternalStore } from 'react';
import { cn } from '@/lib/utils';
import { PanelLeftClose, PanelLeft } from 'lucide-react';
import { Brand, NavList, NavFooter, FooterButton } from './nav';

function readCollapsed() {
  try {
    return localStorage.getItem('sidebar-collapsed') === 'true';
  } catch {
    return false;
  }
}

function subscribeCollapsed(listener: () => void) {
  window.addEventListener('storage', listener);
  window.addEventListener('barberease-sidebar-change', listener);
  return () => {
    window.removeEventListener('storage', listener);
    window.removeEventListener('barberease-sidebar-change', listener);
  };
}

/** Menu samping untuk layar lebar. Di ponsel digantikan MobileBar. */
export function Sidebar({ admin }: { admin: string }) {
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);

  function toggle() {
    try {
      localStorage.setItem('sidebar-collapsed', String(!collapsed));
      window.dispatchEvent(new Event('barberease-sidebar-change'));
    } catch {}
  }

  return (
    <aside
      className={cn(
        'hidden h-dvh shrink-0 flex-col bg-sidebar text-sidebar-foreground transition-[width] duration-200 md:flex',
        collapsed ? 'w-16' : 'w-60'
      )}
    >
      <Brand collapsed={collapsed} />
      <NavList collapsed={collapsed} />
      <NavFooter admin={admin} collapsed={collapsed}>
        <FooterButton
          collapsed={collapsed}
          label={collapsed ? 'Lebarkan menu' : 'Ciutkan menu'}
          onClick={toggle}
          aria-expanded={!collapsed}
        >
          {collapsed ? <PanelLeft className="size-4 shrink-0" aria-hidden /> : <PanelLeftClose className="size-4 shrink-0" aria-hidden />}
        </FooterButton>
      </NavFooter>
    </aside>
  );
}
