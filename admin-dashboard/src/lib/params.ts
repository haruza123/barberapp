const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

/** Buang karakter yang punya arti khusus di filter PostgREST `.or()` dan pola `ilike`. */
export function cleanSearch(value: string): string {
  return value.replace(/[,()%*\\"']/g, ' ').trim().slice(0, 80);
}

/**
 * Kolom uuid tidak bisa di-`ilike`. Untuk mencari dengan potongan awal ID (mis. 8 karakter
 * yang tampil di tabel), ubah jadi rentang: dari awalan+0000… sampai awalan+ffff…
 */
export function uuidPrefixRange(prefix: string): { from: string; to: string } | null {
  const hex = prefix.toLowerCase().replace(/-/g, '');
  if (!/^[0-9a-f]{1,32}$/.test(hex)) return null;
  const fill = (ch: string) => {
    const full = hex.padEnd(32, ch);
    return `${full.slice(0, 8)}-${full.slice(8, 12)}-${full.slice(12, 16)}-${full.slice(16, 20)}-${full.slice(20)}`;
  };
  return { from: fill('0'), to: fill('f') };
}

export function pageParams(url: URL, defaultSize = 20) {
  const page = Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(Number(url.searchParams.get('pageSize')) || defaultSize)));
  return { page, pageSize };
}

/** Ambil filter awal dari query URL, hanya kunci yang dikenal halaman itu. */
export function pickFilters(
  searchParams: Record<string, string | string[] | undefined>,
  keys: string[]
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of keys) {
    const value = searchParams[key];
    if (typeof value === 'string' && value) result[key] = value;
  }
  return result;
}
