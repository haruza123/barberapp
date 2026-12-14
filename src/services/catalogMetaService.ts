import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Category,
  ProductService,
  Profile,
  Customer,
  TargetGender,
  BarberGenderScope,
  ServiceVariant,
  ServiceAddon,
  PromoVoucher,
} from '../types';

const META_STORAGE_PREFIX = '@barberease_catalog_meta_v2_';

export const GENDER_SEGMENTS: {
  value: TargetGender;
  label: string;
  shortLabel: string;
  subtitle: string;
  icon: string;
  color: string;
  bg: string;
}[] = [
  {
    value: 'male',
    label: 'Pria (Gentlemen)',
    shortLabel: 'Pria',
    subtitle: 'Haircut, Fade, Shave & Grooming Pria',
    icon: 'face-man',
    color: '#2563EB',
    bg: '#DBEAFE',
  },
  {
    value: 'female',
    label: 'Wanita (Ladies)',
    shortLabel: 'Wanita',
    subtitle: 'Ladies Cut, Blow, Coloring, Smoothing & Spa',
    icon: 'face-woman',
    color: '#DB2777',
    bg: '#FCE7F3',
  },
  {
    value: 'kids',
    label: 'Anak-anak (Kids)',
    shortLabel: 'Anak',
    subtitle: 'Potong Rambut & Styling Anak Laki/Perempuan',
    icon: 'human-child',
    color: '#D97706',
    bg: '#FEF3C7',
  },
  {
    value: 'unisex',
    label: 'Unisex / Semua',
    shortLabel: 'Unisex',
    subtitle: 'Layanan Umum, Treatment & Paket Gabungan',
    icon: 'account-multiple-outline',
    color: '#059669',
    bg: '#D1FAE5',
  },
];

export const CATEGORY_ICON_OPTIONS: { label: string; icon: string }[] = [
  { label: 'Gunting / Cukur', icon: 'content-cut' },
  { label: 'Pisau Cukur / Shave', icon: 'razor-double-edge' },
  { label: 'Pewarnaan / Coloring', icon: 'palette-outline' },
  { label: 'Hair Spa / Creambath', icon: 'spa-outline' },
  { label: 'Hair Dryer / Styling', icon: 'hair-dryer-outline' },
  { label: 'Kilau / Smoothing', icon: 'auto-fix' },
  { label: 'Wajah / Facial', icon: 'face-man-shimmer' },
  { label: 'Paket VIP / Crown', icon: 'crown-outline' },
  { label: 'Produk / Botol', icon: 'bottle-tonic-outline' },
  { label: 'Paket Bundling', icon: 'gift-outline' },
];

export const DEFAULT_FACILITY_OPTIONS = [
  'Konsultasi Gaya Rambut',
  'Cuci Rambut (Hair Wash)',
  'Pijat Kepala & Bahu',
  'Handuk Hangat (Hot Towel)',
  'Hair Tonic / Vitamin',
  'Styling Pomade / Clay',
  'Blow Dry & Catok',
  'Minuman Gratis (Free Drink)',
];

export const BARBER_TIER_OPTIONS = [
  'Junior Barber',
  'Senior Barber',
  'Master Barber',
  'Ladies Hair Stylist',
  'Senior Colorist & Perming',
];

export const BARBER_SPECIALTY_OPTIONS = [
  'Taper & Skin Fade',
  'Classic Gentlemen Cut',
  'Korean Two-Block & Comma',
  'Beard Sculpting & Hot Shave',
  'Ladies Layer & Butterfly Cut',
  'Balayage & Bleaching',
  'Smoothing & Keratin',
  'Kids Friendly Barber',
  'Hair Spa & Scalp Massage',
];

export const DAYS_OF_WEEK_ID = [
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
  'Minggu',
];

interface OutletLocalMeta {
  categories: Record<string, Partial<Category>>;
  services: Record<string, Partial<ProductService>>;
  barbers: Record<string, Partial<Profile>>;
  customers: Record<string, Partial<Customer>>;
  promos: PromoVoucher[];
}

