// Semua pengelompokan tanggal memakai WIB (UTC+7), sama seperti jam operasional outlet.
const OFFSET_MS = 7 * 60 * 60 * 1000;

/** Tanggal WIB (YYYY-MM-DD) dari sebuah waktu. */
export function jakartaDay(value: string | number | Date): string {
  return new Date(new Date(value).getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

/** Awal hari WIB sebagai waktu ISO. */
export function jakartaDayStart(day: string): string {
  return new Date(`${day}T00:00:00+07:00`).toISOString();
}

/** Akhir hari WIB sebagai waktu ISO. */
export function jakartaDayEnd(day: string): string {
  return new Date(`${day}T23:59:59.999+07:00`).toISOString();
}

/** Tanggal WIB `n` hari sebelum hari ini (0 = hari ini). */
export function jakartaDaysAgo(n: number, now: Date = new Date()): string {
  return jakartaDay(now.getTime() - n * 24 * 60 * 60 * 1000);
}

/** Daftar tanggal WIB berurutan dari `from` sampai `to`, keduanya termasuk. */
export function dayRange(from: string, to: string): string[] {
  const days: string[] = [];
  const end = new Date(`${to}T00:00:00Z`).getTime();
  for (let t = new Date(`${from}T00:00:00Z`).getTime(); t <= end; t += 24 * 60 * 60 * 1000) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}

export function isDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(new Date(`${value}T00:00:00Z`).getTime());
}
