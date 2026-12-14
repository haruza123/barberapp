import type { Metadata } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import { ThemeProvider } from '@/components/theme-provider';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';

// Font yang sama dengan aplikasi mobile, dimuat dari berkas lokal supaya tidak bergantung jaringan.
const jakarta = localFont({
  variable: '--font-jakarta',
  display: 'swap',
  src: [
    { path: './fonts/PlusJakartaSans_400Regular.ttf', weight: '400' },
    { path: './fonts/PlusJakartaSans_500Medium.ttf', weight: '500' },
    { path: './fonts/PlusJakartaSans_600SemiBold.ttf', weight: '600' },
    { path: './fonts/PlusJakartaSans_700Bold.ttf', weight: '700' },
  ],
});

const plexMono = localFont({
  variable: '--font-plex-mono',
  display: 'swap',
  src: [
    { path: './fonts/IBMPlexMono_400Regular.ttf', weight: '400' },
    { path: './fonts/IBMPlexMono_500Medium.ttf', weight: '500' },
    { path: './fonts/IBMPlexMono_600SemiBold.ttf', weight: '600' },
  ],
});

export const metadata: Metadata = {
  title: { default: 'BarberEase Admin', template: '%s · BarberEase Admin' },
  description: 'Pusat kendali BarberEase: outlet, akun, transaksi, dan jejak aktivitas.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" suppressHydrationWarning className={`${jakarta.variable} ${plexMono.variable} h-full`}>
      <body className="min-h-full font-sans antialiased">
        <ThemeProvider>
          <TooltipProvider delay={0}>
            {children}
          </TooltipProvider>
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
