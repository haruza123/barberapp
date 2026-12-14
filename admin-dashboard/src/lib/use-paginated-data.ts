'use client';

import { useEffect, useState } from 'react';

interface Result<Row, Extra> {
  key: string;
  data: Row[];
  total: number;
  extra: Extra | null;
  error: boolean;
}

/** Ambil satu halaman data dari endpoint daftar. `extra` berisi field lain di respons (mis. ringkasan). */
export function usePaginatedData<Row, Extra = Record<string, unknown>>(
  endpoint: string,
  page: number,
  filters: Record<string, string>,
  pageSize = 20
) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Result<Row, Extra>>();
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  for (const [name, value] of Object.entries(filters)) {
    if (value) params.set(name, value);
  }
  const url = `${endpoint}?${params}`;
  const key = `${revision}:${url}`;

  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((json) => {
        if (controller.signal.aborted) return;
        const { data, total, ...extra } = json;
        setResult({ key, data: data || [], total: total || 0, extra: extra as Extra, error: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key, data: [], total: 0, extra: null, error: true });
      });
    return () => controller.abort();
  }, [key, url]);

  const current = result?.key === key;
  return {
    data: current ? result.data : [],
    total: current ? result.total : 0,
    extra: current ? result.extra : null,
    error: current ? result.error : false,
    loading: !current,
    refresh: () => setRevision((value) => value + 1),
  };
}
