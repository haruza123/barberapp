import { redirect } from 'next/navigation';
import { verifySession } from '@/lib/auth';
import { Sidebar } from '@/components/layout/sidebar';
import { MobileBar } from '@/components/layout/mobile-bar';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await verifySession();
  if (!session) redirect('/login');

  return (
    <div className="flex h-dvh overflow-hidden">
      <Sidebar admin={session.username} />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileBar admin={session.username} />
        <main className="flex-1 overflow-auto">
          <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-8 md:py-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
