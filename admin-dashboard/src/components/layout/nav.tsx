'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { LayoutDashboard, Receipt, Store, Users, ScrollText, Sun, Moon, LogOut, Scissors, type LucideIcon } from 'lucide-react';

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  { label: 'Pantau', items: [{ href: '/', label: 'Ringkasan', icon: LayoutDashboard }] },
  {
    label: 'Operasional',
    items: [
      { href: '/transactions', label: 'Transaksi', icon: Receipt },
      { href: '/outlets', label: 'Outlet', icon: Store },
    ],
  },
  {
    label: 'Akses & jejak',
    items: [
      { href: '/users', label: 'Akun', icon: Users },
      { href: '/audit-log', label: 'Audit log', icon: ScrollText },
    ],
  },
];

function isActive(pathname: string, href: string) {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

const rowBase =
  'relative flex h-10 items-center gap-3 rounded-md px-3 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring';

export function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <div className={cn('flex h-14 shrink-0 items-center gap-2.5 px-4', collapsed && 'justify-center px-0')}>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
        <Scissors className="size-4" aria-hidden />
      </span>
      {!collapsed && (
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-sm font-semibold">BarberEase</span>
          <span className="block truncate text-xs text-sidebar-foreground/60">Admin</span>
        </span>
      )}
    </div>
  );
}

export function NavList({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <nav aria-label="Menu utama" className="flex-1 space-y-5 overflow-y-auto px-2 py-3">
      {NAV_GROUPS.map((group) => (
        <div key={group.label}>
          {collapsed ? (
            <div className="mx-3 mb-2 border-t border-sidebar-border" aria-hidden />
          ) : (
            <p className="mb-1 px-3 text-xs font-medium text-sidebar-foreground/50">{group.label}</p>
          )}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = isActive(pathname, item.href);
              const link = (
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? 'page' : undefined}
                  aria-label={collapsed ? item.label : undefined}
                  className={cn(
                    rowBase,
                    collapsed && 'justify-center px-0',
                    active
                      ? 'bg-sidebar-accent font-semibold text-sidebar-accent-foreground'
                      : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground active:bg-sidebar-accent'
                  )}
                >
                  {/* Penanda halaman aktif: tetap terlihat saat menu diciutkan jadi ikon. */}
                  {active && <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-sidebar-primary" aria-hidden />}
                  <item.icon className="size-4 shrink-0" aria-hidden />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );
              return (
                <li key={item.href}>
                  {collapsed ? (
                    <Tooltip>
                      <TooltipTrigger render={link} />
                      <TooltipContent side="right">{item.label}</TooltipContent>
                    </Tooltip>
                  ) : (
                    link
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function FooterButton({
  collapsed,
  label,
  onClick,
  children,
  ...rest
}: {
  collapsed?: boolean;
  label: string;
  onClick: () => void;
  children: React.ReactNode;
} & React.AriaAttributes) {
  const button = (
    <button
      type="button"
      onClick={onClick}
      aria-label={collapsed ? label : undefined}
      className={cn(
        rowBase,
        'w-full text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground active:bg-sidebar-accent',
        collapsed && 'justify-center px-0'
      )}
      {...rest}
    >
      {children}
      {!collapsed && <span className="truncate">{label}</span>}
    </button>
  );
  if (!collapsed) return button;
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

export function NavFooter({ admin, collapsed, children }: { admin: string; collapsed?: boolean; children?: React.ReactNode }) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  return (
    <div className="shrink-0 space-y-0.5 border-t border-sidebar-border p-2">
      {!collapsed && (
        <p className="truncate px-3 py-1.5 text-xs text-sidebar-foreground/50">
          Masuk sebagai <span className="font-medium text-sidebar-foreground/80">{admin}</span>
        </p>
      )}
      <FooterButton
        collapsed={collapsed}
        label="Ganti tema terang/gelap"
        onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
      >
        <Sun className="size-4 shrink-0 dark:hidden" aria-hidden />
        <Moon className="hidden size-4 shrink-0 dark:block" aria-hidden />
      </FooterButton>
      <FooterButton collapsed={collapsed} label="Keluar" onClick={handleLogout}>
        <LogOut className="size-4 shrink-0" aria-hidden />
      </FooterButton>
      {children}
    </div>
  );
}

export { FooterButton };