// Versi lama mengisi tiga promo contoh ke setiap perangkat. Promo itu bukan buatan pemilik,
// jadi dibuang saat data lokal dimuat.
const LEGACY_SAMPLE_PROMO_IDS = new Set(['promo-gentlemen-15', 'promo-ladies-glow', 'promo-hemat-20rb']);

export function getGenderMeta(gender?: TargetGender | string | null) {
  return (
    GENDER_SEGMENTS.find((g) => g.value === gender) ||
    GENDER_SEGMENTS.find((g) => g.value === 'unisex')!
  );
}

/**
 * Menebak gender & ikon secara cerdas berdasarkan nama kategori/layanan
 * jika data lama di database belum memiliki kolom target_gender.
 */
export function inferGenderFromName(name: string): TargetGender {
  const lower = (name || '').toLowerCase();
  if (
    lower.includes('wanita') ||
    lower.includes('perempuan') ||
    lower.includes('ladies') ||
    lower.includes('woman') ||
    lower.includes('smoothing') ||
    lower.includes('balayage') ||
    lower.includes('blow') ||
    lower.includes('hijab') ||
    lower.includes('kutek') ||
    lower.includes('nail')
  ) {
    return 'female';
  }
  if (
    lower.includes('anak') ||
    lower.includes('kids') ||
    lower.includes('junior') ||
    lower.includes('bocil')
  ) {
    return 'kids';
  }
  if (
    lower.includes('pria') ||
    lower.includes('laki') ||
    lower.includes('gentle') ||
    lower.includes('barber') ||
    lower.includes('jenggot') ||
    lower.includes('kumis') ||
    lower.includes('beard') ||
    lower.includes('shave') ||
    lower.includes('fade') ||
    lower.includes('pomade')
  ) {
    return 'male';
  }
  return 'unisex';
}

export function inferIconFromName(name: string, type: 'service' | 'product' = 'service'): string {
  if (type === 'product') return 'bottle-tonic-outline';
  const lower = (name || '').toLowerCase();
  if (lower.includes('jenggot') || lower.includes('kumis') || lower.includes('shave') || lower.includes('beard')) {
    return 'razor-double-edge';
  }
  if (lower.includes('warna') || lower.includes('color') || lower.includes('bleach') || lower.includes('semir')) {
    return 'palette-outline';
  }
  if (lower.includes('spa') || lower.includes('creambath') || lower.includes('mask') || lower.includes('pijat') || lower.includes('treat')) {
    return 'spa-outline';
  }
  if (lower.includes('smooth') || lower.includes('keratin') || lower.includes('perm')) {
    return 'auto-fix';
  }
  if (lower.includes('blow') || lower.includes('styling') || lower.includes('catok')) {
    return 'hair-dryer-outline';
  }
  if (lower.includes('paket') || lower.includes('vip') || lower.includes('complete')) {
    return 'crown-outline';
  }
  return 'content-cut';
}

export function inferCategoryGroupFromServiceName(name: string, gender: TargetGender): string {
  const lower = (name || '').toLowerCase();
  if (lower.includes('jenggot') || lower.includes('kumis') || lower.includes('shave') || lower.includes('beard')) {
    return 'Cukur Jenggot & Shaving';
  }
  if (lower.includes('warna') || lower.includes('color') || lower.includes('bleach') || lower.includes('balayage') || lower.includes('semir')) {
    return gender === 'female' ? 'Pewarnaan & Balayage Wanita' : 'Pewarnaan Rambut (Coloring)';
  }
  if (lower.includes('smooth') || lower.includes('keratin') || lower.includes('perm')) {
    return 'Smoothing, Keratin & Perming';
  }
  if (lower.includes('spa') || lower.includes('creambath') || lower.includes('mask') || lower.includes('treat') || lower.includes('facial')) {
    return gender === 'female' ? 'Creambath & Hair Spa Wanita' : 'Hair Spa & Perawatan Wajah';
  }
  if (lower.includes('paket') || lower.includes('vip') || lower.includes('lengkap')) {
    return 'Paket Grooming & Bundling';
  }
  if (gender === 'female') return 'Potong & Styling Rambut Wanita';
  if (gender === 'kids') return 'Potong Rambut Anak (Kids)';
  return 'Potong Rambut Pria (Haircut)';
}

