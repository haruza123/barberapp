import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { View, Alert, TouchableOpacity, StyleSheet } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { TYPE, FONTS } from '../../constants/typography';
import { Category, ProductService, TargetGender } from '../../types';
import { ListScreenShell, EmptyState, Sheet, FormField, SkeletonRows } from '../../components';
import {
  catalogMetaService,
  GENDER_SEGMENTS,
  CATEGORY_ICON_OPTIONS,
  SALON_BARBER_PRESET_CATEGORIES,
  getGenderMeta,
} from '../../services/catalogMetaService';

export const ManageCategories: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const { colors } = useAppTheme();

  const [categories, setCategories] = useState<Category[]>([]);
  const [services, setServices] = useState<ProductService[]>([]);
  const [loading, setLoading] = useState(false);
  const [chip, setChip] = useState('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<'service' | 'product'>('service');
  const [targetGender, setTargetGender] = useState<TargetGender>('male');
  const [iconName, setIconName] = useState('content-cut');
  const [sortOrder, setSortOrder] = useState('1');
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const fetchCategories = useCallback(async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const [catRes, svcRes] = await Promise.all([
        supabase
          .from('categories')
          .select('*')
          .eq('outlet_id', user.outlet_id)
          .order('created_at', { ascending: true }),
        supabase
          .from('products_services')
          .select('*')
          .eq('outlet_id', user.outlet_id),
      ]);
      const rawCats = (catRes.data as Category[]) || [];
      const rawSvcs = (svcRes.data as ProductService[]) || [];
      const enrichedCats = await catalogMetaService.enrichCategories(user.outlet_id, rawCats, []);
      const enrichedSvcs = await catalogMetaService.enrichServices(user.outlet_id, rawSvcs, enrichedCats);
      setCategories(enrichedCats);
      setServices(enrichedSvcs);
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat kategori.');
    } finally {
      setLoading(false);
    }
  }, [user?.outlet_id]);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  const filtered = useMemo(() => {
    return categories.filter((c) => {
      if (chip === 'all') return true;
      if (chip === 'product') return c.type === 'product';
      return c.type === 'service' && (c.target_gender || 'unisex') === chip;
    });
  }, [categories, chip]);

  const maleCount = categories.filter((c) => c.type === 'service' && c.target_gender === 'male').length;
  const femaleCount = categories.filter((c) => c.type === 'service' && c.target_gender === 'female').length;
  const kidsUnisexCount = categories.filter((c) => c.type === 'service' && (c.target_gender === 'kids' || c.target_gender === 'unisex')).length;
  const productCount = categories.filter((c) => c.type === 'product').length;

  const getItemCountInCat = (catId: string) => {
    return services.filter((s) => s.category_id === catId).length;
  };

  const openForm = (cat?: Category) => {
    if (cat) {
      setEditId(cat.id);
      setName(cat.name);
      setType(cat.type);
      setTargetGender(cat.target_gender || 'male');
      setIconName(cat.icon_name || 'content-cut');
      setSortOrder(String(cat.sort_order ?? 1));
    } else {
      setEditId(null);
      setName('');
      setType(chip === 'product' ? 'product' : 'service');
      setTargetGender(
        chip === 'female' ? 'female' : chip === 'kids' ? 'kids' : chip === 'unisex' ? 'unisex' : 'male'
      );
      setIconName(chip === 'product' ? 'bottle-tonic-outline' : 'content-cut');
      setSortOrder(String(categories.length + 1));
    }
    setFormOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim() || !user?.outlet_id) return;
    setSaving(true);
    try {
      const fullPayload: any = {
        name: name.trim(),
        type,
        target_gender: type === 'product' ? 'unisex' : targetGender,
        icon_name: iconName,
        sort_order: parseInt(sortOrder, 10) || 1,
        outlet_id: user.outlet_id,
      };

      let savedId = editId;

      if (editId) {
        const { error } = await supabase.from('categories').update(fullPayload).eq('id', editId);
        if (error) {
          // Graceful fallback jika kolom baru belum dimigrasi di Supabase
          const { error: fallbackErr } = await supabase
            .from('categories')
            .update({ name: name.trim(), type })
            .eq('id', editId);
          if (fallbackErr) throw fallbackErr;
        }
      } else {
        const { data: inserted, error } = await supabase
          .from('categories')
          .insert(fullPayload)
          .select('id')
          .single();
        if (error) {
          const { data: fbInserted, error: fbErr } = await supabase
            .from('categories')
            .insert({ name: name.trim(), type, outlet_id: user.outlet_id })
            .select('id')
            .single();
          if (fbErr) throw fbErr;
          savedId = fbInserted?.id || null;
        } else {
          savedId = inserted?.id || null;
        }
      }

      if (savedId) {
        await catalogMetaService.saveCategoryMeta(user.outlet_id, savedId, {
          target_gender: type === 'product' ? 'unisex' : targetGender,
          icon_name: iconName,
          sort_order: parseInt(sortOrder, 10) || 1,
        });
      }

      setFormOpen(false);
      fetchCategories();
    } catch {
      Alert.alert('Gagal', 'Tidak dapat menyimpan kategori.');
    } finally {
      setSaving(false);
    }
  };

  const handleSeedPresetCategories = async () => {
    if (!user?.outlet_id || seeding) return;
    setSeeding(true);
    try {
      const existingNames = new Set(categories.map((c) => c.name.toLowerCase().trim()));
      const toInsert = SALON_BARBER_PRESET_CATEGORIES.filter(
        (preset) => !existingNames.has(preset.name.toLowerCase().trim())
      );

      for (const preset of toInsert) {
        const fullPayload = {
          outlet_id: user.outlet_id,
          name: preset.name,
          type: preset.type,
          target_gender: preset.target_gender,
          icon_name: preset.icon_name,
          sort_order: preset.sort_order,
        };
        let catId: string | null = null;
        const { data, error } = await supabase.from('categories').insert(fullPayload).select('id').single();
        if (error) {
          const { data: fb } = await supabase
            .from('categories')
            .insert({ outlet_id: user.outlet_id, name: preset.name, type: preset.type })
            .select('id')
            .single();
          catId = fb?.id || null;
        } else {
          catId = data?.id || null;
        }
        if (catId) {
          await catalogMetaService.saveCategoryMeta(user.outlet_id, catId, {
            target_gender: preset.target_gender,
            icon_name: preset.icon_name,
            sort_order: preset.sort_order,
          });
        }
      }
      await fetchCategories();
      Alert.alert(
        'Preset Kategori Siap',
        toInsert.length > 0
          ? `${toInsert.length} kategori terstruktur (Pria, Wanita, Anak & Produk) berhasil ditambahkan.`
          : 'Semua kategori preset sudah tersedia.'
      );
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat kategori preset.');
    } finally {
      setSeeding(false);
    }
  };

  const handleDelete = (id: string) => {
    Alert.alert('Hapus Kategori', 'Yakin ingin menghapus kategori ini?', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          try {
            await supabase.from('categories').delete().eq('id', id);
            fetchCategories();
          } catch {
            Alert.alert('Gagal', 'Tidak dapat menghapus kategori.');
          }
        },
      },
    ]);
  };

  return (
    <ListScreenShell
      title="Hierarki Kategori"
      subtitle="Segmen Gender (Pria/Wanita/Anak) → Kategori → Layanan"
      stats={[
        { label: 'Pria', value: String(maleCount) },
        { label: 'Wanita', value: String(femaleCount) },
        { label: 'Anak/Umum', value: String(kidsUnisexCount) },
        { label: 'Produk', value: String(productCount) },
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
      onChipPress={setChip}
      onAdd={() => openForm()}
      onRefresh={fetchCategories}
      refreshing={loading}
    >
      {/* Banner 1-Klik Preset Hierarki Kategori */}
      <View
        style={[
          styles.presetBanner,
          { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
        ]}
      >
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <MaterialCommunityIcons name="sitemap-outline" size={18} color={colors.accent} />
            <Text style={[TYPE.labelSemiBold, { color: colors.text }]}>
              Struktur Katalog: Gender → Kategori → Layanan
            </Text>
          </View>
          <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, fontSize: 12, marginTop: 2 }]}>
            Kelompokkan kategori berdasarkan segmen Pria (Gentlemen), Wanita (Ladies), atau Anak agar mudah dipilih di Kasir & Booking.
          </Text>
        </View>
        <TouchableOpacity
          style={[styles.presetBtn, { backgroundColor: colors.accentLight, borderColor: colors.accent }]}
          onPress={handleSeedPresetCategories}
          disabled={seeding}
        >
          {seeding ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <>
              <MaterialCommunityIcons name="auto-fix" size={16} color={colors.accent} />
              <Text style={{ fontSize: 12, fontFamily: FONTS.sansBold, color: colors.accent, marginLeft: 5 }}>
                + Preset Lengkap
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {loading ? (
        <SkeletonRows rows={4} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="inbox-outline"
          message={
            chip === 'all'
              ? 'Belum ada kategori. Klik "+ Preset Lengkap" di atas untuk mengisi otomatis.'
              : 'Tidak ada kategori di segmen ini.'
          }
        />
      ) : (
        filtered.map((cat) => {
          const gMeta = getGenderMeta(cat.target_gender);
          const itemCount = getItemCountInCat(cat.id);
          return (
            <TouchableOpacity
              key={cat.id}
              activeOpacity={0.75}
              onPress={() => openForm(cat)}
              style={[
                styles.catCard,
                { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
              ]}
            >
              <View
                style={[
                  styles.iconBox,
                  { backgroundColor: cat.type === 'product' ? colors.warningLight : gMeta.bg },
                ]}
              >
                <MaterialCommunityIcons
                  name={(cat.icon_name || 'content-cut') as any}
                  size={22}
                  color={cat.type === 'product' ? colors.warningInk : gMeta.color}
                />
              </View>

              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Text style={[TYPE.cardTitle, { color: colors.text }]}>{cat.name}</Text>
                  <View
                    style={[
                      styles.genderBadge,
                      {
                        backgroundColor: cat.type === 'product' ? colors.warningLight : gMeta.bg,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={(cat.type === 'product' ? 'package-variant-closed' : gMeta.icon) as any}
                      size={12}
                      color={cat.type === 'product' ? colors.warningInk : gMeta.color}
                    />
                    <Text
                      style={{
                        fontSize: 11,
                        fontFamily: FONTS.sansBold,
                        color: cat.type === 'product' ? colors.warningInk : gMeta.color,
                        marginLeft: 4,
                      }}
                    >
                      {cat.type === 'product' ? 'Produk Retail' : gMeta.label}
                    </Text>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 }}>
                  <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, fontSize: 12 }]}>
                    {itemCount} {cat.type === 'product' ? 'Produk' : 'Layanan'} di dalam kategori ini
                  </Text>
                  <Text style={[TYPE.monoXs, { color: colors.textLight }]}>
                    Urutan #{cat.sort_order ?? 1}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                style={[
                  styles.manageItemsBtn,
                  { backgroundColor: colors.fill, borderColor: colors.borderSubtle },
                ]}
                onPress={() =>
                  navigation.navigate('ManageProducts', {
                    filterGender: cat.type === 'product' ? 'product' : cat.target_gender,
                    filterCategoryId: cat.id,
                  })
                }
              >
                <Text style={{ fontSize: 11, fontFamily: FONTS.sansSemiBold, color: colors.text }}>
                  Lihat Isi
                </Text>
                <MaterialCommunityIcons name="chevron-right" size={15} color={colors.textSecondary} />
              </TouchableOpacity>
            </TouchableOpacity>
          );
        })
      )}

      <Sheet
        visible={formOpen}
        onClose={() => setFormOpen(false)}
        title={editId ? 'Ubah Kategori' : 'Tambah Kategori Baru'}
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
              disabled={saving || !name.trim()}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Simpan Kategori</Text>
              )}
            </TouchableOpacity>
          </View>
        }
      >
        <FormField
          label="NAMA KATEGORI"
          value={name}
          onChangeText={setName}
          placeholder="Contoh: Haircut & Styling Pria / Coloring Wanita"
        />

        <FormField
          label="TIPE KATALOG"
          type="seg"
          value={type}
          options={[
            { label: '✂️ Layanan (Service)', value: 'service' },
            { label: '📦 Produk Jualan', value: 'product' },
          ]}
          onSelect={(v) => setType(v as 'service' | 'product')}
        />

        {type === 'service' && (
          <View style={{ marginBottom: 16 }}>
            <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8, fontSize: 12 }]}>
              SEGMEN GENDER (LEVEL 1)
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {GENDER_SEGMENTS.map((seg) => {
                const selected = targetGender === seg.value;
                return (
                  <TouchableOpacity
                    key={seg.value}
                    onPress={() => setTargetGender(seg.value)}
                    style={[
                      styles.genderOptionCard,
                      {
                        backgroundColor: selected ? seg.bg : colors.fill,
                        borderColor: selected ? seg.color : colors.borderSubtle,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={seg.icon as any}
                      size={20}
                      color={selected ? seg.color : colors.textSecondary}
                    />
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          fontSize: 13,
                          fontFamily: FONTS.sansBold,
                          color: selected ? seg.color : colors.text,
                        }}
                      >
                        {seg.label}
                      </Text>
                      <Text style={{ fontSize: 11, color: colors.textSecondary }} numberOfLines={1}>
                        {seg.subtitle}
                      </Text>
                    </View>
                    {selected && (
                      <MaterialCommunityIcons name="check-circle" size={18} color={seg.color} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        <View style={{ marginBottom: 16 }}>
          <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8, fontSize: 12 }]}>
            IKON KATEGORI
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {CATEGORY_ICON_OPTIONS.map((opt) => {
              const active = iconName === opt.icon;
              return (
                <TouchableOpacity
                  key={opt.icon}
                  onPress={() => setIconName(opt.icon)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderRadius: 10,
                    borderWidth: 1,
                    backgroundColor: active ? colors.accentLight : colors.fill,
                    borderColor: active ? colors.accent : colors.borderSubtle,
                  }}
                >
                  <MaterialCommunityIcons
                    name={opt.icon as any}
                    size={16}
                    color={active ? colors.accent : colors.textSecondary}
                  />
                  <Text
                    style={{
                      fontSize: 11,
                      fontFamily: active ? FONTS.sansBold : FONTS.sansMedium,
                      color: active ? colors.accent : colors.text,
                    }}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <FormField
          label="URUTAN TAMPIL (SORT ORDER)"
          type="num"
          value={sortOrder}
          onChangeText={setSortOrder}
          placeholder="1"
        />

        {editId && (
          <TouchableOpacity
            onPress={() => {
              setFormOpen(false);
              handleDelete(editId);
            }}
            style={{ marginTop: 8 }}
          >
            <Text style={[TYPE.body, { color: colors.error, textAlign: 'center' }]}>
              Hapus kategori ini
            </Text>
          </TouchableOpacity>
        )}
      </Sheet>
    </ListScreenShell>
  );
};

const styles = StyleSheet.create({
  presetBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 12,
    gap: 12,
  },
  presetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  catCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 10,
    gap: 12,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  genderBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  manageItemsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    gap: 2,
  },
  genderOptionCard: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
});
