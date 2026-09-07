import React, { useEffect, useState, useMemo } from 'react';
import { View, StyleSheet, FlatList, Alert, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Text,
  Button,
  FAB,
  Dialog,
  Portal,
  TextInput,
  IconButton,
  ActivityIndicator,
  Searchbar,
  useTheme,
} from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { COLORS } from '../../constants/theme';
import { Customer } from '../../types';

type CustomerTab = 'all' | 'new' | 'returning';

const isNewCustomer = (createdAt: string): boolean => {
  const created = new Date(createdAt);
  const oneMonthAgo = new Date();
  oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
  return created >= oneMonthAgo;
};

export const ManageCustomers: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const theme = useTheme();
  const { colors } = useAppTheme();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<CustomerTab>('all');

  const [visible, setVisible] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);

  const fetchCustomers = async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('customers')
        .select('*')
        .eq('outlet_id', user.outlet_id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setCustomers((data as Customer[]) || []);
    } catch (err) {
      console.error('Error fetching customers:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCustomers();
  }, [user]);

  const filteredCustomers = useMemo(() => {
    let list = customers;

    if (activeTab === 'new') {
      list = list.filter(c => isNewCustomer(c.created_at));
    } else if (activeTab === 'returning') {
      list = list.filter(c => !isNewCustomer(c.created_at));
    }

    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        c =>
          c.name.toLowerCase().includes(q) ||
          (c.phone && c.phone.includes(q)) ||
          (c.email && c.email.toLowerCase().includes(q))
      );
    }

    return list;
  }, [customers, activeTab, search]);

  const counts = useMemo(() => {
    const newCount = customers.filter(c => isNewCustomer(c.created_at)).length;
    return { all: customers.length, new: newCount, returning: customers.length - newCount };
  }, [customers]);

  const handleOpenDialog = (cust?: Customer) => {
    if (cust) {
      setEditId(cust.id);
      setName(cust.name);
      setPhone(cust.phone || '');
      setEmail(cust.email || '');
    } else {
      setEditId(null);
      setName('');
      setPhone('');
      setEmail('');
    }
    setVisible(true);
  };

  const handleCloseDialog = () => {
    setVisible(false);
    setEditId(null);
  };

  const handleSave = async () => {
    if (!name.trim() || !user?.outlet_id) return;

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        phone: phone.trim() || null,
        email: email.trim() || null,
        outlet_id: user.outlet_id,
      };

      if (editId) {
        const { error } = await supabase
          .from('customers')
          .update(payload)
          .eq('id', editId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('customers').insert(payload);
        if (error) throw error;
      }
      handleCloseDialog();
      fetchCustomers();
    } catch (err) {
      console.error('Error saving customer:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    Alert.alert(
      'Konfirmasi Hapus',
      'Apakah Anda yakin ingin menghapus pelanggan ini?',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: async () => {
            try {
              const { error } = await supabase.from('customers').delete().eq('id', id);
              if (error) throw error;
              fetchCustomers();
            } catch (err) {
              console.error('Error deleting customer:', err);
            }
          },
        },
      ]
    );
  };

  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  const tabs: { key: CustomerTab; label: string; count: number }[] = [
    { key: 'all', label: 'Semua', count: counts.all },
    { key: 'new', label: 'Baru', count: counts.new },
    { key: 'returning', label: 'Lama', count: counts.returning },
  ];

  const renderCustomerItem = ({ item }: { item: Customer }) => {
    const isNew = isNewCustomer(item.created_at);
    return (
      <View style={[styles.customerCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.customerCardLeft}>
          <View style={[styles.avatar, { backgroundColor: isNew ? colors.accentLight : colors.primaryLight }]}>
            <MaterialCommunityIcons
              name={isNew ? 'account-plus' : 'account-check'}
              size={22}
              color={isNew ? colors.accent : colors.primary}
            />
          </View>
          <View style={styles.customerInfo}>
            <View style={styles.nameRow}>
              <Text style={[styles.customerName, { color: colors.text }]}>{item.name}</Text>
              <View style={[styles.badge, { backgroundColor: isNew ? colors.accentLight : colors.primaryLight }]}>
                <Text style={[styles.badgeText, { color: isNew ? colors.accent : colors.textSecondary }]}>
                  {isNew ? 'Baru' : 'Lama'}
                </Text>
              </View>
            </View>
            {item.phone && (
              <Text style={styles.customerDetail}>
                <MaterialCommunityIcons name="phone" size={12} color={colors.textLight} /> {item.phone}
              </Text>
            )}
            {item.email && (
              <Text style={styles.customerDetail}>
                <MaterialCommunityIcons name="email-outline" size={12} color={colors.textLight} /> {item.email}
              </Text>
            )}
            <Text style={styles.customerDate}>Terdaftar {formatDate(item.created_at)}</Text>
          </View>
        </View>
        <View style={styles.actionRow}>
          <IconButton icon="pencil-outline" size={20} iconColor={colors.textSecondary} onPress={() => handleOpenDialog(item)} />
          <IconButton icon="delete-outline" size={20} iconColor={colors.error} onPress={() => handleDelete(item.id)} />
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <IconButton icon="arrow-left" size={24} onPress={() => navigation.goBack()} />
        <Text variant="titleLarge" style={[styles.headerTitle, { color: colors.text }]}>
          Pelanggan
        </Text>
        <View style={{ width: 48 }} />
      </View>

      <View style={styles.statsRow}>
        <View style={[styles.statBox, { backgroundColor: colors.accentLight }]}>
          <Text style={[styles.statNumber, { color: colors.accent }]}>{counts.new}</Text>
          <Text style={styles.statLabel}>Pelanggan Baru</Text>
        </View>
        <View style={[styles.statBox, { backgroundColor: colors.primaryLight }]}>
          <Text style={[styles.statNumber, { color: colors.primary }]}>{counts.returning}</Text>
          <Text style={styles.statLabel}>Pelanggan Lama</Text>
        </View>
        <View style={[styles.statBox, { backgroundColor: colors.successLight }]}>
          <Text style={[styles.statNumber, { color: colors.success }]}>{counts.all}</Text>
          <Text style={styles.statLabel}>Total</Text>
        </View>
      </View>

      <View style={styles.tabRow}>
        {tabs.map(tab => (
          <TouchableOpacity
            key={tab.key}
            style={[styles.tabItem, activeTab === tab.key && styles.tabItemActive]}
            onPress={() => setActiveTab(tab.key)}
            activeOpacity={0.7}
          >
            <Text style={[styles.tabText, activeTab === tab.key && styles.tabTextActive]}>
              {tab.label} ({tab.count})
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.searchContainer}>
        <Searchbar
          placeholder="Cari nama, HP, atau email..."
          value={search}
          onChangeText={setSearch}
          style={[styles.searchBar, { backgroundColor: colors.surface, borderColor: colors.border }]}
          inputStyle={styles.searchInput}
          elevation={0}
        />
      </View>

      {loading ? (
        <ActivityIndicator style={styles.centered} size="large" color={colors.accent} />
      ) : (
        <FlatList
          data={filteredCustomers}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContainer}
          renderItem={renderCustomerItem}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <MaterialCommunityIcons name="account-search" size={48} color={colors.textLight} />
              <Text style={styles.emptyText}>
                {search ? 'Tidak ada pelanggan yang cocok.' : 'Belum ada pelanggan. Klik + untuk menambahkan.'}
              </Text>
            </View>
          }
        />
      )}

      <Portal>
        <Dialog visible={visible} onDismiss={handleCloseDialog}>
          <Dialog.Title>{editId ? 'Ubah Pelanggan' : 'Tambah Pelanggan Baru'}</Dialog.Title>
          <Dialog.Content>
            <TextInput
              label="Nama Lengkap *"
              value={name}
              onChangeText={setName}
              mode="outlined"
              style={styles.input}
              left={<TextInput.Icon icon="account" />}
            />
            <TextInput
              label="Nomor HP"
              value={phone}
              onChangeText={setPhone}
              mode="outlined"
              keyboardType="phone-pad"
              style={styles.input}
              left={<TextInput.Icon icon="phone" />}
            />
            <TextInput
              label="Email"
              value={email}
              onChangeText={setEmail}
              mode="outlined"
              keyboardType="email-address"
              autoCapitalize="none"
              style={styles.input}
              left={<TextInput.Icon icon="email" />}
            />
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={handleCloseDialog} disabled={saving}>
              Batal
            </Button>
            <Button onPress={handleSave} loading={saving} disabled={saving || !name.trim()}>
              Simpan
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <FAB icon="plus" style={styles.fab} onPress={() => handleOpenDialog()} color="#FFFFFF" />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTitle: {
    fontWeight: 'bold',
    color: COLORS.text,
  },
  statsRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10,
  },
  statBox: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  statNumber: {
    fontSize: 22,
    fontWeight: 'bold',
  },
  statLabel: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  tabRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    marginBottom: 8,
    gap: 8,
  },
  tabItem: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  tabItemActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  tabText: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  tabTextActive: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  searchContainer: {
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  searchBar: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    height: 46,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  searchInput: {
    fontSize: 14,
  },
  listContainer: {
    paddingHorizontal: 16,
    paddingBottom: 80,
  },
  customerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  customerCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  customerInfo: {
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 2,
  },
  customerName: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.text,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '600',
  },
  customerDetail: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  customerDate: {
    fontSize: 11,
    color: COLORS.textLight,
    marginTop: 3,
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
    gap: 12,
  },
  emptyText: {
    color: COLORS.textSecondary,
    textAlign: 'center',
    fontSize: 14,
  },
  fab: {
    position: 'absolute',
    margin: 16,
    right: 0,
    bottom: 36,
    backgroundColor: COLORS.accent,
  },
  input: {
    marginBottom: 12,
  },
});
