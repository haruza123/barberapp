import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { View, Alert, TouchableOpacity, Image, ScrollView, StyleSheet } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import * as ImagePicker from 'expo-image-picker';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { decode } from 'base64-arraybuffer';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { formatRupiah } from '../../constants/theme';
import { TYPE, FONTS } from '../../constants/typography';
import {
  ProductService,
  Category,
  InternalSupply,
  TargetGender,
  ServiceVariant,
  ServiceAddon,
} from '../../types';
import { ListScreenShell, EmptyState, Sheet, FormField, SkeletonRows } from '../../components';
import { StockSheet } from '../../components/StockSheet';
import { stockService, isLowStock, DEFAULT_MIN_STOCK } from '../../services/stockService';
import { serviceStaffService, ServiceStaffMap } from '../../services/serviceStaffService';
import {
  catalogMetaService,
  GENDER_SEGMENTS,
  DEFAULT_FACILITY_OPTIONS,
  SALON_BARBER_PRESET_CATEGORIES,
  SALON_BARBER_PRESET_SERVICES,
  getGenderMeta,
} from '../../services/catalogMetaService';

const BADGE_PRESETS = ['', 'Best Seller', 'Promo', 'Favorit Ladies', 'Tren Korea', 'Paket Hemat', 'Baru'];

