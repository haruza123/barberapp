'use client';

import { useEffect, useState } from 'react';

export interface Option {
  label: string;
  value: string;
}

/** Daftar outlet untuk dropdown filter. Kosong selama memuat atau bila gagal (filter lain tetap bisa dipakai). */
export function useOutletOptions(): Option[] {
  const [options, setOptions] = useState<Option[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/outlets?view=options', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json) => setOptions(json.data || []))
      .catch(() => {});
    return () => controller.abort();
  }, []);

  return options;
}
