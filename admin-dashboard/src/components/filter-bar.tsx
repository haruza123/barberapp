'use client';

import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Search, X } from 'lucide-react';
import type { FilterConfig } from '@/types';

interface FilterBarProps {
  filters: FilterConfig[];
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
}

/** Kotak teks: baru diterapkan setelah berhenti mengetik sebentar, supaya tidak memuat ulang tiap huruf. */
function TextFilter({ filter, value, onCommit }: { filter: FilterConfig; value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [synced, setSynced] = useState(value);
  if (value !== synced) {
    setSynced(value);
    setDraft(value);
  }

  useEffect(() => {
    if (draft === value) return;
    const timer = setTimeout(() => onCommit(draft), 350);
    return () => clearTimeout(timer);
  }, [draft, value, onCommit]);

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input
        id={`filter-${filter.key}`}
        placeholder={filter.placeholder}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && onCommit(draft)}
        className="h-9 w-full bg-card pl-8 sm:w-64"
      />
    </div>
  );
}

export function FilterBar({ filters, values, onChange }: FilterBarProps) {
  const active = Object.values(values).some(Boolean);
  const set = (key: string, value: string) => {
    const next = { ...values };
    if (value) next[key] = value;
    else delete next[key];
    onChange(next);
  };

  return (
    <div className="mb-4 flex flex-wrap items-end gap-3">
      {filters.map((filter) => (
        <div key={filter.key} className="flex min-w-0 flex-col gap-1.5 max-sm:w-full">
          <label htmlFor={`filter-${filter.key}`} className="text-xs font-medium text-muted-foreground">
            {filter.label}
          </label>
          {filter.type === 'text' && <TextFilter filter={filter} value={values[filter.key] || ''} onCommit={(v) => set(filter.key, v.trim())} />}
          {filter.type === 'select' && (
            <Select
              items={[{ label: filter.placeholder || 'Semua', value: 'all' }, ...(filter.options || [])]}
              value={values[filter.key] || 'all'}
              onValueChange={(v) => set(filter.key, !v || v === 'all' ? '' : String(v))}
            >
              <SelectTrigger id={`filter-${filter.key}`} className="w-full bg-card data-[size=default]:h-9 sm:w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{filter.placeholder || 'Semua'}</SelectItem>
                {filter.options?.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {filter.type === 'date' && (
            <Input
              id={`filter-${filter.key}`}
              type="date"
              value={values[filter.key] || ''}
              onChange={(e) => set(filter.key, e.target.value)}
              className="h-9 w-full bg-card sm:w-40"
            />
          )}
        </div>
      ))}
      {active && (
        <Button variant="ghost" className="h-9" onClick={() => onChange({})}>
          <X className="size-4" aria-hidden /> Hapus filter
        </Button>
      )}
    </div>
  );
}
