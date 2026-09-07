import React, { useEffect, useState } from 'react';
import { View, StyleSheet, FlatList, Alert } from 'react-native';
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
} from 'react-native-paper';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { COLORS } from '../../constants/theme';
import { Category } from '../../types';

export const ManageCategories: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const theme = useTheme();
  const { colors } = useAppTheme();

  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(false);

  // Dialog States
  const [visible, setVisible] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [categoryName, setCategoryName] = useState('');
  const [categoryType, setCategoryType] = useState<'product' | 'service'>('service');
  const [saving, setSaving] = useState(false);

  const fetchCategories = async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('categories')
        .select('*')
        .eq('outlet_id', user.outlet_id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setCategories((data as Category[]) || []);
    } catch (err) {
      console.error('Error fetching categories:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCategories();
  }, [user]);

  const handleOpenDialog = (category?: Category) => {
    if (category) {
      setEditId(category.id);
      setCategoryName(category.name);
      setCategoryType(category.type);
    } else {
      setEditId(null);
      setCategoryName('');
      setCategoryType('service');
    }
    setVisible(true);
  };

  const handleCloseDialog = () => {
    setVisible(false);
    setCategoryName('');
    setEditId(null);
  };

  const handleSave = async () => {
    if (!categoryName.trim() || !user?.outlet_id) return;

    setSaving(true);
    try {
      if (editId) {
        // Update
        const { error } = await supabase
          .from('categories')
          .update({
            name: categoryName.trim(),
            type: categoryType,
          })
          .eq('id', editId);
        if (error) throw error;
      } else {
        // Insert
        const { error } = await supabase.from('categories').insert({
          name: categoryName.trim(),
          type: categoryType,
          outlet_id: user.outlet_id,
        });
        if (error) throw error;
      }
      handleCloseDialog();
      fetchCategories();
    } catch (err) {
      console.error('Error saving category:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    Alert.alert(
      'Konfirmasi Hapus',
      'Apakah Anda yakin ingin menghapus kategori ini?',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: async () => {
            try {
              const { error } = await supabase.from('categories').delete().eq('id', id);
              if (error) throw error;
              fetchCategories();
            } catch (err) {
              console.error('Error deleting category:', err);
            }
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <IconButton icon="arrow-left" size={24} onPress={() => navigation.goBack()} />
        <Text variant="titleLarge" style={[styles.headerTitle, { color: colors.text }]}>
          Kelola Kategori
        </Text>
      </View>

      {loading ? (
        <ActivityIndicator style={styles.centered} size="large" />
      ) : (
        <FlatList
          data={categories}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContainer}
          renderItem={({ item }) => (
            <List.Item
              title={item.name}
              description={`Tipe: ${item.type === 'service' ? 'Layanan/Jasa' : 'Produk Fisik'}`}
              left={props => (
                <List.Icon
                  {...props}
                  icon={item.type === 'service' ? 'content-cut' : 'package-variant-closed'}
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
              style={[styles.listItem, { backgroundColor: colors.surface }]}
            />
          )}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Belum ada kategori. Klik + untuk menambahkan.</Text>
            </View>
          }
        />
      )}

      {/* dialog Portal */}
      <Portal>
        <Dialog visible={visible} onDismiss={handleCloseDialog}>
          <Dialog.Title>{editId ? 'Ubah Kategori' : 'Tambah Kategori Baru'}</Dialog.Title>
          <Dialog.Content>
            <TextInput
              label="Nama Kategori"
              value={categoryName}
              onChangeText={setCategoryName}
              mode="outlined"
              style={styles.input}
            />

            <Text variant="titleSmall" style={styles.radioLabel}>
              Tipe Kategori:
            </Text>
            <RadioButton.Group
              onValueChange={value => setCategoryType(value as 'product' | 'service')}
              value={categoryType}
            >
              <View style={styles.radioRow}>
                <View style={styles.radioOption}>
                  <RadioButton value="service" />
                  <Text>Layanan/Jasa</Text>
                </View>
                <View style={styles.radioOption}>
                  <RadioButton value="product" />
                  <Text>Produk Fisik</Text>
                </View>
              </View>
            </RadioButton.Group>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={handleCloseDialog} disabled={saving}>
              Batal
            </Button>
            <Button onPress={handleSave} loading={saving} disabled={saving || !categoryName.trim()}>
              Simpan
            </Button>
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
    marginBottom: 15,
  },
  radioLabel: {
    marginTop: 10,
    fontWeight: '600',
  },
  radioRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: 5,
  },
  radioOption: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
