import { PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ThermalPrinter, { PairedPrinter } from '../../modules/thermal-printer';
import { buildReceipt, buildSlip, buildTestPage, PaperWidth, ReceiptDoc, SlipLine, toBase64 } from './escpos';

// Printer thermal Bluetooth (ESC/POS) di Android. Di web/EXE dan di APK lama tanpa modul
// native, isSupported() bernilai false dan layar memakai cetak lama (dialog sistem / PDF).

const PRINTER_KEY = '@barberease_bt_printer';
const PAPER_KEY = '@barberease_printer_paper_size';

export type { PairedPrinter };

export class PrinterError extends Error {}

const messageOf = (error: unknown) =>
  error instanceof Error && error.message ? error.message : 'Gagal mencetak ke printer Bluetooth.';

async function paperWidth(): Promise<PaperWidth> {
  return (await AsyncStorage.getItem(PAPER_KEY)) === '80mm' ? 48 : 32;
}

async function ensurePermission(): Promise<void> {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 31) return;
  const permission = PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT;
  if (await PermissionsAndroid.check(permission)) return;
  const result = await PermissionsAndroid.request(permission, {
    title: 'Izin Bluetooth',
    message: 'BarberEase memerlukan izin perangkat di sekitar untuk menyambung ke printer struk.',
    buttonPositive: 'Izinkan',
    buttonNegative: 'Tolak',
  });
  if (result !== PermissionsAndroid.RESULTS.GRANTED) {
    throw new PrinterError('Izin Bluetooth ditolak. Izinkan "Perangkat di sekitar" di pengaturan aplikasi.');
  }
}

async function send(bytes: Uint8Array, printer?: PairedPrinter | null): Promise<void> {
  if (!ThermalPrinter) throw new PrinterError('Versi aplikasi ini belum mendukung printer Bluetooth.');
  const target = printer ?? (await printerService.getSaved());
  if (!target) throw new PrinterError('Belum ada printer yang dipilih. Pilih printer di Pengaturan.');
  await ensurePermission();
  try {
    await ThermalPrinter.print(target.address, toBase64(bytes));
  } catch (error) {
    throw new PrinterError(messageOf(error));
  }
}

export const printerService = {
  /** true hanya di APK Android yang memuat modul printer. */
  isSupported(): boolean {
    return Platform.OS === 'android' && !!ThermalPrinter;
  },

  async getSaved(): Promise<PairedPrinter | null> {
    try {
      const raw = await AsyncStorage.getItem(PRINTER_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed.address === 'string' ? parsed : null;
    } catch {
      return null;
    }
  },

  /** Cetak struk lewat Bluetooth bila didukung dan sudah ada printer terpilih. */
  async isReady(): Promise<boolean> {
    return this.isSupported() && !!(await this.getSaved());
  },

  async save(printer: PairedPrinter): Promise<void> {
    await AsyncStorage.setItem(PRINTER_KEY, JSON.stringify({ address: printer.address, name: printer.name }));
  },

  async clear(): Promise<void> {
    await AsyncStorage.removeItem(PRINTER_KEY);
  },

  /** Perangkat yang sudah dipasangkan di pengaturan Bluetooth Android. */
  async listPaired(): Promise<PairedPrinter[]> {
    if (!ThermalPrinter) throw new PrinterError('Versi aplikasi ini belum mendukung printer Bluetooth.');
    await ensurePermission();
    try {
      const devices = await ThermalPrinter.getPairedDevices();
      return [...devices].sort((a, b) => a.name.localeCompare(b.name));
    } catch (error) {
      throw new PrinterError(messageOf(error));
    }
  },

  async printReceipt(doc: ReceiptDoc): Promise<void> {
    await send(buildReceipt(doc, await paperWidth()));
  },

  async printSlip(outletName: string, title: string, rows: SlipLine[], footer: string[]): Promise<void> {
    await send(buildSlip(outletName, title, rows, footer, await paperWidth()));
  },

  async printTest(outletName: string, printer?: PairedPrinter): Promise<void> {
    await send(buildTestPage(outletName, await paperWidth()), printer);
  },
};
