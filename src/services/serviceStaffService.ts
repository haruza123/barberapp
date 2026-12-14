import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../config/supabase';

// Barber per layanan (migrasi 20261217). Layanan tanpa daftar boleh dikerjakan semua barber;
// layanan yang punya daftar hanya boleh dikerjakan barber di daftar itu. Server menolak
// transaksi yang melanggarnya, aplikasi hanya menyaring pilihan.

/** id layanan -> id barber yang ditugaskan. */
export type ServiceStaffMap = Record<string, string[]>;

interface Row {
  service_id: string;
  employee_id: string;
}

const cacheKey = (outletId: string) => `@barberease_service_staff_${outletId}`;

export function toServiceStaffMap(rows: Row[]): ServiceStaffMap {
  const map: ServiceStaffMap = {};
  for (const row of rows) {
    (map[row.service_id] ||= []).push(row.employee_id);
  }
  return map;
}

export function canServe(map: ServiceStaffMap, serviceId: string, employeeId: string): boolean {
  const assigned = map[serviceId];
  return !assigned || assigned.length === 0 || assigned.includes(employeeId);
}

/** Barber yang boleh mengerjakan semua layanan dalam daftar. */
export function staffForServices<T extends { id: string }>(
  map: ServiceStaffMap,
  serviceIds: string[],
  staff: T[],
): T[] {
  return staff.filter((person) => serviceIds.every((id) => canServe(map, id, person.id)));
}

export const serviceStaffService = {
  /** Untuk kasir: dari server, atau salinan terakhir bila sedang luring. Kosong sebelum migrasi. */
  async load(outletId: string): Promise<ServiceStaffMap> {
    const { data, error } = await supabase
      .from('service_employees')
      .select('service_id, employee_id')
      .eq('outlet_id', outletId);
    if (error) {
      try {
        const raw = await AsyncStorage.getItem(cacheKey(outletId));
        return raw ? (JSON.parse(raw) as ServiceStaffMap) : {};
      } catch {
        return {};
      }
    }
    const map = toServiceStaffMap((data || []) as Row[]);
    AsyncStorage.setItem(cacheKey(outletId), JSON.stringify(map)).catch(() => {});
    return map;
  },

  /** Untuk halaman booking pelanggan (tanpa login). Kosong sebelum migrasi. */
  async loadPublic(outletId: string): Promise<ServiceStaffMap> {
    const { data, error } = await supabase.rpc('get_public_service_employees', { p_outlet_id: outletId });
    return error ? {} : toServiceStaffMap((data || []) as Row[]);
  },

  /** Mengganti daftar barber sebuah layanan. Daftar kosong = semua barber boleh. */
  async save(serviceId: string, employeeIds: string[]): Promise<void> {
    const { error } = await supabase.rpc('set_service_employees', {
      p_service_id: serviceId,
      p_employee_ids: employeeIds,
    });
    if (error) throw error;
  },
};
