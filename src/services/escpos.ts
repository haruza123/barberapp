// Penyusun data ESC/POS untuk printer thermal 58/80 mm. Murni (tanpa modul native) supaya bisa
// diuji di luar perangkat. Hanya memakai perintah dasar yang dikenali printer generik.

export type PaperWidth = 32 | 48; // jumlah karakter per baris: 58 mm = 32, 80 mm = 48

export interface ReceiptLine {
  name: string;
  qty: number;
  total: string;
  note?: string | null;
}

export interface ReceiptDoc {
  outletName: string;
  outletAddress?: string | null;
  title?: string | null; // mis. "SALINAN NOTA"
  meta: Array<[string, string]>; // mis. ["Kasir", "Budi"]
  items: ReceiptLine[];
  totals: Array<{ label: string; value: string; bold?: boolean }>;
  payments: Array<{ label: string; value: string; bold?: boolean }>;
  footer?: string | null;
}

export interface SlipRow {
  label: string;
  value: string;
  bold?: boolean;
}
export type SlipLine = SlipRow | { heading: string } | null;

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

/** Printer generik hanya aman dengan ASCII: buang aksen, emoji, dan karakter lain di luar ASCII. */
export function toAscii(text: string): string {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u00a0\u202f\u2007]/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7e\n]/g, '')
    .replace(/[ \t]+$/gm, '');
}

export function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  for (const paragraph of toAscii(text).split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      let rest = word;
      while (rest.length > width) {
        if (line) { out.push(line); line = ''; }
        out.push(rest.slice(0, width));
        rest = rest.slice(width);
      }
      if (!line) line = rest;
      else if (line.length + 1 + rest.length <= width) line += ' ' + rest;
      else { out.push(line); line = rest; }
    }
    out.push(line);
  }
  return out;
}

/** Label di kiri, nilai rata kanan. Label yang terlalu panjang turun ke baris sendiri. */
export function twoColumns(left: string, right: string, width: number): string[] {
  const l = toAscii(left);
  const r = toAscii(right);
  if (l.length + 1 + r.length <= width) {
    return [l + ' '.repeat(width - l.length - r.length) + r];
  }
  const lines = wrap(l, width);
  lines.push(' '.repeat(Math.max(0, width - r.length)) + r);
  return lines;
}

class Builder {
  private bytes: number[] = [];
  constructor(private width: PaperWidth) {
    this.raw(ESC, 0x40); // reset printer
  }
  raw(...b: number[]) { this.bytes.push(...b); return this; }
  align(mode: 'left' | 'center') { return this.raw(ESC, 0x61, mode === 'center' ? 1 : 0); }
  bold(on: boolean) { return this.raw(ESC, 0x45, on ? 1 : 0); }
  big(on: boolean) { return this.raw(GS, 0x21, on ? 0x11 : 0x00); }
  line(text = '') {
    const t = toAscii(text);
    for (let i = 0; i < t.length; i++) this.bytes.push(t.charCodeAt(i));
    this.bytes.push(LF);
    return this;
  }
  lines(list: string[]) { list.forEach((l) => this.line(l)); return this; }
  rule() { return this.line('-'.repeat(this.width)); }
  feed(n: number) { for (let i = 0; i < n; i++) this.bytes.push(LF); return this; }
  finish() {
    this.feed(4);
    this.raw(GS, 0x56, 0x42, 0x00); // potong kertas; printer tanpa pemotong mengabaikannya
    return new Uint8Array(this.bytes);
  }
}

export function buildReceipt(doc: ReceiptDoc, width: PaperWidth): Uint8Array {
  const b = new Builder(width);
  const bigWidth = Math.floor(width / 2);

  b.align('center').bold(true);
  if (toAscii(doc.outletName).length <= bigWidth) b.big(true).line(doc.outletName).big(false);
  else b.lines(wrap(doc.outletName, width));
  b.bold(false);
  if (doc.outletAddress) b.lines(wrap(doc.outletAddress, width));
  if (doc.title) b.bold(true).line(doc.title).bold(false);

  b.align('left').rule();
  for (const [label, value] of doc.meta) b.lines(twoColumns(label, value, width));
  b.rule();

  for (const item of doc.items) {
    b.lines(wrap(item.name, width));
    b.lines(twoColumns(`  ${item.qty} x`, item.total, width));
    if (item.note) b.lines(wrap(item.note, width - 2).map((l) => `  ${l}`));
  }
  b.rule();

  for (const row of doc.totals) {
    b.bold(!!row.bold).lines(twoColumns(row.label, row.value, width));
  }
  b.bold(false);
  if (doc.payments.length > 0) {
    b.rule();
    for (const row of doc.payments) {
      b.bold(!!row.bold).lines(twoColumns(row.label, row.value, width));
    }
    b.bold(false);
  }

  if (doc.footer) b.rule().align('center').lines(wrap(doc.footer, width));
  return b.finish();
}

/** Struk daftar label/nilai (laporan tutup kasir). */
export function buildSlip(outletName: string, title: string, rows: SlipLine[], footer: string[], width: PaperWidth): Uint8Array {
  const b = new Builder(width);
  b.align('center').bold(true).lines(wrap(outletName, width)).line(title).bold(false);
  b.align('left').rule();
  for (const row of rows) {
    if (row === null) b.rule();
    else if ('heading' in row) b.bold(true).lines(wrap(row.heading, width)).bold(false);
    else { b.bold(!!row.bold).lines(twoColumns(row.label, row.value, width)); b.bold(false); }
  }
  if (footer.length) { b.rule().feed(3); b.lines(footer); }
  return b.finish();
}

export function buildTestPage(outletName: string, width: PaperWidth): Uint8Array {
  const b = new Builder(width);
  b.align('center').bold(true).lines(wrap(outletName, width)).bold(false);
  b.line('Tes cetak berhasil');
  b.align('left').rule();
  b.line(`Lebar kertas: ${width} karakter`);
  b.line('1234567890'.repeat(5).slice(0, width));
  b.lines(twoColumns('Kiri', 'Kanan', width));
  b.rule();
  return b.finish();
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? B64[c & 63] : '=';
  }
  return out;
}
