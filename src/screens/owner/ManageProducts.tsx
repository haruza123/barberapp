import React, { useEffect, useState } from 'react';
import { View, StyleSheet, FlatList, ScrollView, Alert, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Text,
  Button,
  FAB,
  Dialog,
  Portal,
  TextInput,
  RadioButton,
  List,
  IconButton,
  ActivityIndicator,
  useTheme,
  SegmentedButtons,
} from 'react-native-paper';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { COLORS } from '../../constants/theme';
import { ProductService, Category } from '../../types';

export const ManageProducts: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const theme = useTheme();
  const { colors } = useAppTheme();

  const [items, setItems] = useState<ProductService[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(false);
  const [filterType, setFilterType] = useState<string>('all');

  // Dialog States
  const [visible, setVisible] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [type, setType] = useState<'product' | 'service'>('service');
  const [stock, setStock] = useState('0');
  const [commissionType, setCommissionType] = useState<'percentage' | 'fixed'>('percentage');
  const [commissionValue, setCommissionValue] = useState('0');
  const [categoryId, setCategoryId] = useState<string>('');
  const [duration, setDuration] = useState('30');
  
  // Category Picker Dialog
  const [catPickerVisible, setCatPickerVisible] = useState(false);

  const [saving, setSaving] = useState(false);

  const fetchData = async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      // 1. Ambil Produk & Layanan
      const { data: itemsData, error: itemsErr } = await supabase
        .from('products_services')
        .select('*')
        .eq('outlet_id', user.outlet_id)
        .order('name');

      if (itemsErr) throw itemsErr;
      setItems((itemsData as ProductService[]) || []);

      // 2. Ambil Kategori untuk dropdown
      const { data: catData, error: catErr } = await supabase
        .from('categories')
        .select('*')
        .eq('outlet_id', user.outlet_id);

      if (catErr) throw catErr;
      setCategories((catData as Category[]) || []);
    } catch (err) {
      console.error('Error fetching products/services:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

  const handleOpenDialog = (item?: ProductService) => {
    if (item) {
      setEditId(item.id);
      setName(item.name);
      setPrice(item.price.toString());
      setCostPrice(item.cost_price.toString());
      setType(item.type);
      setStock(item.stock.toString());
      setCommissionType(item.commission_type);
      setCommissionValue(item.commission_value.toString());
      setCategoryId(item.category_id || '');
      setDuration((item.duration || 30).toString());
    } else {
      setEditId(null);
      setName('');
      setPrice('');
      setCostPrice('0');
      setType('service');
      setStock('0');
      setCommissionType('percentage');
      setCommissionValue('0');
      setCategoryId('');
      setDuration('30');
    }
    setVisible(true);
  };

  const handleCloseDialog = () => {
    setVisible(false);
    setEditId(null);
  };

  const handleSave = async () => {
    if (!name.trim() || !price || !user?.outlet_id) return;

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        price: parseFloat(price) || 0,
        cost_price: parseFloat(costPrice) || 0,
        type,
        stock: type === 'product' ? parseInt(stock) || 0 : 0,
        commission_type: commissionType,
        commission_value: parseFloat(commissionValue) || 0,
        category_id: categoryId === '' ? null : categoryId,
        outlet_id: user.outlet_id,
        duration: type === 'service' ? (parseInt(duration) || 30) : null,
      };

      if (editId) {
        const { error } = await supabase
          .from('products_services')
          .update(payload)
          .eq('id', editId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('products_services').insert(payload);
        if (error) throw error;
      }
      handleCloseDialog();
      fetchData();
    } catch (err) {
      console.error('Error saving item:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    Alert.alert(
      'Konfirmasi Hapus',
      'Apakah Anda yakin ingin menghapus produk/layanan ini?',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: async () => {
            try {
              const { error } = await supabase.from('products_services').delete().eq('id', id);
              if (error) throw error;
              fetchData();
            } catch (err) {
              console.error('Error deleting item:', err);
            }
          },
        },
      ]
    );
  };

  const filteredItems = items.filter(item => {
    if (filterType === 'all') return true;
    return item.type === filterType;
  });

  const getCategoryName = (id: string | null) => {
    if (!id) return 'Tanpa Kategori';
    const cat = categories.find(c => c.id === id);
    return cat ? cat.name : 'Tanpa Kategori';
  };

  const formatRupiah = (val: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(val);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <IconButton icon="arrow-left" size={24} onPress={() => navigation.goBack()} />
        <Text variant="titleLarge" style={[styles.headerTitle, { color: colors.text }]}>
          Produk & Layanan (Jasa)
        </Text>
      </View>

      {/* Segmented Buttons Filter */}
      <View style={[styles.filterRow, { backgroundColor: colors.surface }]}>
        <SegmentedButtons
          value={filterType}
          onValueChange={setFilterType}
          buttons={[
            { value: 'all', label: 'Semua' },
            { value: 'service', label: 'Layanan/Jasa' },
            { value: 'product', label: 'Produk Fisik' },
          ]}
          style={styles.segmented}
        />
      </View>

      {loading ? (
        <ActivityIndicator style={styles.centered} size="large" />
      ) : (
        <FlatList
          data={filteredItems}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContainer}
          renderItem={({ item }) => (
            <List.Item
              title={item.name}
              description={`${formatRupiah(item.price)} | Kategori: ${getCategoryName(item.category_id)}${item.type === 'product' ? ` | Stok: ${item.stock}` : ` | ⏱️ ${item.duration || 30} m`}`}
              left={props => (
                <List.Icon
                  {...props}
                  icon={item.type === 'service' ? 'scissors-cutting' : 'shopping'}
                  color={item.type === 'service' ? theme.colors.primary : '#fb8c00'}
                />
              )}
              right={() => (
                <View style={styles.actionRow}>
                  <IconButton icon="pencil" size={20} onPress={() => handleOpenDialog(item)} />
                  <IconButton
                    icon="delete"
                    iconColor={theme.colors.error}
                    size={20}
                    onPress={() => handleDelete(item.id)}
                  />
                </View>
              )}
              style={styles.listItem}
            />
          )}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>Belum ada produk/layanan. Klik + untuk menambahkan.</Text>
            </View>
          }
        />
      )}

      {/* Form Dialog */}
      <Portal>
        <Dialog visible={visible} onDismiss={handleCloseDialog}>
          <Dialog.Title>{editId ? 'Ubah Produk/Jasa' : 'Tambah Produk/Jasa Baru'}</Dialog.Title>
          <Dialog.Content>
            <ScrollView style={{ maxHeight: 350 }} keyboardShouldPersistTaps="handled">
              <TextInput
                label="Nama Item *"
                value={name}
                onChangeText={setName}
                mode="outlined"
                style={styles.input}
              />

              <View style={styles.radioBlock}>
                <Text style={styles.label}>Tipe Item:</Text>
                <RadioButton.Group
                  onValueChange={value => {
                    setType(value as 'product' | 'service');
                    if (value === 'service') setStock('0');
                  }}
                  value={type}
                >
                  <View style={styles.radioRow}>
                    <View style={styles.radioOption}>
                      <RadioButton value="service" />
                      <Text>Jasa/Layanan</Text>
                    </View>
                    <View style={styles.radioOption}>
                      <RadioButton value="product" />
                      <Text>Produk Fisik</Text>
                    </View>
                  </View>
                </RadioButton.Group>
              </View>

              <TextInput
                label="Harga Jual *"
                value={price}
                onChangeText={setPrice}
                mode="outlined"
                keyboardType="numeric"
                style={styles.input}
              />

              <TextInput
                label="Harga Modal"
                value={costPrice}
                onChangeText={setCostPrice}
                mode="outlined"
                keyboardType="numeric"
                style={styles.input}
              />

              {type === 'product' && (
                <TextInput
                  label="Jumlah Stok"
                  value={stock}
                  onChangeText={setStock}
                  mode="outlined"
                  keyboardType="numeric"
                  style={styles.input}
                />
              )}

              {type === 'service' && (
                <TextInput
                  label="Durasi Layanan (Menit)"
                  value={duration}
                  onChangeText={setDuration}
                  mode="outlined"
                  keyboardType="numeric"
                  style={styles.input}
                />
              )}

              {/* Visual Interactive Category Chips Picker */}
              <Text style={[styles.label, { marginTop: 4 }]}>Pilih Kategori:</Text>
              <View style={styles.categoryChipContainer}>
                <TouchableOpacity
                  style={[styles.categoryChip, !categoryId && styles.categoryChipActive]}
                  onPress={() => setCategoryId('')}
                  activeOpacity={0.7}
                >
                  <MaterialCommunityIcons
                    name={!categoryId ? 'check-circle' : 'circle-outline'}
                    size={15}
                    color={!categoryId ? '#FFFFFF' : colors.textSecondary}
                  />
                  <Text style={[styles.categoryChipText, !categoryId && styles.categoryChipTextActive]}>
                    Semua / Tanpa Kategori
                  </Text>
                </TouchableOpacity>

                {categories
                  .filter(c => c.type === type)
                  .map(cat => {
                    const isSelected = categoryId === cat.id;
                    return (
                      <TouchableOpacity
                        key={cat.id}
                        style={[styles.categoryChip, isSelected && styles.categoryChipActive]}
                        onPress={() => setCategoryId(cat.id)}
                        activeOpacity={0.7}
                      >
                        <MaterialCommunityIcons
                          name={isSelected ? 'check-circle' : 'tag-outline'}
                          size={15}
                          color={isSelected ? '#FFFFFF' : colors.accent}
                        />
                        <Text style={[styles.categoryChipText, isSelected && styles.categoryChipTextActive]}>
                          {cat.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
              </View>

              {/* Komisi Setup */}
              <View style={styles.commissionBlock}>
                <Text style={styles.label}>Tipe Komisi Karyawan:</Text>
                <RadioButton.Group
                  onValueChange={value => setCommissionType(value as 'percentage' | 'fixed')}
                  value={commissionType}
                >
                  <View style={styles.radioRow}>
                    <View style={styles.radioOption}>
                      <RadioButton value="percentage" />
                      <Text>Persen (%)</Text>
                    </View>
                    <View style={styles.radioOption}>
                      <RadioButton value="fixed" />
                      <Text>Nominal Tetap (Rp)</Text>
                    </View>
                  </View>
                </RadioButton.Group>

                <TextInput
                  label={commissionType === 'percentage' ? 'Nilai Komisi (%)' : 'Nilai Komisi (Rupiah)'}
                  value={commissionValue}
                  onChangeText={setCommissionValue}
                  mode="outlined"
                  keyboardType="numeric"
                  style={styles.input}
                />
              </View>
            </ScrollView>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={handleCloseDialog} disabled={saving}>
              Batal
            </Button>
            <Button onPress={handleSave} loading={saving} disabled={saving || !name.trim() || !price}>
              Simpan
            </Button>
          </Dialog.Actions>
        </Dialog>

        {/* Category Picker Dialog */}
        <Dialog visible={catPickerVisible} onDismiss={() => setCatPickerVisible(false)}>
          <Dialog.Title>Pilih Kategori</Dialog.Title>
          <Dialog.Content>
            <ScrollView style={{ maxHeight: 250 }}>
              <TouchableOpacity
                style={[styles.catOption, !categoryId && styles.catOptionActive]}
                onPress={() => { setCategoryId(''); setCatPickerVisible(false); }}
              >
                <MaterialCommunityIcons name="close-circle-outline" size={20} color={!categoryId ? colors.accent : colors.textLight} />
                <Text style={[styles.catOptionText, !categoryId && styles.catOptionTextActive]}>Tanpa Kategori</Text>
                {!categoryId && <MaterialCommunityIcons name="check" size={18} color={colors.accent} />}
              </TouchableOpacity>
              {categories
                .filter(c => c.type === type)
                .map(cat => (
                  <TouchableOpacity
                    key={cat.id}
                    style={[styles.catOption, categoryId === cat.id && styles.catOptionActive]}
                    onPress={() => { setCategoryId(cat.id); setCatPickerVisible(false); }}
                  >
                    <MaterialCommunityIcons name="shape-outline" size={20} color={categoryId === cat.id ? colors.accent : colors.textSecondary} />
                    <Text style={[styles.catOptionText, categoryId === cat.id && styles.catOptionTextActive]}>{cat.name}</Text>
                    {categoryId === cat.id && <MaterialCommunityIcons name="check" size={18} color={colors.accent} />}
                  </TouchableOpacity>
                ))}
            </ScrollView>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setCatPickerVisible(false)}>Tutup</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <FAB icon="plus" style={styles.fab} onPress={() => handleOpenDialog()} />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F7FA',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  headerTitle: {
    fontWeight: 'bold',
    marginLeft: 10,
  },
  filterRow: {
    padding: 10,
    backgroundColor: '#ffffff',
  },
  segmented: {
    borderRadius: 8,
  },
  listContainer: {
    padding: 10,
    paddingBottom: 80,
  },
  listItem: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    marginBottom: 8,
    elevation: 1,
  },
  actionRow: {
    flexDirection: 'row',
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContainer: {
    padding: 40,
    alignItems: 'center',
  },
  emptyText: {
    color: '#888',
    textAlign: 'center',
  },
  fab: {
    position: 'absolute',
    margin: 16,
    right: 0,
    bottom: 36,
    backgroundColor: COLORS.accent,
  },
  input: {
    marginBottom: 10,
  },
  label: {
    fontWeight: '600',
    marginBottom: 5,
  },
  radioBlock: {
    marginVertical: 10,
  },
  radioRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 10,
  },
  radioOption: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  categoryChipContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
    marginTop: 4,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#F9FAFB',
  },
  categoryChipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  categoryChipText: {
    fontSize: 12,
    color: '#4B5563',
    fontWeight: '500',
  },
  categoryChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  catPicker: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 14,
    marginBottom: 10,
    backgroundColor: '#FAFAFA',
  },
  catPickerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  catPickerText: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
  },
  catOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 8,
    marginBottom: 4,
    gap: 10,
  },
  catOptionActive: {
    backgroundColor: '#E3F2FD',
  },
  catOptionText: {
    flex: 1,
    fontSize: 14,
    color: '#333',
  },
  catOptionTextActive: {
    color: COLORS.accent,
    fontWeight: '600',
  },
  commissionBlock: {
    marginTop: 15,
    borderTopWidth: 1,
    borderTopColor: '#eee',
    paddingTop: 10,
  },
});
