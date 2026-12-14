import * as XLSX from 'xlsx';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../config/supabase';

const STORAGE_KEY_LAST_BACKUP = '@barberease_last_backup_timestamp';

export interface BackupResult {
  success: boolean;
  message: string;
  totalTransactions?: number;
  totalCustomers?: number;
  totalProducts?: number;
}

class BackupService {
  /**
   * Mengambil semua data outlet dari database
   */
  async fetchFullOutletData(outletId: string) {
    const [
      outletRes,
      profilesRes,
      prodRes,
      custRes,
      txRes,
      txItemsRes,
      expRes,
      attRes,
      bookRes,
    ] = await Promise.all([
      supabase.from('outlets').select('*').eq('id', outletId).single(),
      supabase.from('profiles').select('*').eq('outlet_id', outletId),
      supabase.from('products_services').select('*').eq('outlet_id', outletId),
      supabase.from('customers').select('*').eq('outlet_id', outletId),
      supabase.from('transactions').select('*').eq('outlet_id', outletId),
      supabase.from('transaction_items').select('*'),
      supabase.from('expenses').select('*').eq('outlet_id', outletId),
      supabase.from('attendance').select('*').eq('outlet_id', outletId),
      supabase.from('bookings').select('*').eq('outlet_id', outletId),
    ]);

    return {
      outlet: outletRes.data,
      profiles: profilesRes.data || [],
      products: prodRes.data || [],
      customers: custRes.data || [],
      transactions: txRes.data || [],
      transactionItems: txItemsRes.data || [],
      expenses: expRes.data || [],
      attendance: attRes.data || [],
      bookings: bookRes.data || [],
    };
  }

  /**
   * Ekspor Cadangan Lengkap ke Berkas Excel (.xlsx) Multi-Sheet
   */
  async exportFullExcelBackup(outletId: string, outletName: string): Promise<BackupResult> {
    try {
      const data = await this.fetchFullOutletData(outletId);
      const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');

      // 1. Buat Workbook
      const wb = XLSX.utils.book_new();

      // Sheet 1: Transaksi
      const txSheet = XLSX.utils.json_to_sheet(data.transactions);
      XLSX.utils.book_append_sheet(wb, txSheet, 'Transaksi');

      // Sheet 2: Item Transaksi
      const itemsSheet = XLSX.utils.json_to_sheet(data.transactionItems);
      XLSX.utils.book_append_sheet(wb, itemsSheet, 'Rincian Item');

      // Sheet 3: Layanan & Produk
      const prodSheet = XLSX.utils.json_to_sheet(data.products);
      XLSX.utils.book_append_sheet(wb, prodSheet, 'Katalog Produk');

      // Sheet 4: Pelanggan
      const custSheet = XLSX.utils.json_to_sheet(data.customers);
      XLSX.utils.book_append_sheet(wb, custSheet, 'Pelanggan');

      // Sheet 5: Pengeluaran
      const expSheet = XLSX.utils.json_to_sheet(data.expenses);
      XLSX.utils.book_append_sheet(wb, expSheet, 'Pengeluaran');

      // Sheet 6: Presensi Karyawan
      const attSheet = XLSX.utils.json_to_sheet(data.attendance);
      XLSX.utils.book_append_sheet(wb, attSheet, 'Presensi');

      const fileName = `Backup_${outletName.replace(/\s+/g, '_')}_${dateStr}.xlsx`;

      // Simpan & Bagikan
      if (Platform.OS === 'web') {
        XLSX.writeFile(wb, fileName);
      } else {
        const wbout = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
        const baseDir = FileSystem.cacheDirectory || '';
        const filePath = `${baseDir}${fileName}`;
        await FileSystem.writeAsStringAsync(filePath, wbout, {
          encoding: FileSystem.EncodingType.Base64,
        });
        await Sharing.shareAsync(filePath, {
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          dialogTitle: 'Unduh Cadangan Database Toko (Excel)',
          UTI: 'com.microsoft.excel.xlsx',
        });
      }

      await AsyncStorage.setItem(STORAGE_KEY_LAST_BACKUP, new Date().toISOString());

      return {
        success: true,
        message: 'Cadangan Excel berhasil diunduh.',
        totalTransactions: data.transactions.length,
        totalCustomers: data.customers.length,
        totalProducts: data.products.length,
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || 'Gagal membuat cadangan database.',
      };
    }
  }

  /**
   * Dapatkan Waktu Terakhir Backup
   */
  async getLastBackupTimestamp(): Promise<string | null> {
    return AsyncStorage.getItem(STORAGE_KEY_LAST_BACKUP);
  }
}

export const backupService = new BackupService();
