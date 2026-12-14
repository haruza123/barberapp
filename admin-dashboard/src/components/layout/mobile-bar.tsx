'use client';

import { useState } from 'react';
import { Menu } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Brand, NavList, NavFooter } from './nav';

/** Bilah atas khusus ponsel: tombol menu yang membuka navigasi sebagai panel. */
export function MobileBar({ admin }: { admin: string }) {
  const [open, setOpen] = useState(false);

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 bg-sidebar px-2 text-sidebar-foreground md:hidden">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger
          render={
            <button
              type="button"
              aria-label="Buka menu"
              className="flex size-11 items-center justify-center rounded-md outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
            />
          }
        >
          <Menu className="size-5" aria-hidden />
        </SheetTrigger>
        <SheetContent side="left" className="w-72 gap-0 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground">
          <SheetHeader className="sr-only">
            <SheetTitle>Menu</SheetTitle>
            <SheetDescription>Navigasi BarberEase Admin</SheetDescription>
          </SheetHeader>
          <Brand />
          <NavList onNavigate={() => setOpen(false)} />
          <NavFooter admin={admin} />
        </SheetContent>
      </Sheet>
      <span className="text-sm font-semibold">BarberEase Admin</span>
    </header>
  );
}