/**
 * Detail layanan apa adanya. Tidak ada deskripsi, varian, add-on, label, atau harga coret yang
 * dikarang: yang kosong di data tetap kosong di layar.
 */
function storedServiceDetails(item: ProductService) {
  return {
    description: item.description || null,
    service_includes: Array.isArray(item.service_includes) ? item.service_includes : [],
    variants: Array.isArray(item.variants) ? item.variants : [],
    addons: Array.isArray(item.addons) ? item.addons : [],
    badge_text: item.badge_text ?? null,
    original_price: item.original_price ?? null,
  };
}

class CatalogMetaService {
  private cache: Record<string, OutletLocalMeta> = {};

  private async loadOutletMeta(outletId: string): Promise<OutletLocalMeta> {
    if (!outletId) {
      return { categories: {}, services: {}, barbers: {}, customers: {}, promos: [] };
    }
    if (this.cache[outletId]) return this.cache[outletId];
    try {
      const raw = await AsyncStorage.getItem(`${META_STORAGE_PREFIX}${outletId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.cache[outletId] = {
          categories: parsed.categories || {},
          services: parsed.services || {},
          barbers: parsed.barbers || {},
          customers: parsed.customers || {},
          promos: (Array.isArray(parsed.promos) ? (parsed.promos as PromoVoucher[]) : []).filter(
            (promo) => !LEGACY_SAMPLE_PROMO_IDS.has(promo.id)
          ),
        };
        return this.cache[outletId];
      }
    } catch {
      // ignore storage error
    }
    const initial: OutletLocalMeta = {
      categories: {},
      services: {},
      barbers: {},
      customers: {},
      promos: [],
    };
    this.cache[outletId] = initial;
    return initial;
  }

  private async saveOutletMeta(outletId: string, meta: OutletLocalMeta): Promise<void> {
    if (!outletId) return;
    this.cache[outletId] = meta;
    try {
      await AsyncStorage.setItem(`${META_STORAGE_PREFIX}${outletId}`, JSON.stringify(meta));
    } catch {
      // ignore storage error
    }
  }

  async saveCategoryMeta(outletId: string, categoryId: string, data: Partial<Category>): Promise<void> {
    const meta = await this.loadOutletMeta(outletId);
    meta.categories[categoryId] = { ...(meta.categories[categoryId] || {}), ...data };
    await this.saveOutletMeta(outletId, meta);
  }

  async saveServiceMeta(outletId: string, serviceId: string, data: Partial<ProductService>): Promise<void> {
    const meta = await this.loadOutletMeta(outletId);
    meta.services[serviceId] = { ...(meta.services[serviceId] || {}), ...data };
    await this.saveOutletMeta(outletId, meta);
  }

  async saveBarberMeta(outletId: string, barberId: string, data: Partial<Profile>): Promise<void> {
    const meta = await this.loadOutletMeta(outletId);
    meta.barbers[barberId] = { ...(meta.barbers[barberId] || {}), ...data };
    await this.saveOutletMeta(outletId, meta);
  }

  async saveCustomerMeta(outletId: string, customerId: string, data: Partial<Customer>): Promise<void> {
    const meta = await this.loadOutletMeta(outletId);
    meta.customers[customerId] = { ...(meta.customers[customerId] || {}), ...data };
    await this.saveOutletMeta(outletId, meta);
  }

  async getPromos(outletId: string): Promise<PromoVoucher[]> {
    const meta = await this.loadOutletMeta(outletId);
    return meta.promos;
  }

  async savePromo(outletId: string, promo: PromoVoucher): Promise<PromoVoucher[]> {
    const meta = await this.loadOutletMeta(outletId);
    const idx = meta.promos.findIndex((p) => p.id === promo.id || p.code.toUpperCase() === promo.code.toUpperCase());
    if (idx >= 0) {
      meta.promos[idx] = promo;
    } else {
      meta.promos.unshift(promo);
    }
    await this.saveOutletMeta(outletId, meta);
    return meta.promos;
  }

  async deletePromo(outletId: string, promoId: string): Promise<PromoVoucher[]> {
    const meta = await this.loadOutletMeta(outletId);
    meta.promos = meta.promos.filter((p) => p.id !== promoId);
    await this.saveOutletMeta(outletId, meta);
    return meta.promos;
  }

  async enrichCategories(
    outletIdOrCategories: string | Category[],
    categoriesArg: Category[] = [],
    servicesArg: ProductService[] = []
  ): Promise<Category[]> {
    const outletId =
      typeof outletIdOrCategories === 'string'
        ? outletIdOrCategories
        : outletIdOrCategories[0]?.outlet_id || servicesArg[0]?.outlet_id || 'default';
    const categories = typeof outletIdOrCategories === 'string' ? categoriesArg : outletIdOrCategories;
    const services = typeof outletIdOrCategories === 'string' ? servicesArg : (categoriesArg as unknown as ProductService[]) || [];

    const meta = await this.loadOutletMeta(outletId);

    // Map existing categories with inferred/stored metadata
    const mappedExisting: Category[] = categories.map((cat, idx) => {
      const local = meta.categories[cat.id] || {};
      const lower = (cat.name || '').toLowerCase();
      let inferredGender: TargetGender = inferGenderFromName(cat.name);
      if (lower === 'potong rambut') inferredGender = 'male';
      if (lower === 'treatment') inferredGender = 'female';

      const target_gender: TargetGender =
        (cat.target_gender && cat.target_gender !== 'unisex' ? cat.target_gender : undefined) ||
        local.target_gender ||
        cat.target_gender ||
        inferredGender;
      const icon_name = cat.icon_name || local.icon_name || inferIconFromName(cat.name, cat.type);
      const sort_order = typeof cat.sort_order === 'number' ? cat.sort_order : (local.sort_order ?? idx);
      const is_active = cat.is_active ?? local.is_active ?? true;
      return {
        ...cat,
        target_gender,
        icon_name,
        sort_order,
        is_active,
      };
    });

    const combined = [...mappedExisting];

    // Jika ada service yang menunjuk ke category_id yang belum ada di daftar (misal karena RLS anon), tambahkan juga
    const catIdSet = new Set(combined.map((c) => c.id));
    services.forEach((svc, idx) => {
      if (svc.category_id && !catIdSet.has(svc.category_id)) {
        const g = svc.target_gender || meta.services[svc.id]?.target_gender || inferGenderFromName(svc.name);
        const groupName = inferCategoryGroupFromServiceName(svc.name, g);
        catIdSet.add(svc.category_id);
        combined.push({
          id: svc.category_id,
          outlet_id: outletId,
          name: groupName,
          type: svc.type,
          target_gender: g,
          icon_name: inferIconFromName(groupName, svc.type),
          sort_order: idx,
          is_active: true,
          created_at: new Date().toISOString(),
        });
      }
    });

    return combined.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  }

  async enrichProducts(
    outletIdOrItems: string | ProductService[],
    itemsArg: ProductService[] | Category[] = [],
    enrichedCategoriesArg: Category[] = []
  ): Promise<ProductService[]> {
    if (typeof outletIdOrItems === 'string') {
      return this.enrichServices(outletIdOrItems, itemsArg as ProductService[], enrichedCategoriesArg);
    }
    const outletId = outletIdOrItems[0]?.outlet_id || (itemsArg as Category[])[0]?.outlet_id || 'default';
    return this.enrichServices(outletId, outletIdOrItems, itemsArg as Category[]);
  }

  async enrichServices(
    outletId: string,
    items: ProductService[],
    enrichedCategories: Category[] = []
  ): Promise<ProductService[]> {
    const meta = await this.loadOutletMeta(outletId);
    const catMap = new Map(enrichedCategories.map((c) => [c.id, c]));

    const mappedItems: ProductService[] = items.map((rawItem) => {
      const item = rawItem;

      const local = meta.services[item.id] || {};
      const linkedCat = item.category_id ? catMap.get(item.category_id) : undefined;
      const lowerName = (item.name || '').toLowerCase();

      let inferredGender: TargetGender = inferGenderFromName(item.name);
      if (lowerName.includes('creambath') || lowerName.includes('hair mask')) {
        inferredGender = 'female';
      }

      const target_gender: TargetGender =
        (item.target_gender && item.target_gender !== 'unisex' ? item.target_gender : undefined) ||
        local.target_gender ||
        (linkedCat?.target_gender && linkedCat.target_gender !== 'unisex' ? linkedCat.target_gender : undefined) ||
        item.target_gender ||
        inferredGender;

      // Bila item belum punya category_id atau menunjuk kategori generik, tautkan ke kategori spesifik yang sesuai
      let category_id = item.category_id || local.category_id || null;
      if ((!category_id || !catMap.has(category_id)) && enrichedCategories.length > 0) {
        const expectedGroupName = inferCategoryGroupFromServiceName(item.name, target_gender);
        const matchedCat =
          enrichedCategories.find((c) => c.name.toLowerCase() === expectedGroupName.toLowerCase()) ||
          enrichedCategories.find((c) => c.type === item.type && c.target_gender === target_gender);
        if (matchedCat) category_id = matchedCat.id;
      }

      const defaults = storedServiceDetails({ ...item, ...local });

      return {
        ...item,
        ...local,
        id: item.id,
        name: item.name,
        price: local.price ?? item.price,
        cost_price: item.cost_price,
        stock: item.stock,
        type: item.type,
        category_id,
        target_gender,
        description: item.description || local.description || defaults.description,
        service_includes:
          (Array.isArray(item.service_includes) && item.service_includes.length > 0 ? item.service_includes : undefined) ||
          (Array.isArray(local.service_includes) && local.service_includes.length > 0 ? local.service_includes : undefined) ||
          defaults.service_includes,
        variants:
          (Array.isArray(item.variants) && item.variants.length > 0 ? item.variants : undefined) ||
          (Array.isArray(local.variants) && local.variants.length > 0 ? local.variants : undefined) ||
          defaults.variants,
        addons:
          (Array.isArray(item.addons) && item.addons.length > 0 ? item.addons : undefined) ||
          (Array.isArray(local.addons) && local.addons.length > 0 ? local.addons : undefined) ||
          defaults.addons,
        badge_text: item.badge_text ?? local.badge_text ?? defaults.badge_text,
        original_price: item.original_price ?? local.original_price ?? defaults.original_price,
        sku: item.sku || local.sku || null,
        brand: item.brand || local.brand || null,
      };
    });

    return mappedItems;
  }

  async enrichBarbers(outletIdOrBarbers: string | Profile[], barbersArg: Profile[] = []): Promise<Profile[]> {
    const outletId =
      typeof outletIdOrBarbers === 'string'
        ? outletIdOrBarbers
        : outletIdOrBarbers[0]?.outlet_id || 'default';
    const barbers = typeof outletIdOrBarbers === 'string' ? barbersArg : outletIdOrBarbers;
    const meta = await this.loadOutletMeta(outletId);
    return barbers.map((b) => {
      const local = meta.barbers[b.id] || {};
      return {
        ...b,
        ...local,
        id: b.id,
        name: b.name,
        tier: b.tier || local.tier || null,
        serves_gender: b.serves_gender || local.serves_gender || 'all',
        specialties:
          (Array.isArray(b.specialties) && b.specialties.length > 0 ? b.specialties : undefined) ||
          (Array.isArray(local.specialties) ? local.specialties : undefined) ||
          [],
        off_days:
          (Array.isArray(b.off_days) ? b.off_days : undefined) ||
          (Array.isArray(local.off_days) ? local.off_days : undefined) ||
          [],
        bio: b.bio || local.bio || null,
        // Rating hanya dari ulasan yang tersimpan di server.
        rating_avg: b.rating_avg,
        rating_count: b.rating_count ?? 0,
      };
    });
  }

  async enrichCustomers(outletIdOrCustomers: string | Customer[], customersArg: Customer[] = []): Promise<Customer[]> {
    const outletId =
      typeof outletIdOrCustomers === 'string'
        ? outletIdOrCustomers
        : outletIdOrCustomers[0]?.outlet_id || 'default';
    const customers = typeof outletIdOrCustomers === 'string' ? customersArg : outletIdOrCustomers;
    const meta = await this.loadOutletMeta(outletId);
    return customers.map((c) => {
      const local = meta.customers[c.id] || {};
      const gender = c.gender || local.gender || 'male';
      const pts = typeof c.loyalty_points === 'number' ? c.loyalty_points : (local.loyalty_points ?? 0);
      const tier =
        c.tier ||
        local.tier ||
        (pts >= 500 ? 'VIP' : pts >= 250 ? 'Gold' : pts >= 100 ? 'Silver' : 'Bronze');
      return {
        ...c,
        ...local,
        id: c.id,
        name: c.name,
        gender: gender === 'unisex' ? 'male' : gender,
        loyalty_points: pts,
        tier,
        haircut_notes: c.haircut_notes || local.haircut_notes || null,
      };
    });
  }
}

export const catalogMetaService = new CatalogMetaService();

/**
 * Contoh katalog (Pria, Wanita, Anak & Produk). Hanya masuk ke database bila pemilik menekan
 * tombol isi katalog di Kelola Kategori / Kelola Produk; tidak pernah ditampilkan otomatis.
 */
export const SALON_BARBER_PRESET_CATEGORIES: {
  name: string;
  type: 'service' | 'product';
  target_gender: TargetGender;
  icon_name: string;
  sort_order: number;
}[] = [
  { name: 'Haircut & Styling Pria', type: 'service', target_gender: 'male', icon_name: 'content-cut', sort_order: 1 },
  { name: 'Beard, Kumis & Hot Shave', type: 'service', target_gender: 'male', icon_name: 'razor-double-edge', sort_order: 2 },
  { name: 'Hair Coloring & Perming Pria', type: 'service', target_gender: 'male', icon_name: 'palette-outline', sort_order: 3 },
  { name: 'Potong & Blow Styling Wanita', type: 'service', target_gender: 'female', icon_name: 'hair-dryer-outline', sort_order: 4 },
  { name: 'Coloring & Balayage Wanita', type: 'service', target_gender: 'female', icon_name: 'palette-outline', sort_order: 5 },
  { name: 'Smoothing, Keratin & Spa Wanita', type: 'service', target_gender: 'female', icon_name: 'spa-outline', sort_order: 6 },
  { name: 'Potong Rambut Anak (Kids)', type: 'service', target_gender: 'kids', icon_name: 'content-cut', sort_order: 7 },
  { name: 'Paket Bundling & Treatment', type: 'service', target_gender: 'unisex', icon_name: 'crown-outline', sort_order: 8 },
  { name: 'Pomade, Tonic & Hair Care', type: 'product', target_gender: 'unisex', icon_name: 'bottle-tonic-outline', sort_order: 9 },
];

export const SALON_BARBER_PRESET_SERVICES: {
  name: string;
  categoryName: string;
  target_gender: TargetGender;
  type: 'service' | 'product';
  price: number;
  original_price: number | null;
  cost_price: number;
  duration: number;
  badge_text: string | null;
  description: string;
  service_includes: string[];
  variants: ServiceVariant[];
  addons: ServiceAddon[];
}[] = [
  {
    name: 'Gentlemen Signature Haircut',
    categoryName: 'Haircut & Styling Pria',
    target_gender: 'male',
    type: 'service',
    price: 55000,
    original_price: 70000,
    cost_price: 10000,
    duration: 45,
    badge_text: 'Best Seller',
    description: 'Potong rambut pria lengkap dengan cuci rambut, pijat kepala & bahu, handuk hangat, dan styling pomade.',
    service_includes: ['Konsultasi Gaya Rambut', 'Cuci Rambut (Hair Wash)', 'Pijat Kepala & Bahu', 'Handuk Hangat (Hot Towel)', 'Styling Pomade / Clay'],
    variants: [
      { id: 'v-gen-reg', name: 'Senior Barber', price: 55000, duration: 45 },
      { id: 'v-gen-mas', name: 'Master Barber', price: 75000, duration: 45 },
    ],
    addons: [
      { id: 'a-blackmask', name: '+ Black Peel-Off Mask', price: 25000, duration: 15 },
      { id: 'a-earcandle', name: '+ Ear Candle / Eye Mask', price: 20000, duration: 10 },
    ],
  },
  {
    name: 'Korean Comma / Two-Block Cut',
    categoryName: 'Haircut & Styling Pria',
    target_gender: 'male',
    type: 'service',
    price: 65000,
    original_price: null,
    cost_price: 12000,
    duration: 45,
    badge_text: 'Tren Korea',
    description: 'Potongan tekstur Korea (Two-Block / Comma Hair) menggunakan teknik gunting tekstur & down-perm ringan.',
    service_includes: ['Konsultasi Gaya Rambut', 'Cuci Rambut (Hair Wash)', 'Blow Dry & Catok Tekstur', 'Hair Tonic / Vitamin'],
    variants: [
      { id: 'v-kor-cut', name: 'Cut + Blow Styling', price: 65000, duration: 45 },
      { id: 'v-kor-perm', name: 'Cut + Down Perm Samping', price: 135000, duration: 75 },
    ],
    addons: [
      { id: 'a-vit', name: '+ Vitamin Serum Korea', price: 20000, duration: 5 },
    ],
  },
  {
    name: 'Royal Hot Towel Beard Shave',
    categoryName: 'Beard, Kumis & Hot Shave',
    target_gender: 'male',
    type: 'service',
    price: 35000,
    original_price: null,
    cost_price: 8000,
    duration: 25,
    badge_text: null,
    description: 'Merapikan atau mencukur bersih jenggot & kumis dengan uap handuk hangat dan aftershave balm dingin.',
    service_includes: ['Handuk Hangat (Hot Towel)', 'Shaving Foam Premium', 'Aftershave Soothing Balm'],
    variants: [
      { id: 'v-shave-trim', name: 'Beard Trim & Shaping', price: 35000, duration: 25 },
      { id: 'v-shave-full', name: 'Full Clean Razor Shave', price: 45000, duration: 30 },
    ],
    addons: [],
  },
  {
    name: 'Men Fashion Hair Coloring',
    categoryName: 'Hair Coloring & Perming Pria',
    target_gender: 'male',
    type: 'service',
    price: 150000,
    original_price: 185000,
    cost_price: 45000,
    duration: 90,
    badge_text: 'Promo',
    description: 'Pewarnaan rambut pria (Ash Grey, Blue Black, Chestnut Brown, atau Highlight) dengan proteksi kulit kepala.',
    service_includes: ['Konsultasi Gaya Rambut', 'Cuci Rambut (Hair Wash)', 'Hair Tonic / Vitamin', 'Blow Dry & Catok'],
    variants: [
      { id: 'v-mcol-basic', name: 'Basic Brown / Black (Tanpa Bleach)', price: 150000, duration: 75 },
      { id: 'v-mcol-ash', name: 'Fashion Color + 1x Bleaching', price: 250000, duration: 120 },
    ],
    addons: [
      { id: 'a-plex', name: '+ Olaplex / Bond Protector', price: 50000, duration: 10 },
    ],
  },
  {
    name: 'Ladies Butterfly / Layer Haircut & Blow',
    categoryName: 'Potong & Blow Styling Wanita',
    target_gender: 'female',
    type: 'service',
    price: 85000,
    original_price: 110000,
    cost_price: 18000,
    duration: 60,
    badge_text: 'Best Seller Wanita',
    description: 'Potong rambut khusus perempuan (Layer, Butterfly Cut, Bob, Curtain Bangs) sudah termasuk cuci, vitamin & blow dry.',
    service_includes: ['Konsultasi Gaya Rambut', 'Cuci Rambut (Hair Wash)', 'Hair Tonic / Vitamin', 'Blow Dry & Catok'],
    variants: [
      { id: 'v-lcut-short', name: 'Pendek / Sebahu (Short - Medium)', price: 85000, duration: 60 },
      { id: 'v-lcut-long', name: 'Panjang / Tebal (Long Hair)', price: 105000, duration: 75 },
    ],
    addons: [
      { id: 'a-curly', name: '+ Styling Curly / Korean Wave', price: 30000, duration: 15 },
      { id: 'a-spa-mini', name: '+ Express Hair Mask 15 Menit', price: 45000, duration: 15 },
    ],
  },
  {
    name: 'Ladies Balayage / Full Hair Coloring',
    categoryName: 'Coloring & Balayage Wanita',
    target_gender: 'female',
    type: 'service',
    price: 220000,
    original_price: 280000,
    cost_price: 65000,
    duration: 120,
    badge_text: 'Favorit Ladies',
    description: 'Pewarnaan rambut wanita profesional dengan pilihan Full Color, Highlight, atau French Balayage.',
    service_includes: ['Konsultasi Gaya Rambut', 'Cuci Rambut (Hair Wash)', 'Hair Tonic / Vitamin', 'Blow Dry & Catok', 'Minuman Gratis (Free Drink)'],
    variants: [
      { id: 'v-fcol-s', name: 'Short Hair (Di Atas Bahu)', price: 220000, duration: 90 },
      { id: 'v-fcol-m', name: 'Medium Hair (Sebahu - Punggung Atas)', price: 295000, duration: 120 },
      { id: 'v-fcol-l', name: 'Long Hair (Sepunggung / Ekstra Tebal)', price: 375000, duration: 150 },
    ],
    addons: [
      { id: 'a-keratin-amp', name: '+ Ampul Keratin Gloss', price: 45000, duration: 10 },
    ],
  },
  {
    name: 'Ladies Keratin Smoothing & Creambath Spa',
    categoryName: 'Smoothing, Keratin & Spa Wanita',
    target_gender: 'female',
    type: 'service',
    price: 120000,
    original_price: null,
    cost_price: 30000,
    duration: 60,
    badge_text: null,
    description: 'Perawatan nutrisi rambut lembut berkilau disertai pijat kepala, leher & bahu serta steamer ozon.',
    service_includes: ['Cuci Rambut (Hair Wash)', 'Pijat Kepala & Bahu', 'Handuk Hangat (Hot Towel)', 'Hair Tonic / Vitamin', 'Blow Dry & Catok'],
    variants: [
      { id: 'v-fspa-cream', name: 'Aromatherapy Creambath Spa (60 mnt)', price: 120000, duration: 60 },
      { id: 'v-fspa-keratin', name: 'Brazilian Keratin Smooth Therapy (120 mnt)', price: 285000, duration: 120 },
    ],
    addons: [],
  },
  {
    name: 'Kids Neat & Fun Haircut',
    categoryName: 'Potong Rambut Anak (Kids)',
    target_gender: 'kids',
    type: 'service',
    price: 40000,
    original_price: null,
    cost_price: 5000,
    duration: 30,
    badge_text: 'Ramah Anak',
    description: 'Potong rambut anak usia 1–12 tahun (laki-laki & perempuan) dengan kapster sabar dan ramah anak.',
    service_includes: ['Konsultasi Gaya Rambut', 'Styling Pomade / Clay'],
    variants: [
      { id: 'v-kids-boy', name: 'Anak Laki-laki (Boys Cut)', price: 40000, duration: 30 },
      { id: 'v-kids-girl', name: 'Anak Perempuan (Girls Cut & Blow)', price: 50000, duration: 35 },
    ],
    addons: [
      { id: 'a-kids-wash', name: '+ Cuci Rambut Anak', price: 10000, duration: 10 },
    ],
  },
];
