import { Download } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Unduh CSV dari endpoint yang sama dengan tabel, dengan filter yang sedang aktif. */
export function ExportButton({ endpoint, filters }: { endpoint: string; filters: Record<string, string> }) {
  const params = new URLSearchParams({ format: 'csv' });
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  return (
    <a href={`${endpoint}?${params}`} download className={cn(buttonVariants({ variant: 'outline' }), 'h-9 bg-card px-3')}>
      <Download className="size-4" aria-hidden /> Unduh CSV
    </a>
  );
}
