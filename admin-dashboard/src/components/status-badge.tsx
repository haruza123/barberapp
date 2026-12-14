import { cn } from '@/lib/utils';
import { roleLabel, TX_STATUS_LABEL } from '@/lib/labels';

type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'gold';

const TONE: Record<Tone, string> = {
  neutral: 'bg-muted text-foreground',
  success: 'bg-success-soft text-success-ink',
  warning: 'bg-warning-soft text-warning-ink',
  danger: 'bg-danger-soft text-danger-ink',
  gold: 'bg-gold-soft text-gold-ink',
};

export function StatusBadge({ tone = 'neutral', className, children }: { tone?: Tone; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn('inline-flex h-6 items-center whitespace-nowrap rounded-md px-2 text-xs font-medium', TONE[tone], className)}>
      {children}
    </span>
  );
}

export function TxStatusBadge({ status }: { status: string }) {
  const tone: Tone = status === 'success' ? 'success' : status === 'cancelled' ? 'danger' : 'warning';
  return <StatusBadge tone={tone}>{TX_STATUS_LABEL[status] ?? status}</StatusBadge>;
}

export function RoleBadge({ role }: { role: string }) {
  return <StatusBadge tone={role === 'owner' ? 'gold' : 'neutral'}>{roleLabel(role)}</StatusBadge>;
}

export function AccountStatusBadge({ disabled }: { disabled: boolean }) {
  return <StatusBadge tone={disabled ? 'danger' : 'success'}>{disabled ? 'Nonaktif' : 'Aktif'}</StatusBadge>;
}