export const ManageProducts: React.FC<{ navigation: any; route?: any }> = ({ navigation, route }) => {
  const { user, can } = useAuth();
  const { colors } = useAppTheme();
  const isOwner = user?.role === 'owner';

  const [items, setItems] = useState<ProductService[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [availableSupplies, setAvailableSupplies] = useState<InternalSupply[]>([]);
  const [bomRecipes, setBomRecipes] = useState<{ supply_id: string; quantity: number }[]>([]);
  const [loading, setLoading] = useState(false);
  const [seeding, setSeeding] = useState(false);

  // Level 1: Gender / Type Filter ('all' | 'male' | 'female' | 'kids' | 'unisex' | 'product')
  const [chip, setChip] = useState<string>(route?.params?.filterGender || 'all');
  // Level 2: Category Filter inside selected Gender
  const [selectedCatFilter, setSelectedCatFilter] = useState<string>(route?.params?.filterCategoryId || 'all');

  useEffect(() => {
    if (route?.params?.filterGender) setChip(route.params.filterGender);
    if (route?.params?.filterCategoryId) setSelectedCatFilter(route.params.filterCategoryId);
  }, [route?.params?.filterGender, route?.params?.filterCategoryId]);

  // Form state
  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [originalPrice, setOriginalPrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [type, setType] = useState<'service' | 'product'>('service');
  const [targetGender, setTargetGender] = useState<TargetGender>('male');
  const [stock, setStock] = useState('0');
  const [minStock, setMinStock] = useState(String(DEFAULT_MIN_STOCK));
  const [stockItem, setStockItem] = useState<ProductService | null>(null);
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  const [serviceStaff, setServiceStaff] = useState<ServiceStaffMap | null>(null);
  const [assignedStaff, setAssignedStaff] = useState<string[]>([]);
  const [commType, setCommType] = useState<'percentage' | 'fixed'>('percentage');
  const [commValue, setCommValue] = useState('10');
  const [catId, setCatId] = useState('');
  const [duration, setDuration] = useState('45');
  const [badgeText, setBadgeText] = useState('');
  const [description, setDescription] = useState('');
  const [serviceIncludes, setServiceIncludes] = useState<string[]>([]);
  const [variants, setVariants] = useState<ServiceVariant[]>([]);
  const [addons, setAddons] = useState<ServiceAddon[]>([]);
  const [sku, setSku] = useState('');
  const [brand, setBrand] = useState('');

  // Quick add inputs for variant & addon inside form
  const [newVarName, setNewVarName] = useState('');
  const [newVarPrice, setNewVarPrice] = useState('');
  const [newVarDur, setNewVarDur] = useState('45');
  const [newAddonName, setNewAddonName] = useState('');
  const [newAddonPrice, setNewAddonPrice] = useState('');

  const [imageUri, setImageUri] = useState<string | null>(null);
  const [existingImageUrl, setExistingImageUrl] = useState<string | null>(null);
  const [customImageUrlInput, setCustomImageUrlInput] = useState('');
  const [saving, setSaving] = useState(false);

  const fetchData = useCallback(async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const [itemsRes, catRes, supRes] = await Promise.all([
        supabase.from('products_services').select('*').eq('outlet_id', user.outlet_id).order('name'),
        supabase.from('categories').select('*').eq('outlet_id', user.outlet_id),
        supabase.from('internal_supplies').select('*').eq('outlet_id', user.outlet_id).order('name'),
      ]);
      const rawItems = (itemsRes.data as ProductService[]) || [];
      const rawCats = (catRes.data as Category[]) || [];
      const enrichedCats = await catalogMetaService.enrichCategories(user.outlet_id, rawCats, rawItems);
      const enrichedItems = await catalogMetaService.enrichServices(user.outlet_id, rawItems, enrichedCats);

      setCategories(enrichedCats);
      setItems(enrichedItems);
      setAvailableSupplies((supRes.data as InternalSupply[]) || []);

      // Barber per layanan: null bila tabelnya belum ada (migrasi belum dijalankan).
      const [staffRes, assignRes] = await Promise.all([
        supabase.from('profiles').select('id, name').eq('outlet_id', user.outlet_id).in('role', ['employee', 'cashier']).order('name'),
        supabase.from('service_employees').select('service_id, employee_id').eq('outlet_id', user.outlet_id),
      ]);
      setStaff((staffRes.data as { id: string; name: string }[]) || []);
      if (assignRes.error) {
        setServiceStaff(null);
      } else {
        const map: ServiceStaffMap = {};
        for (const row of assignRes.data || []) (map[row.service_id] ||= []).push(row.employee_id);
        setServiceStaff(map);
      }
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat data katalog.');
    } finally {
      setLoading(false);
    }
  }, [user?.outlet_id]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Categories matching current Level 1 chip
  const visibleCategories = useMemo(() => {
    return categories.filter((c) => {
      if (chip === 'all') return true;
      if (chip === 'product') return c.type === 'product';
      return c.type === 'service' && (c.target_gender === chip || c.target_gender === 'unisex');
    });
  }, [categories, chip]);

  const filtered = useMemo(() => {
    return items.filter((i) => {
      if (chip === 'product') {
        if (i.type !== 'product') return false;
      } else if (chip !== 'all') {
        if (i.type !== 'service') return false;
        if ((i.target_gender || 'unisex') !== chip) return false;
      }
      if (selectedCatFilter !== 'all' && i.category_id !== selectedCatFilter) {
        return false;
      }
      return true;
    });
  }, [items, chip, selectedCatFilter]);

  const maleServiceCount = items.filter((i) => i.type === 'service' && i.target_gender === 'male').length;
  const femaleServiceCount = items.filter((i) => i.type === 'service' && i.target_gender === 'female').length;
  const productCount = items.filter((i) => i.type === 'product').length;
  const lowStock = items.filter(isLowStock).length;

  const getCatName = (id: string | null) => {
    if (!id) return 'Tanpa Kategori';
    return categories.find((c) => c.id === id)?.name || 'Umum';
  };

  const openForm = async (item?: ProductService) => {
    if (item) {
      setEditId(item.id);
      setName(item.name);
      setPrice(item.price.toString());
      setOriginalPrice(item.original_price ? item.original_price.toString() : '');
      setCostPrice(item.cost_price.toString());
      setType(item.type);
      setTargetGender(item.target_gender || 'male');
      setStock(item.stock.toString());
      setMinStock(String(item.min_stock ?? DEFAULT_MIN_STOCK));
      setAssignedStaff(serviceStaff?.[item.id] || []);
      setCommType(item.commission_type);
      setCommValue(item.commission_value.toString());
      setCatId(item.category_id || '');
      setDuration((item.duration || 45).toString());
      setBadgeText(item.badge_text || '');
      setDescription(item.description || '');
      setServiceIncludes(item.service_includes || []);
      setVariants(item.variants || []);
      setAddons(item.addons || []);
      setSku(item.sku || '');
      setBrand(item.brand || '');
      setExistingImageUrl(item.image_url || null);
      setCustomImageUrlInput(item.image_url || '');

      if (item.type === 'service') {
        try {
          const { data: recData } = await supabase
            .from('service_materials')
            .select('*')
            .eq('service_id', item.id);
          setBomRecipes(recData || []);
        } catch {
          setBomRecipes([]);
        }
      } else {
        setBomRecipes([]);
      }
    } else {
      const defaultGender: TargetGender =
        chip === 'female' ? 'female' : chip === 'kids' ? 'kids' : chip === 'unisex' ? 'unisex' : 'male';
      const matchingCats = categories.filter(
        (c) => c.type === (chip === 'product' ? 'product' : 'service') && (c.target_gender === defaultGender || chip === 'product')
      );

      setEditId(null);
      setName('');
      setPrice('');
      setOriginalPrice('');
      setCostPrice('0');
      setType(chip === 'product' ? 'product' : 'service');
      setTargetGender(defaultGender);
      setStock('0');
      setCommType('percentage');
      setCommValue('15');
      setCatId(selectedCatFilter !== 'all' ? selectedCatFilter : matchingCats[0]?.id || '');
      setDuration('45');
      setBadgeText('');
      setDescription('');
      setServiceIncludes(['Konsultasi Gaya Rambut', 'Cuci Rambut (Hair Wash)', 'Styling Pomade / Clay']);
      setVariants([]);
      setAddons([
        { id: 'add-1', name: '+ Cuci Rambut & Pijat', price: 15000, duration: 10 },
        { id: 'add-2', name: '+ Peel-Off Black Mask', price: 25000, duration: 15 },
      ]);
      setSku('');
      setBrand('');
      setExistingImageUrl(null);
      setCustomImageUrlInput('');
      setBomRecipes([]);
    }
    setNewVarName('');
    setNewVarPrice('');
    setNewAddonName('');
    setNewAddonPrice('');
    setImageUri(null);
    setFormOpen(true);
  };

  const pickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
      base64: true,
    });
    if (!result.canceled && result.assets[0]) {
      setImageUri(result.assets[0].uri);
      setCustomImageUrlInput('');
    }
  };

  const takePhoto = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Izin Kamera', 'Izinkan akses kamera untuk memotret produk.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
      });
      if (!result.canceled && result.assets[0]) {
        setImageUri(result.assets[0].uri);
        setCustomImageUrlInput('');
      }
    } catch {
      Alert.alert('Info', 'Gunakan Pilih Galeri atau Link URL pada perangkat ini.');
    }
  };

  const uploadImage = async (itemId: string): Promise<string | null> => {
    if (!imageUri) {
      if (customImageUrlInput.trim().startsWith('http')) {
        return customImageUrlInput.trim();
      }
      return existingImageUrl;
    }
    try {
      const response = await fetch(imageUri);
      const blob = await response.blob();
      const reader = new FileReader();
      const base64 = await new Promise<string>((resolve) => {
        reader.onloadend = () => {
          const result = reader.result as string;
          resolve(result.split(',')[1]);
        };
        reader.readAsDataURL(blob);
      });

      const filePath = `${user!.outlet_id}/${itemId}.jpg`;
      const { error } = await supabase.storage
        .from('product-images')
        .upload(filePath, decode(base64), {
          contentType: 'image/jpeg',
          upsert: true,
        });
      if (error) throw error;

      const { data: urlData } = supabase.storage
        .from('product-images')
        .getPublicUrl(filePath);
      return urlData.publicUrl;
    } catch {
      return existingImageUrl;
    }
  };

  // Buku mutasi stok ada bila migrasinya sudah dijalankan (kolom min_stock ikut terbaca).
  const editingItem = editId ? items.find((i) => i.id === editId) || null : null;
  const stockBook = items.some((i) => stockService.isAvailable(i));
  const stockLocked = stockBook && !!editingItem && editingItem.type === 'product';

  const handleSave = async () => {
    if (!name.trim() || !price || !user?.outlet_id) return;
    setSaving(true);
    try {
      if (!isOwner) {
        if (!editId || type !== 'product') {
          Alert.alert('Akses Dibatasi', 'Kasir hanya dapat memperbarui jumlah stok produk fisik.');
          setSaving(false);
          return;
        }
        const { error: stockErr } = await supabase
          .from('products_services')
          .update({ stock: parseInt(stock) || 0 })
          .eq('id', editId);
        if (stockErr) throw stockErr;
        setFormOpen(false);
        fetchData();
        return;
      }

      const validCatId = catId && !catId.startsWith('vcat-') ? catId : null;

      const basePayload: any = {
        name: name.trim(),
        price: parseFloat(price) || 0,
        cost_price: parseFloat(costPrice) || 0,
        type,
        // Stok produk yang sudah ada hanya berubah lewat mutasi stok, supaya menyimpan
        // formulir ini tidak menimpa penjualan yang terjadi selagi formulir terbuka.
        ...(stockLocked ? {} : { stock: type === 'product' ? parseInt(stock) || 0 : 0 }),
        commission_type: commType,
        commission_value: parseFloat(commValue) || 0,
        category_id: validCatId,
        outlet_id: user.outlet_id,
        duration: type === 'service' ? parseInt(duration) || 30 : null,
        image_url: customImageUrlInput.trim().startsWith('http')
          ? customImageUrlInput.trim()
          : existingImageUrl,
      };

      const extendedFields: Partial<ProductService> = {
        target_gender: type === 'product' ? 'unisex' : targetGender,
        description: description.trim() || null,
        service_includes: type === 'service' ? serviceIncludes : [],
        original_price: originalPrice ? parseFloat(originalPrice) || null : null,
        variants: type === 'service' ? variants : [],
        addons: type === 'service' ? addons : [],
        badge_text: badgeText.trim() || null,
        sku: sku.trim() || null,
        brand: brand.trim() || null,
        ...(stockBook && type === 'product' ? { min_stock: Math.max(0, parseInt(minStock) || 0) } : {}),
      };

      const fullPayload = { ...basePayload, ...extendedFields };

      let itemId = editId;
      if (editId) {
        const { error } = await supabase.from('products_services').update(fullPayload).eq('id', editId);
        if (error) {
          // Fallback ke kolom dasar jika migrasi v2 belum dijalankan di Supabase
          const { error: fbErr } = await supabase.from('products_services').update(basePayload).eq('id', editId);
          if (fbErr) throw fbErr;
        }
      } else {
        const { data: newItem, error: insertErr } = await supabase
          .from('products_services')
          .insert(fullPayload)
          .select('id')
          .single();
        if (insertErr) {
          const { data: fbItem, error: fbErr } = await supabase
            .from('products_services')
            .insert(basePayload)
            .select('id')
            .single();
          if (fbErr) throw fbErr;
          itemId = fbItem.id;
        } else {
          itemId = newItem.id;
        }
      }

      if (itemId) {
        await catalogMetaService.saveServiceMeta(user.outlet_id, itemId, {
          ...extendedFields,
          category_id: catId || null,
        });
      }

      if (imageUri && itemId) {
        const imageUrl = await uploadImage(itemId);
        if (imageUrl) {
          await supabase.from('products_services').update({ image_url: imageUrl }).eq('id', itemId);
        }
      }

      if (type === 'service' && itemId && serviceStaff) {
        const before = [...(serviceStaff[itemId] || [])].sort().join(',');
        if (before !== [...assignedStaff].sort().join(',')) {
          try {
            await serviceStaffService.save(itemId, assignedStaff);
          } catch (staffErr: any) {
            Alert.alert('Barber layanan tidak tersimpan', staffErr?.message || 'Coba lagi.');
          }
        }
      }

      if (type === 'service' && itemId) {
        try {
          await supabase.from('service_materials').delete().eq('service_id', itemId);
          if (bomRecipes.length > 0) {
            await supabase.from('service_materials').insert(
              bomRecipes.map((r) => ({
                outlet_id: user.outlet_id,
                service_id: itemId,
                supply_id: r.supply_id,
                quantity: r.quantity,
              }))
            );
          }
        } catch (bomErr) {
          console.warn('Peringatan simpan BOM:', bomErr);
        }
      }

      setFormOpen(false);
      fetchData();
    } catch {
      Alert.alert('Gagal', 'Tidak dapat menyimpan item.');
    } finally {
      setSaving(false);
    }
  };

  const handleSeedPresetCatalog = async () => {
    if (!user?.outlet_id || seeding) return;
    setSeeding(true);
    try {
      // 1. Pastikan kategori preset ada
      const catNameMap = new Map<string, string>();
      categories.forEach((c) => {
        if (!c.id.startsWith('vcat-')) {
          catNameMap.set(c.name.toLowerCase().trim(), c.id);
        }
      });

      for (const presetCat of SALON_BARBER_PRESET_CATEGORIES) {
        const key = presetCat.name.toLowerCase().trim();
        if (!catNameMap.has(key)) {
          let newCatId: string | null = null;
          const { data, error } = await supabase
            .from('categories')
            .insert({
              outlet_id: user.outlet_id,
              name: presetCat.name,
              type: presetCat.type,
              target_gender: presetCat.target_gender,
              icon_name: presetCat.icon_name,
              sort_order: presetCat.sort_order,
            })
            .select('id')
            .single();
          if (error) {
            const { data: fb } = await supabase
              .from('categories')
              .insert({ outlet_id: user.outlet_id, name: presetCat.name, type: presetCat.type })
              .select('id')
              .single();
            newCatId = fb?.id || null;
          } else {
            newCatId = data?.id || null;
          }
          if (newCatId) {
            catNameMap.set(key, newCatId);
            await catalogMetaService.saveCategoryMeta(user.outlet_id, newCatId, {
              target_gender: presetCat.target_gender,
              icon_name: presetCat.icon_name,
              sort_order: presetCat.sort_order,
            });
          }
        }
      }

      // 2. Masukkan layanan preset (Pria, Wanita, Anak) beserta Varian & Add-ons
      const existingSvcNames = new Set(items.map((i) => i.name.toLowerCase().trim()));
      let insertedCount = 0;

      for (const svc of SALON_BARBER_PRESET_SERVICES) {
        if (existingSvcNames.has(svc.name.toLowerCase().trim())) continue;
        const matchedCatId = catNameMap.get(svc.categoryName.toLowerCase().trim()) || null;
        const basePayload = {
          outlet_id: user.outlet_id,
          category_id: matchedCatId,
          name: svc.name,
          type: svc.type,
          price: svc.price,
          cost_price: svc.cost_price,
          stock: 0,
          commission_type: 'percentage',
          commission_value: 20,
          duration: svc.duration,
        };
        const extPayload = {
          ...basePayload,
          target_gender: svc.target_gender,
          original_price: svc.original_price,
          badge_text: svc.badge_text,
          description: svc.description,
          service_includes: svc.service_includes,
          variants: svc.variants,
          addons: svc.addons,
        };

        let svcId: string | null = null;
        const { data, error } = await supabase
          .from('products_services')
          .insert(extPayload)
          .select('id')
          .single();
        if (error) {
          const { data: fb } = await supabase
            .from('products_services')
            .insert(basePayload)
            .select('id')
            .single();
          svcId = fb?.id || null;
        } else {
          svcId = data?.id || null;
        }
        if (svcId) {
          insertedCount++;
          await catalogMetaService.saveServiceMeta(user.outlet_id, svcId, {
            target_gender: svc.target_gender,
            original_price: svc.original_price,
            badge_text: svc.badge_text,
            description: svc.description,
            service_includes: svc.service_includes,
            variants: svc.variants,
            addons: svc.addons,
            category_id: matchedCatId,
          });
        }
      }

      await fetchData();
      Alert.alert(
        'Katalog Lengkap Siap',
        insertedCount > 0
          ? `${insertedCount} layanan lengkap (Pria, Wanita, Anak) beserta Varian & Add-on berhasil dimuat!`
          : 'Katalog preset Pria & Wanita sudah lengkap.'
      );
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat katalog preset.');
    } finally {
      setSeeding(false);
    }
  };

  const handleDelete = (id: string) => {
    Alert.alert('Hapus', 'Yakin ingin menghapus item ini?', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          try {
            await supabase.from('products_services').delete().eq('id', id);
            fetchData();
          } catch {
            Alert.alert('Gagal', 'Tidak dapat menghapus item.');
          }
        },
      },
    ]);
  };

  const toggleFacility = (fac: string) => {
    if (serviceIncludes.includes(fac)) {
      setServiceIncludes(serviceIncludes.filter((f) => f !== fac));
    } else {
      setServiceIncludes([...serviceIncludes, fac]);
    }
  };

  const addVariant = () => {
    if (!newVarName.trim() || !newVarPrice.trim()) return;
    setVariants([
      ...variants,
      {
        id: `var-${Date.now()}`,
        name: newVarName.trim(),
        price: parseFloat(newVarPrice) || 0,
        duration: parseInt(newVarDur) || 45,
      },
    ]);
    setNewVarName('');
    setNewVarPrice('');
  };

  const addAddon = () => {
    if (!newAddonName.trim() || !newAddonPrice.trim()) return;
    setAddons([
      ...addons,
      {
        id: `addon-${Date.now()}`,
        name: newAddonName.trim(),
        price: parseFloat(newAddonPrice) || 0,
        duration: 10,
      },
    ]);
    setNewAddonName('');
    setNewAddonPrice('');
  };

  return (
    <ListScreenShell
      title="Katalog Layanan & Produk"
      subtitle={`${items.length} item terdaftar • Struktur Bertingkat`}
      stats={[
        { label: 'Layanan Pria', value: String(maleServiceCount) },
        { label: 'Layanan Wanita', value: String(femaleServiceCount) },
        { label: 'Produk Fisik', value: String(productCount) },
        { label: 'Stok Kritis', value: String(lowStock) },
      ]}
      chips={[
        { label: 'Semua', value: 'all' },
        { label: '👨 Pria', value: 'male' },
        { label: '👩 Wanita', value: 'female' },
        { label: '👦 Anak', value: 'kids' },
        { label: '✨ Unisex', value: 'unisex' },
        { label: '📦 Produk', value: 'product' },
      ]}
      activeChip={chip}
      onChipPress={(val) => {
        setChip(val);
        setSelectedCatFilter('all');
      }}
      onAdd={isOwner ? () => openForm() : undefined}
      onRefresh={fetchData}
      refreshing={loading}
    >
      {/* Level 2: Sub-Filter Kategori di Dalam Segmen Gender */}
      <View style={{ marginBottom: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <Text style={[TYPE.overline, { color: colors.textSecondary, fontSize: 11 }]}>
            FILTER KATEGORI DI SEGMEN INI ({visibleCategories.length})
          </Text>
          {isOwner && (
            <TouchableOpacity
              onPress={handleSeedPresetCatalog}
              disabled={seeding}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 8,
                backgroundColor: colors.accentLight,
                borderWidth: 1,
                borderColor: colors.accent,
              }}
            >
              <MaterialCommunityIcons name="auto-fix" size={14} color={colors.accent} />
              <Text style={{ fontSize: 11, fontFamily: FONTS.sansBold, color: colors.accent }}>
                {seeding ? 'Memuat...' : '+ Muat Preset Layanan Pria & Wanita'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <TouchableOpacity
            onPress={() => setSelectedCatFilter('all')}
            style={[
              styles.subCatChip,
              {
                backgroundColor: selectedCatFilter === 'all' ? colors.text : colors.surface,
                borderColor: selectedCatFilter === 'all' ? colors.text : colors.borderSubtle,
              },
            ]}
          >
            <Text
              style={{
                fontSize: 12,
                fontFamily: FONTS.sansSemiBold,
                color: selectedCatFilter === 'all' ? colors.surface : colors.text,
              }}
            >
              Semua Kategori
            </Text>
          </TouchableOpacity>

          {visibleCategories.map((cat) => {
            const active = selectedCatFilter === cat.id;
            const gMeta = getGenderMeta(cat.target_gender);
            return (
              <TouchableOpacity
                key={cat.id}
                onPress={() => setSelectedCatFilter(cat.id)}
                style={[
                  styles.subCatChip,
                  {
                    backgroundColor: active ? gMeta.color : colors.surface,
                    borderColor: active ? gMeta.color : colors.borderSubtle,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name={(cat.icon_name || 'content-cut') as any}
                  size={14}
                  color={active ? '#FFFFFF' : gMeta.color}
                />
                <Text
                  style={{
                    fontSize: 12,
                    fontFamily: FONTS.sansSemiBold,
                    color: active ? '#FFFFFF' : colors.text,
                  }}
                >
                  {cat.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {loading ? (
        <SkeletonRows rows={4} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="inbox-outline"
          message="Belum ada layanan/produk di filter ini. Klik '+ Muat Preset Layanan Pria & Wanita' untuk mengisi otomatis."
        />
      ) : (
        filtered.map((item) => {
          const gMeta = getGenderMeta(item.target_gender);
          const catName = getCatName(item.category_id);
          const hasVariants = item.variants && item.variants.length > 0;
          const hasAddons = item.addons && item.addons.length > 0;

          return (
            <TouchableOpacity
              key={item.id}
              activeOpacity={0.78}
              onPress={() => {
                if (!isOwner && item.type !== 'product') {
                  Alert.alert(
                    'Info Layanan',
                    `${item.name} (${formatRupiah(item.price)}) — Hanya Owner yang dapat mengubah harga layanan.`
                  );
                  return;
                }
                // Dengan buku stok, kasir mencatat mutasi (masuk, koreksi, opname), bukan menimpa angka.
                if (!isOwner && stockService.isAvailable(item)) {
                  setStockItem(item);
                  return;
                }
                openForm(item);
              }}
              style={[
                styles.serviceCard,
                { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
              ]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                {item.image_url ? (
                  <Image source={{ uri: item.image_url }} style={styles.cardThumb} />
                ) : (
                  <View
                    style={[
                      styles.cardThumb,
                      {
                        backgroundColor: item.type === 'product' ? colors.warningLight : gMeta.bg,
                        alignItems: 'center',
                        justifyContent: 'center',
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={(item.type === 'service' ? gMeta.icon : 'bottle-tonic-outline') as any}
                      size={24}
                      color={item.type === 'product' ? colors.warningInk : gMeta.color}
                    />
                  </View>
                )}

                <View style={{ flex: 1 }}>
                  {/* Baris 1: Breadcrumb Gender -> Kategori + Badge */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: item.type === 'product' ? colors.warningLight : gMeta.bg,
                        paddingHorizontal: 7,
                        paddingVertical: 2,
                        borderRadius: 6,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 10,
                          fontFamily: FONTS.sansBold,
                          color: item.type === 'product' ? colors.warningInk : gMeta.color,
                        }}
                      >
                        {item.type === 'product' ? 'PRODUK' : gMeta.shortLabel.toUpperCase()}
                      </Text>
                    </View>

                    <Text style={{ fontSize: 11, fontFamily: FONTS.sansSemiBold, color: colors.textSecondary }}>
                      • {catName}
                    </Text>

                    {item.badge_text ? (
                      <View
                        style={{
                          backgroundColor: colors.accentLight,
                          paddingHorizontal: 7,
                          paddingVertical: 2,
                          borderRadius: 6,
                        }}
                      >
                        <Text style={{ fontSize: 10, fontFamily: FONTS.sansBold, color: colors.accent }}>
                          ★ {item.badge_text}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {/* Baris 2: Nama Layanan */}
                  <Text style={[TYPE.cardTitle, { color: colors.text, fontSize: 15 }]}>{item.name}</Text>

                  {/* Baris 3: Deskripsi Singkat */}
                  {item.description ? (
                    <Text
                      style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}
                      numberOfLines={2}
                    >
                      {item.description}
                    </Text>
                  ) : null}

                  {/* Baris 4: Fasilitas (Service Includes) */}
                  {item.type === 'service' && item.service_includes && item.service_includes.length > 0 && (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                      {item.service_includes.slice(0, 4).map((inc, idx) => (
                        <View
                          key={idx}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            backgroundColor: colors.fill,
                            paddingHorizontal: 7,
                            paddingVertical: 3,
                            borderRadius: 6,
                          }}
                        >
                          <MaterialCommunityIcons name="check" size={11} color={colors.successInk} />
                          <Text style={{ fontSize: 10, color: colors.textSecondary, marginLeft: 3 }}>
                            {inc}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {/* Baris 5: Info Varian & Add-on */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                    <Text style={[TYPE.monoXs, { color: colors.textSecondary }]}>
                      {item.type === 'service'
                        ? `⏱ ${item.duration || 30} mnt · Komisi ${
                            item.commission_type === 'percentage'
                              ? item.commission_value + '%'
                              : formatRupiah(item.commission_value)
                          }`
                        : `📦 Stok: ${item.stock}`}
                    </Text>

                    {hasVariants && (
                      <View
                        style={{
                          backgroundColor: '#EEF2FF',
                          paddingHorizontal: 7,
                          paddingVertical: 2,
                          borderRadius: 6,
                        }}
                      >
                        <Text style={{ fontSize: 10, fontFamily: FONTS.sansBold, color: '#4F46E5' }}>
                          {item.variants!.length} Varian ({item.variants!.map((v) => v.name.split(' ')[0]).join('/')})
                        </Text>
                      </View>
                    )}

                    {hasAddons && (
                      <View
                        style={{
                          backgroundColor: '#ECFDF5',
                          paddingHorizontal: 7,
                          paddingVertical: 2,
                          borderRadius: 6,
                        }}
                      >
                        <Text style={{ fontSize: 10, fontFamily: FONTS.sansBold, color: '#059669' }}>
                          +{item.addons!.length} Add-on
                        </Text>
                      </View>
                    )}
                  </View>
                </View>

                {/* Kolom Harga di Kanan */}
                <View style={{ alignItems: 'flex-end' }}>
                  {item.original_price && item.original_price > item.price ? (
                    <Text
                      style={{
                        fontSize: 11,
                        color: colors.textLight,
                        textDecorationLine: 'line-through',
                      }}
                    >
                      {formatRupiah(item.original_price)}
                    </Text>
                  ) : null}
                  <Text style={[TYPE.cardTitle, { color: colors.accent, fontSize: 15 }]}>
                    {formatRupiah(item.price)}
                  </Text>
                  {hasVariants && (
                    <Text style={{ fontSize: 10, color: colors.textLight, marginTop: 2 }}>
                      Mulai dari
                    </Text>
                  )}
                </View>
              </View>
            </TouchableOpacity>
          );
        })
      )}

      <Sheet
        visible={formOpen}
        onClose={() => setFormOpen(false)}
        title={!isOwner ? `Update Stok: ${name}` : editId ? 'Ubah Layanan / Produk' : 'Tambah Layanan / Produk'}
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={{
                flex: 1,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: 14,
                paddingVertical: 15,
                alignItems: 'center',
              }}
              onPress={() => setFormOpen(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{
                flex: 1.6,
                backgroundColor: colors.accent,
                borderRadius: 14,
                paddingVertical: 15,
                alignItems: 'center',
                opacity: saving ? 0.7 : 1,
              }}
              onPress={handleSave}
              disabled={saving || !name.trim() || !price}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Simpan Katalog</Text>
              )}
            </TouchableOpacity>
          </View>
        }
      >
        {!isOwner ? (
          <>
            <View style={{ padding: 12, borderRadius: 12, backgroundColor: colors.fill, marginBottom: 16 }}>
              <Text style={[TYPE.cardTitle, { color: colors.text }]}>{name}</Text>
              <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginTop: 2 }]}>
                Harga Jual: {formatRupiah(parseFloat(price) || 0)}
              </Text>
            </View>
            <FormField label="STOK FISIK SAAT INI" type="num" value={stock} onChangeText={setStock} placeholder="0" />
          </>
        ) : (
          <>
            <FormField
              label="TIPE ITEM"
              type="seg"
              value={type}
              options={[
                { label: '✂️ Layanan (Service)', value: 'service' },
                { label: '📦 Produk Fisik', value: 'product' },
              ]}
              onSelect={(v) => {
                setType(v as 'service' | 'product');
                if (v === 'service') setStock('0');
              }}
            />

            {type === 'service' && (
              <View style={{ marginBottom: 16 }}>
                <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8, fontSize: 12 }]}>
                  1. SEGMEN GENDER (LAKI-LAKI / PEREMPUAN / ANAK)
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {GENDER_SEGMENTS.map((seg) => {
                    const active = targetGender === seg.value;
                    return (
                      <TouchableOpacity
                        key={seg.value}
                        onPress={() => {
                          setTargetGender(seg.value);
                          const matchCat = categories.find(
                            (c) => c.type === 'service' && c.target_gender === seg.value
                          );
                          if (matchCat) setCatId(matchCat.id);
                        }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                          paddingHorizontal: 12,
                          paddingVertical: 9,
                          borderRadius: 10,
                          borderWidth: 1,
                          backgroundColor: active ? seg.bg : colors.fill,
                          borderColor: active ? seg.color : colors.borderSubtle,
                        }}
                      >
                        <MaterialCommunityIcons
                          name={seg.icon as any}
                          size={16}
                          color={active ? seg.color : colors.textSecondary}
                        />
                        <Text
                          style={{
                            fontSize: 12,
                            fontFamily: active ? FONTS.sansBold : FONTS.sansMedium,
                            color: active ? seg.color : colors.text,
                          }}
                        >
                          {seg.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {categories.filter((c) => c.type === type).length > 0 && (
              <FormField
                label="2. KATEGORI (DI DALAM SEGMEN INI)"
                type="chips"
                value={catId}
                options={[
                  { label: 'Tanpa Kategori', value: '' },
                  ...categories
                    .filter((c) => c.type === type && (type === 'product' || c.target_gender === targetGender || c.target_gender === 'unisex'))
                    .map((c) => ({ label: c.name, value: c.id })),
                ]}
                onSelect={setCatId}
              />
            )}

            <FormField
              label="3. NAMA LAYANAN / PRODUK"
              value={name}
              onChangeText={setName}
              placeholder="Contoh: Gentlemen Signature Cut / Ladies Balayage Coloring"
            />

            <FormField
              label="DESKRIPSI & PENJELASAN DETAIL"
              value={description}
              onChangeText={setDescription}
              placeholder="Jelaskan apa saja keuntungan dan detail layanan ini..."
            />

            {/* Label Badge Cepat */}
            <FormField
              label="LABEL BADGE PROMOSI (OPSIONAL)"
              type="chips"
              value={badgeText}
              options={BADGE_PRESETS.map((b) => ({ label: b || 'Tanpa Badge', value: b }))}
              onSelect={setBadgeText}
            />

            {/* Foto Produk / Layanan */}
            <View style={{ marginBottom: 16 }}>
              <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8, fontSize: 12 }]}>
                FOTO LAYANAN / PRODUK (OPSIONAL)
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <TouchableOpacity
                  onPress={pickImage}
                  style={{
                    width: 76,
                    height: 76,
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderStyle: 'dashed',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                    backgroundColor: colors.fill,
                  }}
                >
                  {imageUri ? (
                    <Image source={{ uri: imageUri }} style={{ width: 76, height: 76 }} />
                  ) : customImageUrlInput.trim().startsWith('http') ? (
                    <Image source={{ uri: customImageUrlInput.trim() }} style={{ width: 76, height: 76 }} />
                  ) : existingImageUrl ? (
                    <Image source={{ uri: existingImageUrl }} style={{ width: 76, height: 76 }} />
                  ) : (
                    <MaterialCommunityIcons name="image-plus" size={26} color={colors.accent} />
                  )}
                </TouchableOpacity>

                <View style={{ flex: 1, gap: 6 }}>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      onPress={pickImage}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        borderRadius: 10,
                        backgroundColor: colors.fill,
                        borderWidth: 1,
                        borderColor: colors.borderSubtle,
                      }}
                    >
                      <MaterialCommunityIcons name="folder-image" size={16} color="#2563EB" />
                      <Text style={[TYPE.labelSemiBold, { color: colors.text, marginLeft: 5 }]}>Galeri</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={takePhoto}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        borderRadius: 10,
                        backgroundColor: colors.fill,
                        borderWidth: 1,
                        borderColor: colors.borderSubtle,
                      }}
                    >
                      <MaterialCommunityIcons name="camera-outline" size={16} color="#10B981" />
                      <Text style={[TYPE.labelSemiBold, { color: colors.text, marginLeft: 5 }]}>Kamera</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <FormField label="HARGA JUAL UTAMA" type="money" value={price} onChangeText={setPrice} placeholder="55000" />
              </View>
              <View style={{ flex: 1 }}>
                <FormField
                  label="HARGA CORET (OPSIONAL)"
                  type="money"
                  value={originalPrice}
                  onChangeText={setOriginalPrice}
                  placeholder="70000"
                />
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <FormField label="HARGA MODAL" type="money" value={costPrice} onChangeText={setCostPrice} placeholder="0" />
              </View>
              <View style={{ flex: 1 }}>
                {type === 'product' ? (
                  <FormField label={stockLocked ? 'STOK FISIK (LEWAT MUTASI)' : 'STOK FISIK'} type="num" value={stock} onChangeText={setStock} placeholder="0" editable={!stockLocked} />
                ) : (
                  <FormField label="DURASI (MENIT)" type="num" value={duration} onChangeText={setDuration} placeholder="45" />
                )}
              </View>
            </View>

            {type === 'service' && serviceStaff && staff.length > 0 && (
              <View style={{ marginBottom: 16 }}>
                <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 4, fontSize: 12 }]}>BARBER YANG MENGERJAKAN</Text>
                <Text style={[TYPE.label, { color: colors.textSecondary, marginBottom: 8 }]}>
                  {assignedStaff.length === 0
                    ? 'Belum ada yang dipilih: semua barber boleh mengerjakan layanan ini.'
                    : 'Kasir dan booking hanya menawarkan barber yang dipilih.'}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {staff.map((person) => {
                    const on = assignedStaff.includes(person.id);
                    return (
                      <TouchableOpacity
                        key={person.id}
                        onPress={() => setAssignedStaff(on ? assignedStaff.filter((id) => id !== person.id) : [...assignedStaff, person.id])}
                        style={{
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: on ? colors.accent : colors.border,
                          backgroundColor: on ? colors.accent : 'transparent',
                        }}
                      >
                        <Text style={[TYPE.label, { color: on ? '#FFFFFF' : colors.text }]}>{person.name}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {type === 'product' && stockBook && (
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
                <View style={{ flex: 1 }}>
                  <FormField label="BATAS STOK RENDAH" type="num" value={minStock} onChangeText={setMinStock} placeholder="5" />
                </View>
                <View style={{ flex: 1 }}>
                  {stockLocked && (
                    <TouchableOpacity
                      style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingVertical: 13, alignItems: 'center', marginBottom: 16 }}
                      onPress={() => { setFormOpen(false); setStockItem(editingItem); }}
                    >
                      <Text style={[TYPE.body, { color: colors.text }]}>Mutasi & riwayat stok</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}

            {type === 'product' && (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <FormField label="MEREK / BRAND" value={brand} onChangeText={setBrand} placeholder="Uppercut / Gatsby" />
                </View>
                <View style={{ flex: 1 }}>
                  <FormField label="SKU / BARCODE" value={sku} onChangeText={setSku} placeholder="PRD-001" />
                </View>
              </View>
            )}

            {/* Fasilitas Layanan (Service Includes) */}
            {type === 'service' && (
              <View style={{ marginBottom: 16 }}>
                <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8, fontSize: 12 }]}>
                  TAHAPAN & FASILITAS YANG DIDAPAT PELANGGAN
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {DEFAULT_FACILITY_OPTIONS.map((fac) => {
                    const checked = serviceIncludes.includes(fac);
                    return (
                      <TouchableOpacity
                        key={fac}
                        onPress={() => toggleFacility(fac)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 5,
                          paddingHorizontal: 10,
                          paddingVertical: 7,
                          borderRadius: 9,
                          borderWidth: 1,
                          backgroundColor: checked ? colors.accentLight : colors.fill,
                          borderColor: checked ? colors.accent : colors.borderSubtle,
                        }}
                      >
                        <MaterialCommunityIcons
                          name={checked ? 'checkbox-marked-circle' : 'plus-circle-outline'}
                          size={14}
                          color={checked ? colors.accent : colors.textSecondary}
                        />
                        <Text
                          style={{
                            fontSize: 11,
                            fontFamily: checked ? FONTS.sansBold : FONTS.sansMedium,
                            color: checked ? colors.accent : colors.text,
                          }}
                        >
                          {fac}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {/* Editor Varian Layanan (Short/Medium/Long atau Senior/Master) */}
            {type === 'service' && (
              <View
                style={{
                  marginBottom: 14,
                  padding: 12,
                  borderRadius: 12,
                  backgroundColor: colors.fill,
                  borderWidth: 1,
                  borderColor: colors.borderSubtle,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <MaterialCommunityIcons name="tune-variant" size={18} color="#4F46E5" />
                    <Text style={[TYPE.labelSemiBold, { color: colors.text }]}>
                      Varian Harga Layanan ({variants.length})
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => {
                      const base = parseFloat(price) || 100000;
                      setVariants([
                        { id: 'v-s', name: 'Short Hair (Pendek)', price: base, duration: 45 },
                        { id: 'v-m', name: 'Medium Hair (Sebahu)', price: base + 35000, duration: 60 },
                        { id: 'v-l', name: 'Long Hair (Panjang)', price: base + 75000, duration: 90 },
                      ]);
                    }}
                  >
                    <Text style={{ fontSize: 11, fontFamily: FONTS.sansBold, color: '#4F46E5' }}>
                      + Isi Otomatis Short/Med/Long
                    </Text>
                  </TouchableOpacity>
                </View>

                {variants.map((v, idx) => (
                  <View
                    key={v.id || idx}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      backgroundColor: colors.surface,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      borderRadius: 8,
                      marginBottom: 6,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 12, fontFamily: FONTS.sansSemiBold, color: colors.text }}>
                        {v.name}
                      </Text>
                      <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                        {formatRupiah(v.price)} • {v.duration} mnt
                      </Text>
                    </View>
                    <TouchableOpacity onPress={() => setVariants(variants.filter((_, i) => i !== idx))}>
                      <MaterialCommunityIcons name="close-circle-outline" size={18} color={colors.error} />
                    </TouchableOpacity>
                  </View>
                ))}

                <View style={{ flexDirection: 'row', gap: 6, marginTop: 6, alignItems: 'center' }}>
                  <View style={{ flex: 1.4 }}>
                    <FormField
                      label="NAMA VARIAN"
                      value={newVarName}
                      onChangeText={setNewVarName}
                      placeholder="Short / Master"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FormField
                      label="HARGA"
                      type="num"
                      value={newVarPrice}
                      onChangeText={setNewVarPrice}
                      placeholder="75000"
                    />
                  </View>
                  <TouchableOpacity
                    onPress={addVariant}
                    style={{
                      backgroundColor: '#4F46E5',
                      paddingHorizontal: 12,
                      paddingVertical: 12,
                      borderRadius: 10,
                      marginTop: 6,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontFamily: FONTS.sansBold, color: '#FFFFFF' }}>+ Varian</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Editor Add-ons Layanan */}
            {type === 'service' && (
              <View
                style={{
                  marginBottom: 14,
                  padding: 12,
                  borderRadius: 12,
                  backgroundColor: colors.fill,
                  borderWidth: 1,
                  borderColor: colors.borderSubtle,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                  <MaterialCommunityIcons name="plus-box-multiple-outline" size={18} color="#059669" />
                  <Text style={[TYPE.labelSemiBold, { color: colors.text }]}>
                    Add-on / Tambahan Opsional ({addons.length})
                  </Text>
                </View>

                {addons.map((a, idx) => (
                  <View
                    key={a.id || idx}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      backgroundColor: colors.surface,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      borderRadius: 8,
                      marginBottom: 6,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontFamily: FONTS.sansSemiBold, color: colors.text }}>
                      {a.name} (+{formatRupiah(a.price)})
                    </Text>
                    <TouchableOpacity onPress={() => setAddons(addons.filter((_, i) => i !== idx))}>
                      <MaterialCommunityIcons name="close-circle-outline" size={18} color={colors.error} />
                    </TouchableOpacity>
                  </View>
                ))}

                <View style={{ flexDirection: 'row', gap: 6, marginTop: 6, alignItems: 'center' }}>
                  <View style={{ flex: 1.4 }}>
                    <FormField
                      label="NAMA ADD-ON"
                      value={newAddonName}
                      onChangeText={setNewAddonName}
                      placeholder="+ Vitamin / Masker"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FormField
                      label="HARGA (+)"
                      type="num"
                      value={newAddonPrice}
                      onChangeText={setNewAddonPrice}
                      placeholder="20000"
                    />
                  </View>
                  <TouchableOpacity
                    onPress={addAddon}
                    style={{
                      backgroundColor: '#059669',
                      paddingHorizontal: 12,
                      paddingVertical: 12,
                      borderRadius: 10,
                      marginTop: 6,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontFamily: FONTS.sansBold, color: '#FFFFFF' }}>+ Add-on</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <FormField
              label="TIPE KOMISI KAPSTER"
              type="seg"
              value={commType}
              options={[
                { label: 'Persen (%)', value: 'percentage' },
                { label: 'Nominal (Rp)', value: 'fixed' },
              ]}
              onSelect={(v) => setCommType(v as 'percentage' | 'fixed')}
            />
            <FormField
              label={commType === 'percentage' ? 'KOMISI (%)' : 'KOMISI (RP)'}
              type="num"
              value={commValue}
              onChangeText={setCommValue}
              placeholder="15"
            />

            {/* Konfigurasi Resep Bahan BOM untuk Layanan */}
            {type === 'service' && (
              <View
                style={{
                  marginTop: 8,
                  marginBottom: 12,
                  padding: 12,
                  borderRadius: 12,
                  backgroundColor: colors.fill,
                  borderWidth: 1,
                  borderColor: colors.borderSubtle,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <MaterialCommunityIcons name="cube-send" size={18} color={colors.accent} />
                    <Text style={[TYPE.labelSemiBold, { color: colors.text }]}>Resep Bahan Otomatis (BOM)</Text>
                  </View>
                  <Text style={[TYPE.monoXs, { color: colors.accent, fontWeight: '700' }]}>
                    {bomRecipes.length} Bahan Terkait
                  </Text>
                </View>

                {bomRecipes.map((r, idx) => {
                  const sup = availableSupplies.find((s) => s.id === r.supply_id);
                  return (
                    <View
                      key={idx}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        backgroundColor: colors.surface,
                        padding: 8,
                        borderRadius: 8,
                        marginBottom: 6,
                        borderWidth: 1,
                        borderColor: colors.borderSubtle,
                      }}
                    >
                      <Text style={[TYPE.bodyMuted, { color: colors.text, flex: 1, fontFamily: FONTS.sansSemiBold }]} numberOfLines={1}>
                        {sup?.name || 'Bahan Habis Pakai'}
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={[TYPE.monoSm, { color: colors.text }]}>
                          {r.quantity} {sup?.unit || ''}
                        </Text>
                        <TouchableOpacity onPress={() => setBomRecipes(bomRecipes.filter((_, i) => i !== idx))}>
                          <MaterialCommunityIcons name="close-circle-outline" size={18} color={colors.error} />
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}

                {availableSupplies.filter((s) => !bomRecipes.some((r) => r.supply_id === s.id)).length > 0 && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                    {availableSupplies
                      .filter((s) => !bomRecipes.some((r) => r.supply_id === s.id))
                      .map((s) => (
                        <TouchableOpacity
                          key={s.id}
                          style={{
                            backgroundColor: colors.surface,
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: colors.borderSubtle,
                          }}
                          onPress={() => setBomRecipes([...bomRecipes, { supply_id: s.id, quantity: 1 }])}
                        >
                          <Text style={{ fontSize: 11, color: colors.text, fontFamily: FONTS.sansMedium }}>
                            + {s.name} ({s.unit})
                          </Text>
                        </TouchableOpacity>
                      ))}
                  </View>
                )}
              </View>
            )}

            {editId && (
              <TouchableOpacity
                onPress={() => {
                  setFormOpen(false);
                  handleDelete(editId);
                }}
                style={{ marginTop: 8 }}
              >
                <Text style={[TYPE.body, { color: colors.error, textAlign: 'center' }]}>Hapus item ini</Text>
              </TouchableOpacity>
            )}
          </>
        )}
      </Sheet>
      <StockSheet
        visible={!!stockItem}
        onClose={() => setStockItem(null)}
        product={stockItem}
        canEdit={can('manageInventory')}
        onChanged={(newStock) => {
          if (!stockItem) return;
          setItems((prev) => prev.map((i) => (i.id === stockItem.id ? { ...i, stock: newStock } : i)));
        }}
      />
    </ListScreenShell>
  );
};

const styles = StyleSheet.create({
  subCatChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  serviceCard: {
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 10,
  },
  cardThumb: {
    width: 54,
    height: 54,
    borderRadius: 14,
  },
});
