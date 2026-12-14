/**
 * Supabase mengembalikan relasi "ke-satu" sebagai objek, tetapi tipe bawaannya menyebut array.
 * Helper ini menerima keduanya supaya nama outlet/kasir tidak hilang.
 */
export function one<T = Record<string, unknown>>(value: unknown): T | null {
  if (Array.isArray(value)) return (value[0] as T) ?? null;
  return (value as T) ?? null;
}
