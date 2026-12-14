import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  View, StyleSheet, FlatList, TouchableOpacity, Alert, RefreshControl,
  useWindowDimensions, TextInput as RNTextInput, Modal, Linking, ScrollView,
} from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { FONTS, TYPE } from '../../constants/typography';
import { formatPhoneIntl } from '../../constants/theme';
import { InternalSupply, InternalSupplyLog, Supplier } from '../../types';
import { EmptyState, Sheet, FormField, SkeletonRows } from '../../components';

const COMMON_SUPPLY_TEMPLATES = [
  { name: 'Silet Cukur (Razor Blades)', unit: 'box', min_stock: 5 },
  { name: 'Bedak Leher (Neck Powder)', unit: 'botol', min_stock: 3 },
  { name: 'Tissue Leher (Neck Paper Roll)', unit: 'roll', min_stock: 5 },
  { name: 'Shaving Gel / Foam', unit: 'botol', min_stock: 3 },
  { name: 'Barbicide / Cairan Disinfektan', unit: 'botol', min_stock: 2 },
  { name: 'Sampo Backbar', unit: 'botol', min_stock: 2 },
  { name: 'Hair Tonic Backbar', unit: 'botol', min_stock: 2 },
];

export const ManageInternalSupplies: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const { colors } = useAppTheme();
  const { width: windowWidth } = useWindowDimensions();
  const isTablet = windowWidth >= 600;

  const [activeTab, setActiveTab] = useState<'inventory' | 'history' | 'suppliers'>('inventory');
  const [supplies, setSupplies] = useState<InternalSupply[]>([]);
  const [logs, setLogs] = useState<InternalSupplyLog[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'low' | 'safe'>('all');

  // Form Item Sheet
  const [itemSheetOpen, setItemSheetOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InternalSupply | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemUnit, setItemUnit] = useState('pcs');
  const [itemStock, setItemStock] = useState('0');
  const [itemMinStock, setItemMinStock] = useState('5');
  const [savingItem, setSavingItem] = useState(false);

  // Quick Log (Pakai / Restok) Sheet
  const [logSheetOpen, setLogSheetOpen] = useState(false);
  const [selectedSupplyForLog, setSelectedSupplyForLog] = useState<InternalSupply | null>(null);
  const [logType, setLogType] = useState<'out' | 'in'>('out');
  const [logQty, setLogQty] = useState('1');
  const [logNotes, setLogNotes] = useState('');
  const [savingLog, setSavingLog] = useState(false);

  // Vendor / Supplier Sheet
  const [supplierSheetOpen, setSupplierSheetOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supNotes, setSupNotes] = useState('');
  const [savingSupplier, setSavingSupplier] = useState(false);

  // Purchase Order (PO) WhatsApp Modal
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [selectedSupplierForPo, setSelectedSupplierForPo] = useState<Supplier | null>(null);
  const [poItems, setPoItems] = useState<{
    supplyId: string;
    name: string;
    unit: string;
    currentStock: number;
    minStock: number;
    orderQty: number;
    checked: boolean;
  }[]>([]);
  const [poCustomNotes, setPoCustomNotes] = useState('');
  const [receivingPo, setReceivingPo] = useState(false);

  const fetchData = useCallback(async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const [supRes, logRes, vendorRes] = await Promise.all([
        supabase
          .from('internal_supplies')
          .select('*')
          .eq('outlet_id', user.outlet_id)
          .order('name', { ascending: true }),
        supabase
          .from('internal_supply_logs')
          .select('*, supply:internal_supplies(*), user:profiles(*)')
          .eq('outlet_id', user.outlet_id)
          .order('created_at', { ascending: false })
          .limit(50),
        supabase
          .from('vendors')
          .select('*')
          .eq('outlet_id', user.outlet_id)
          .order('name', { ascending: true }),
      ]);

      setSupplies((supRes.data as InternalSupply[]) || []);
      setLogs((logRes.data as InternalSupplyLog[]) || []);
      setSuppliers((vendorRes.data as Supplier[]) || []);
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat data bahan habis pakai.');
    } finally {
      setLoading(false);
    }
  }, [user?.outlet_id]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Statistics
  const totalItems = supplies.length;
  const lowStockCount = useMemo(() => supplies.filter(s => s.stock <= s.min_stock).length, [supplies]);
  const todayUsedCount = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    return logs
      .filter(l => l.type === 'out' && l.created_at.startsWith(todayStr))
      .reduce((sum, l) => sum + l.quantity, 0);
  }, [logs]);

  // Filtering
  const filteredSupplies = useMemo(() => {
    return supplies.filter((item) => {
      const matchQuery = item.name.toLowerCase().includes(query.toLowerCase()) ||
        item.unit.toLowerCase().includes(query.toLowerCase());
      if (!matchQuery) return false;
      if (filterMode === 'low') return item.stock <= item.min_stock;
      if (filterMode === 'safe') return item.stock > item.min_stock;
      return true;
    });
  }, [supplies, query, filterMode]);

  // Open Form Sheet
  const openAddItem = () => {
    setEditingItem(null);
    setItemName('');
    setItemUnit('pcs');
    setItemStock('0');
    setItemMinStock('5');
    setItemSheetOpen(true);
  };

  const openEditItem = (item: InternalSupply) => {
    setEditingItem(item);
    setItemName(item.name);
    setItemUnit(item.unit);
    setItemStock(item.stock.toString());
    setItemMinStock(item.min_stock.toString());
    setItemSheetOpen(true);
  };

  const handleSaveItem = async () => {
    if (!itemName.trim() || !user?.outlet_id) {
      Alert.alert('Perhatian', 'Nama bahan tidak boleh kosong.');
      return;
    }
    setSavingItem(true);
    try {
      const payload = {
        outlet_id: user.outlet_id,
        name: itemName.trim(),
        unit: itemUnit.trim() || 'pcs',
        stock: parseInt(itemStock) || 0,
        min_stock: parseInt(itemMinStock) || 5,
      };

      if (editingItem) {
        const { error } = await supabase
          .from('internal_supplies')
          .update(payload)
          .eq('id', editingItem.id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('internal_supplies')
          .insert(payload);
        if (error) throw error;
      }

      setItemSheetOpen(false);
      fetchData();
    } catch (err: any) {
      Alert.alert('Gagal Menyimpan', err.message);
    } finally {
      setSavingItem(false);
    }
  };

  const handleDeleteItem = (item: InternalSupply) => {
    Alert.alert(
      'Hapus Bahan',
      `Yakin ingin menghapus ${item.name}? Data stok dan riwayat akan ikut terhapus.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: async () => {
            try {
              const { error } = await supabase
                .from('internal_supplies')
                .delete()
                .eq('id', item.id);
              if (error) throw error;
              fetchData();
            } catch (err: any) {
              Alert.alert('Gagal Menghapus', err.message);
            }
          },
        },
      ]
    );
  };

  // Open Quick Log Sheet
  const openQuickLog = (item: InternalSupply, type: 'out' | 'in') => {
    setSelectedSupplyForLog(item);
    setLogType(type);
    setLogQty('1');
    setLogNotes(type === 'out' ? 'Pemakaian operasional barber' : 'Restok belanja baru');
    setLogSheetOpen(true);
  };

  const handleSaveLog = async () => {
    if (!selectedSupplyForLog || !user?.outlet_id) return;
    const qty = parseInt(logQty);
    if (!qty || qty <= 0) {
      Alert.alert('Perhatian', 'Jumlah harus lebih besar dari 0.');
      return;
    }
    if (logType === 'out' && qty > selectedSupplyForLog.stock) {
      Alert.alert('Stok Kurang', `Stok ${selectedSupplyForLog.name} saat ini hanya ${selectedSupplyForLog.stock} ${selectedSupplyForLog.unit}.`);
      return;
    }

    setSavingLog(true);
    try {
      // Catat Log (Trigger database trg_supply_log_insert otomatis mengupdate stok secara atomic)
      const { error: logErr } = await supabase.from('internal_supply_logs').insert({
        supply_id: selectedSupplyForLog.id,
        outlet_id: user.outlet_id,
        user_id: user.id,
        type: logType,
        quantity: qty,
        notes: logNotes.trim() || null,
      });
      if (logErr) throw logErr;

      setLogSheetOpen(false);
      fetchData();
    } catch (err: any) {
      Alert.alert('Gagal Mencatat', err.message);
    } finally {
      setSavingLog(false);
    }
  };

  const handleApplyTemplate = async (tmpl: typeof COMMON_SUPPLY_TEMPLATES[0]) => {
    if (!user?.outlet_id) return;
    try {
      const { error } = await supabase.from('internal_supplies').insert({
        outlet_id: user.outlet_id,
        name: tmpl.name,
        unit: tmpl.unit,
        stock: 10,
        min_stock: tmpl.min_stock,
      });
      if (error) throw error;
      fetchData();
    } catch (err: any) {
      Alert.alert('Gagal', err.message);
    }
  };

  // Supplier CRUD Handlers
  const openAddSupplier = () => {
    setEditingSupplier(null);
    setSupName('');
    setSupContact('');
    setSupPhone('');
    setSupAddress('');
    setSupNotes('');
    setSupplierSheetOpen(true);
  };

  const openEditSupplier = (sup: Supplier) => {
    setEditingSupplier(sup);
    setSupName(sup.name);
    setSupContact(sup.contact_person || '');
    setSupPhone(sup.phone || '');
    setSupAddress(sup.address || '');
    setSupNotes(sup.notes || '');
    setSupplierSheetOpen(true);
  };

  const handleSaveSupplier = async () => {
    if (!supName.trim() || !user?.outlet_id) {
      Alert.alert('Perhatian', 'Nama supplier/vendor tidak boleh kosong.');
      return;
    }
    setSavingSupplier(true);
    try {
      const payload = {
        outlet_id: user.outlet_id,
        name: supName.trim(),
        contact_person: supContact.trim() || null,
        phone: supPhone.trim() || null,
        address: supAddress.trim() || null,
        notes: supNotes.trim() || null,
      };

      if (editingSupplier) {
        const { error } = await supabase.from('vendors').update(payload).eq('id', editingSupplier.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('vendors').insert(payload);
        if (error) throw error;
      }
      setSupplierSheetOpen(false);
      fetchData();
    } catch (err: any) {
      Alert.alert('Gagal Menyimpan Supplier', err.message);
    } finally {
      setSavingSupplier(false);
    }
  };

  const handleDeleteSupplier = (sup: Supplier) => {
    Alert.alert('Hapus Supplier', `Yakin ingin menghapus ${sup.name}?`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          try {
            await supabase.from('vendors').delete().eq('id', sup.id);
            fetchData();
          } catch (err: any) {
            Alert.alert('Gagal Menghapus', err.message);
          }
        },
      },
    ]);
  };

  // Purchase Order (PO) Handlers
  const openPoModal = () => {
    if (suppliers.length === 0) {
      Alert.alert(
        'Belum Ada Supplier Terdaftar',
        'Silakan daftarkan kontak supplier/vendor terlebih dahulu di tab Vendor.',
        [
          { text: 'Nanti', style: 'cancel' },
          { text: 'Buka Tab Vendor', onPress: () => setActiveTab('suppliers') },
        ]
      );
      return;
    }

    const items = supplies.map((s) => {
      const isLow = s.stock <= s.min_stock;
      const suggestedQty = isLow ? Math.max(5, s.min_stock * 2 - s.stock) : 5;
      return {
        supplyId: s.id,
        name: s.name,
        unit: s.unit,
        currentStock: s.stock,
        minStock: s.min_stock,
        orderQty: suggestedQty,
        checked: isLow,
      };
    });

    setPoItems(items);
    setSelectedSupplierForPo(suppliers[0] || null);
    setPoCustomNotes('');
    setPoModalOpen(true);
  };

  const handleSendPoWhatsApp = () => {
    if (!selectedSupplierForPo?.phone) {
      Alert.alert('Perhatian', 'Nomor WhatsApp supplier belum diatur.');
      return;
    }
    const checkedItems = poItems.filter((i) => i.checked && i.orderQty > 0);
    if (checkedItems.length === 0) {
      Alert.alert('Peringatan', 'Centang minimal 1 bahan yang ingin dipesan.');
      return;
    }

    const todayStr = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    let msg = `*PURCHASE ORDER (PO) RESTOK*\n`;
    msg += `Outlet: BarberEase Barbershop\n`;
    msg += `Tanggal: ${todayStr}\n`;
    msg += `Kepada: ${selectedSupplierForPo.name}${selectedSupplierForPo.contact_person ? ` (${selectedSupplierForPo.contact_person})` : ''}\n\n`;
    msg += `Halo, kami ingin memesan kebutuhan bahan habis pakai sebagai berikut:\n`;

    checkedItems.forEach((it, idx) => {
      msg += `${idx + 1}. *${it.name}*: ${it.orderQty} ${it.unit} (Sisa stok toko: ${it.currentStock} ${it.unit})\n`;
    });

    if (poCustomNotes.trim()) {
      msg += `\n*Catatan Khusus:* ${poCustomNotes.trim()}\n`;
    }
    msg += `\nMohon konfirmasi ketersediaan barang dan rincian total tagihannya. Terima kasih!`;

    const intlPhone = formatPhoneIntl(selectedSupplierForPo.phone);
    const waUrl = `https://wa.me/${intlPhone}?text=${encodeURIComponent(msg)}`;
    Linking.openURL(waUrl);
  };

  const handleReceivePoGoods = async () => {
    const checkedItems = poItems.filter((i) => i.checked && i.orderQty > 0);
    if (checkedItems.length === 0 || !user?.outlet_id) {
      Alert.alert('Perhatian', 'Pilih minimal 1 item untuk penerimaan barang.');
      return;
    }

    Alert.alert(
      'Terima Barang & Tambah Stok',
      `Stok untuk ${checkedItems.length} bahan yang dipilih akan langsung ditambahkan ke gudang internal. Lanjutkan?`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya, Terima & Update',
          onPress: async () => {
            setReceivingPo(true);
            try {
              for (const it of checkedItems) {
                await supabase.from('internal_supply_logs').insert({
                  supply_id: it.supplyId,
                  outlet_id: user.outlet_id,
                  user_id: user.id,
                  type: 'in',
                  quantity: it.orderQty,
                  notes: `Penerimaan PO Supplier: ${selectedSupplierForPo?.name || 'Vendor'}`,
                });
              }
              Alert.alert('Sukses', 'Stok bahan berhasil ditambahkan ke inventaris!');
              setPoModalOpen(false);
              fetchData();
            } catch (err: any) {
              Alert.alert('Gagal', err.message);
            } finally {
              setReceivingPo(false);
            }
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={[st.container, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Header */}
      <View style={st.header}>
        <TouchableOpacity
          style={[st.iconBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
          onPress={() => navigation.goBack()}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons name="arrow-left" size={20} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={[TYPE.h3, { color: colors.text }]}>Bahan Habis Pakai</Text>
          <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, fontSize: 12 }]}>
            Kelola stok internal silet, bedak, shaving gel, dan pemakaian
          </Text>
        </View>
        <TouchableOpacity
          style={[st.iconBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
          onPress={fetchData}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons name="refresh" size={20} color={colors.text} />
        </TouchableOpacity>
      </View>

      {/* Stats Summary */}
      <View style={st.statsRow}>
        <View style={[st.statCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
          <Text style={[TYPE.labelXs, { color: colors.textSecondary }]}>TOTAL BAHAN</Text>
          <Text style={[TYPE.h3, { color: colors.text, marginTop: 4, fontFamily: FONTS.monoSemiBold }]}>
            {loading ? '—' : totalItems}
          </Text>
        </View>
        <View style={[st.statCard, { backgroundColor: lowStockCount > 0 ? colors.warningLight : colors.surface, borderColor: lowStockCount > 0 ? colors.warningInk : colors.borderSubtle }]}>
          <Text style={[TYPE.labelXs, { color: lowStockCount > 0 ? colors.warningInk : colors.textSecondary }]}>STOK MENIPIS</Text>
          <Text style={[TYPE.h3, { color: lowStockCount > 0 ? colors.warningInk : colors.text, marginTop: 4, fontFamily: FONTS.monoSemiBold }]}>
            {loading ? '—' : lowStockCount}
          </Text>
        </View>
        <View style={[st.statCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
          <Text style={[TYPE.labelXs, { color: colors.textSecondary }]}>DIPAKAI HARI INI</Text>
          <Text style={[TYPE.h3, { color: colors.accent, marginTop: 4, fontFamily: FONTS.monoSemiBold }]}>
            {loading ? '—' : todayUsedCount}
          </Text>
        </View>
      </View>

      {/* Tab Switcher */}
      <View style={st.tabRow}>
        <TouchableOpacity
          style={[st.tabBtn, activeTab === 'inventory' && { backgroundColor: colors.text }]}
          onPress={() => setActiveTab('inventory')}
        >
          <MaterialCommunityIcons
            name="package-variant-closed"
            size={16}
            color={activeTab === 'inventory' ? colors.surface : colors.textSecondary}
          />
          <Text
            style={[
              TYPE.labelSemiBold,
              { color: activeTab === 'inventory' ? colors.surface : colors.textSecondary, marginLeft: 6 },
            ]}
          >
            Stok ({supplies.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[st.tabBtn, activeTab === 'history' && { backgroundColor: colors.text }]}
          onPress={() => setActiveTab('history')}
        >
          <MaterialCommunityIcons
            name="history"
            size={16}
            color={activeTab === 'history' ? colors.surface : colors.textSecondary}
          />
          <Text
            style={[
              TYPE.labelSemiBold,
              { color: activeTab === 'history' ? colors.surface : colors.textSecondary, marginLeft: 6 },
            ]}
          >
            Riwayat ({logs.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[st.tabBtn, activeTab === 'suppliers' && { backgroundColor: colors.text }]}
          onPress={() => setActiveTab('suppliers')}
        >
          <MaterialCommunityIcons
            name="truck-delivery-outline"
            size={16}
            color={activeTab === 'suppliers' ? colors.surface : colors.textSecondary}
          />
          <Text
            style={[
              TYPE.labelSemiBold,
              { color: activeTab === 'suppliers' ? colors.surface : colors.textSecondary, marginLeft: 6 },
            ]}
          >
            Vendor ({suppliers.length})
          </Text>
        </TouchableOpacity>
      </View>

      {/* Quick Action PO Restok Bar */}
      <View style={{ paddingHorizontal: 18, marginBottom: 10 }}>
        <TouchableOpacity
          style={{
            backgroundColor: lowStockCount > 0 ? colors.warningLight : colors.surface,
            borderColor: lowStockCount > 0 ? colors.warningInk : colors.borderSubtle,
            borderWidth: 1,
            borderRadius: 12,
            paddingVertical: 10,
            paddingHorizontal: 14,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
          onPress={openPoModal}
          activeOpacity={0.8}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
            <MaterialCommunityIcons name="whatsapp" size={20} color="#25D366" />
            <View style={{ flex: 1 }}>
              <Text style={[TYPE.labelSemiBold, { color: colors.text }]}>
                Pesan Restok via WhatsApp
              </Text>
              <Text style={[TYPE.monoXs, { color: colors.textSecondary, fontSize: 11 }]}>
                Generate format Purchase Order (PO) otomatis ke vendor
              </Text>
            </View>
          </View>
          <View style={{ backgroundColor: lowStockCount > 0 ? colors.warningInk : colors.accent, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 6 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 11, fontFamily: FONTS.sansBold }}>
              {lowStockCount > 0 ? `${lowStockCount} Menipis` : 'Buat PO'}
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      {/* TAB 1: INVENTORY LIST */}
      {activeTab === 'inventory' ? (
        <>
          {/* Search & Filter */}
          <View style={st.searchBarRow}>
            <View style={[st.searchInputWrapper, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
              <MaterialCommunityIcons name="magnify" size={18} color={colors.textLight} />
              <RNTextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Cari silet, bedak, shaving gel..."
                placeholderTextColor={colors.textLight}
                style={[st.searchInput, { color: colors.text, fontFamily: FONTS.sansMedium }]}
              />
              {query ? (
                <TouchableOpacity onPress={() => setQuery('')}>
                  <MaterialCommunityIcons name="close-circle" size={16} color={colors.textLight} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          {/* Quick Filters */}
          <View style={st.filterChipsRow}>
            {(['all', 'low', 'safe'] as const).map((mode) => (
              <TouchableOpacity
                key={mode}
                style={[
                  st.filterChip,
                  { borderColor: colors.borderSubtle },
                  filterMode === mode && { backgroundColor: colors.text, borderColor: colors.text },
                ]}
                onPress={() => setFilterMode(mode)}
              >
                <Text
                  style={[
                    TYPE.labelXs,
                    {
                      color: filterMode === mode ? colors.surface : colors.textSecondary,
                      fontWeight: filterMode === mode ? '700' : '500',
                    },
                  ]}
                >
                  {mode === 'all' ? 'Semua' : mode === 'low' ? 'Stok Menipis' : 'Stok Aman'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* List */}
          {loading ? (
            <View style={{ padding: 18 }}>
              <SkeletonRows rows={5} />
            </View>
          ) : (
            <FlatList
              data={filteredSupplies}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 100 }}
              refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchData} />}
              renderItem={({ item }) => {
                const isLow = item.stock <= item.min_stock;
                return (
                  <View style={[st.supplyCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Text style={[TYPE.title, { color: colors.text, flex: 1, fontSize: 15 }]}>
                          {item.name}
                        </Text>
                        {isLow ? (
                          <View style={[st.lowBadge, { backgroundColor: colors.warningLight }]}>
                            <MaterialCommunityIcons name="alert-circle-outline" size={12} color={colors.warningInk} />
                            <Text style={[st.lowBadgeText, { color: colors.warningInk, marginLeft: 3 }]}>
                              Perlu Beli
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6, gap: 12 }}>
                        <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, fontSize: 13 }]}>
                          Sisa: <Text style={{ fontFamily: FONTS.monoSemiBold, color: isLow ? colors.error : colors.text, fontSize: 15 }}>{item.stock}</Text> {item.unit}
                        </Text>
                        <Text style={[TYPE.monoXs, { color: colors.textLight }]}>
                          Min. {item.min_stock} {item.unit}
                        </Text>
                      </View>

                      {/* Quick Action Buttons */}
                      <View style={st.cardActionRow}>
                        <TouchableOpacity
                          style={[st.quickLogBtn, { backgroundColor: colors.accentLight }]}
                          onPress={() => openQuickLog(item, 'out')}
                          activeOpacity={0.7}
                        >
                          <MaterialCommunityIcons name="minus" size={15} color={colors.accent} />
                          <Text style={[TYPE.labelSemiBold, { color: colors.accent, marginLeft: 4, fontSize: 12 }]}>
                            Catat Pakai
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[st.quickLogBtn, { backgroundColor: colors.fill }]}
                          onPress={() => openQuickLog(item, 'in')}
                          activeOpacity={0.7}
                        >
                          <MaterialCommunityIcons name="plus" size={15} color={colors.text} />
                          <Text style={[TYPE.labelSemiBold, { color: colors.text, marginLeft: 4, fontSize: 12 }]}>
                            Restok Masuk
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[st.iconActionBtn, { borderColor: colors.borderSubtle }]}
                          onPress={() => openEditItem(item)}
                        >
                          <MaterialCommunityIcons name="pencil-outline" size={16} color={colors.textSecondary} />
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[st.iconActionBtn, { borderColor: colors.borderSubtle }]}
                          onPress={() => handleDeleteItem(item)}
                        >
                          <MaterialCommunityIcons name="trash-can-outline" size={16} color={colors.error} />
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                );
              }}
              ListEmptyComponent={
                <View style={{ alignItems: 'center', paddingVertical: 24 }}>
                  <EmptyState icon="package-variant-closed" message="Belum ada bahan habis pakai terdaftar" />
                  <Text style={[TYPE.labelXs, { color: colors.textLight, marginTop: 16, marginBottom: 8 }]}>
                    TAMBAH CEPAT TEMPLAT BARBER:
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center', paddingHorizontal: 16 }}>
                    {COMMON_SUPPLY_TEMPLATES.map((tmpl) => (
                      <TouchableOpacity
                        key={tmpl.name}
                        style={[st.templateChip, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
                        onPress={() => handleApplyTemplate(tmpl)}
                      >
                        <MaterialCommunityIcons name="plus" size={14} color={colors.accent} />
                        <Text style={[TYPE.labelXs, { color: colors.text, marginLeft: 4 }]}>{tmpl.name}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              }
            />
          )}
        </>
      ) : activeTab === 'history' ? (
        /* TAB 2: LOG HISTORY */
        <FlatList
          data={logs}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 100 }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchData} />}
          renderItem={({ item }) => {
            const isOut = item.type === 'out';
            const dateObj = new Date(item.created_at);
            const dateStr = dateObj.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
            const timeStr = dateObj.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

            return (
              <View style={[st.logCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                <View style={[st.logIconWrap, { backgroundColor: isOut ? colors.warningLight : colors.successLight }]}>
                  <MaterialCommunityIcons
                    name={isOut ? 'arrow-up-bold' : 'arrow-down-bold'}
                    size={18}
                    color={isOut ? colors.warningInk : colors.successInk}
                  />
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={[TYPE.body, { color: colors.text, fontFamily: FONTS.sansSemiBold }]}>
                      {item.supply?.name || 'Item Dihapus'}
                    </Text>
                    <Text
                      style={[
                        TYPE.monoSm,
                        { color: isOut ? colors.warningInk : colors.successInk, fontFamily: FONTS.monoSemiBold },
                      ]}
                    >
                      {isOut ? `-${item.quantity}` : `+${item.quantity}`} {item.supply?.unit || ''}
                    </Text>
                  </View>

                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
                    <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, fontSize: 12 }]}>
                      {item.notes || (isOut ? 'Dipakai operasional' : 'Restok barang')}
                    </Text>
                    <Text style={[TYPE.monoXs, { color: colors.textLight }]}>
                      {dateStr} {timeStr}
                    </Text>
                  </View>
                </View>
              </View>
            );
          }}
          ListEmptyComponent={<EmptyState icon="history" message="Belum ada catatan riwayat pemakaian" />}
        />
      ) : (
        /* TAB 3: SUPPLIERS LIST */
        <FlatList
          data={suppliers}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 100 }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchData} />}
          renderItem={({ item }) => (
            <View style={[st.supplyCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle, marginBottom: 12 }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={[TYPE.body, { color: colors.text, fontFamily: FONTS.sansBold }]}>{item.name}</Text>
                  {item.contact_person ? (
                    <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, fontSize: 12, marginTop: 2 }]}>
                      Sales: {item.contact_person}
                    </Text>
                  ) : null}
                  {item.phone ? (
                    <Text style={[TYPE.monoXs, { color: colors.textLight, marginTop: 2 }]}>
                      WA: {item.phone}
                    </Text>
                  ) : null}
                  {item.address ? (
                    <Text style={[TYPE.bodyMuted, { color: colors.textLight, fontSize: 11, marginTop: 2 }]} numberOfLines={1}>
                      Alamat: {item.address}
                    </Text>
                  ) : null}
                  {item.notes ? (
                    <Text style={{ fontSize: 11, color: colors.accent, marginTop: 4, fontFamily: FONTS.sansMedium }} numberOfLines={2}>
                      Catatan: {item.notes}
                    </Text>
                  ) : null}
                </View>

                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {item.phone ? (
                    <TouchableOpacity
                      style={{
                        padding: 8,
                        borderRadius: 8,
                        backgroundColor: '#25D366' + '20',
                      }}
                      onPress={() => {
                        const intl = formatPhoneIntl(item.phone || '');
                        Linking.openURL(`https://wa.me/${intl}`);
                      }}
                    >
                      <MaterialCommunityIcons name="whatsapp" size={18} color="#25D366" />
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    style={{ padding: 8, borderRadius: 8, backgroundColor: colors.fill }}
                    onPress={() => openEditSupplier(item)}
                  >
                    <MaterialCommunityIcons name="pencil-outline" size={18} color={colors.text} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{ padding: 8, borderRadius: 8, backgroundColor: colors.errorLight }}
                    onPress={() => handleDeleteSupplier(item)}
                  >
                    <MaterialCommunityIcons name="trash-can-outline" size={18} color={colors.error} />
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}
          ListEmptyComponent={
            <EmptyState
              icon="truck-fast-outline"
              title="Belum Ada Vendor"
              message="Daftarkan supplier grosir alat cukur & bahan barbershop langganan Anda"
            />
          }
        />
      )}

      {/* Floating Action Button (FAB) */}
      {activeTab !== 'history' && (
        <TouchableOpacity
          style={[st.fab, { backgroundColor: colors.accent }]}
          activeOpacity={0.85}
          onPress={activeTab === 'suppliers' ? openAddSupplier : openAddItem}
        >
          <MaterialCommunityIcons name="plus" size={24} color="#FFFFFF" />
          <Text style={[TYPE.body, { color: '#FFFFFF', marginLeft: 6, fontFamily: FONTS.sansSemiBold }]}>
            {activeTab === 'suppliers' ? 'Tambah Vendor' : 'Tambah Bahan'}
          </Text>
        </TouchableOpacity>
      )}

      {/* Sheet: Tambah / Edit Item */}
      <Sheet
        visible={itemSheetOpen}
        onClose={() => setItemSheetOpen(false)}
        title={editingItem ? 'Edit Bahan' : 'Tambah Bahan Baru'}
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={[st.sheetCancelBtn, { borderColor: colors.border }]}
              onPress={() => setItemSheetOpen(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[st.sheetSaveBtn, { backgroundColor: colors.accent, opacity: savingItem ? 0.7 : 1 }]}
              onPress={handleSaveItem}
              disabled={savingItem}
            >
              {savingItem ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[TYPE.body, { color: '#FFFFFF', fontFamily: FONTS.sansSemiBold }]}>Simpan</Text>
              )}
            </TouchableOpacity>
          </View>
        }
      >
        <FormField
          label="NAMA BAHAN"
          value={itemName}
          onChangeText={setItemName}
          placeholder="cth: Silet Gillette Blue, Bedak Leher"
        />
        <FormField
          label="SATUAN"
          value={itemUnit}
          onChangeText={setItemUnit}
          placeholder="pcs, box, botol, roll, pack"
        />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <FormField
              label="STOK SAAT INI"
              type="num"
              value={itemStock}
              onChangeText={setItemStock}
              placeholder="0"
            />
          </View>
          <View style={{ flex: 1 }}>
            <FormField
              label="MIN. STOK (PERINGATAN)"
              type="num"
              value={itemMinStock}
              onChangeText={setItemMinStock}
              placeholder="5"
            />
          </View>
        </View>
      </Sheet>

      {/* Sheet: Quick Log Pemakaian / Masuk */}
      <Sheet
        visible={logSheetOpen}
        onClose={() => setLogSheetOpen(false)}
        title={logType === 'out' ? `Catat Pemakaian: ${selectedSupplyForLog?.name}` : `Restok Masuk: ${selectedSupplyForLog?.name}`}
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={[st.sheetCancelBtn, { borderColor: colors.border }]}
              onPress={() => setLogSheetOpen(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                st.sheetSaveBtn,
                { backgroundColor: logType === 'out' ? colors.warningInk : colors.accent, opacity: savingLog ? 0.7 : 1 },
              ]}
              onPress={handleSaveLog}
              disabled={savingLog}
            >
              {savingLog ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[TYPE.body, { color: '#FFFFFF', fontFamily: FONTS.sansSemiBold }]}>
                  {logType === 'out' ? 'Simpan Pemakaian' : 'Simpan Restok'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        }
      >
        <FormField
          label="JUMLAH"
          type="num"
          value={logQty}
          onChangeText={setLogQty}
          placeholder="1"
        />
        <FormField
          label="CATATAN / KETERANGAN"
          value={logNotes}
          onChangeText={setLogNotes}
          placeholder="cth: Dipakai Barber Rian / Belanja grosir"
        />
      </Sheet>

      {/* Sheet: Tambah / Edit Supplier */}
      <Sheet
        visible={supplierSheetOpen}
        onClose={() => setSupplierSheetOpen(false)}
        title={editingSupplier ? 'Edit Vendor / Supplier' : 'Tambah Vendor Baru'}
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={[st.sheetCancelBtn, { borderColor: colors.border }]}
              onPress={() => setSupplierSheetOpen(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[st.sheetSaveBtn, { backgroundColor: colors.accent, opacity: savingSupplier ? 0.7 : 1 }]}
              onPress={handleSaveSupplier}
              disabled={savingSupplier}
            >
              {savingSupplier ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[TYPE.body, { color: '#FFFFFF', fontFamily: FONTS.sansSemiBold }]}>Simpan</Text>
              )}
            </TouchableOpacity>
          </View>
        }
      >
        <FormField
          label="NAMA TOKO / DISTRIBUTOR"
          value={supName}
          onChangeText={setSupName}
          placeholder="cth: Distributor Alat Cukur Jaya, Grosir Pomade"
        />
        <FormField
          label="NAMA SALES / KONTAK"
          value={supContact}
          onChangeText={setSupContact}
          placeholder="cth: Mas Budi / Ko Alim"
        />
        <FormField
          label="NOMOR WHATSAPP"
          value={supPhone}
          onChangeText={setSupPhone}
          placeholder="08xxxxxxxxxx"
        />
        <FormField
          label="ALAMAT TOKO / GUDANG"
          value={supAddress}
          onChangeText={setSupAddress}
          placeholder="cth: Jl. Pasar Baru No. 12"
        />
        <FormField
          label="CATATAN KHUSUS"
          value={supNotes}
          onChangeText={setSupNotes}
          placeholder="cth: Rekening BCA 1234567 / Diskon 5% untuk silet"
        />
      </Sheet>

      {/* Modal: Purchase Order (PO) via WhatsApp */}
      <Modal visible={poModalOpen} transparent animationType="slide" onRequestClose={() => setPoModalOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '88%', paddingBottom: 24 }}>
            <View style={[st.sheetHandle, { backgroundColor: colors.border, marginTop: 10, alignSelf: 'center' }]} />

            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 14, paddingBottom: 10 }}>
              <View>
                <Text style={[TYPE.h3, { color: colors.text }]}>Draft Purchase Order (PO)</Text>
                <Text style={[TYPE.monoXs, { color: colors.textLight, marginTop: 2 }]}>
                  Pilih bahan menipis untuk dipesan langsung ke supplier
                </Text>
              </View>
              <TouchableOpacity onPress={() => setPoModalOpen(false)}>
                <MaterialCommunityIcons name="close" size={22} color={colors.textLight} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ paddingHorizontal: 20 }}>
              {/* Pilih Supplier */}
              <Text style={[TYPE.overline, { color: colors.textSecondary, marginTop: 8, marginBottom: 6, fontSize: 11 }]}>
                PILIH VENDOR TUJUAN
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {suppliers.map((s) => {
                    const isSel = selectedSupplierForPo?.id === s.id;
                    return (
                      <TouchableOpacity
                        key={s.id}
                        style={{
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: isSel ? colors.accent : colors.borderSubtle,
                          backgroundColor: isSel ? colors.accentLight : colors.fill,
                        }}
                        onPress={() => setSelectedSupplierForPo(s)}
                      >
                        <Text style={[TYPE.labelSemiBold, { color: isSel ? colors.accent : colors.text }]}>{s.name}</Text>
                        {s.phone ? (
                          <Text style={[TYPE.monoXs, { color: isSel ? colors.accent : colors.textLight }]}>{s.phone}</Text>
                        ) : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>

              {/* Daftar Bahan yang Dipesan */}
              <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8, fontSize: 11 }]}>
                BAHAN YANG AKAN DIPESAN
              </Text>
              {poItems.map((it, idx) => (
                <View
                  key={it.supplyId}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingVertical: 10,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.divider,
                  }}
                >
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', flex: 1, gap: 10 }}
                    onPress={() => {
                      const updated = [...poItems];
                      updated[idx].checked = !updated[idx].checked;
                      setPoItems(updated);
                    }}
                  >
                    <MaterialCommunityIcons
                      name={it.checked ? 'checkbox-marked' : 'checkbox-blank-outline'}
                      size={22}
                      color={it.checked ? colors.accent : colors.textLight}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={[TYPE.body, { color: colors.text, fontFamily: FONTS.sansSemiBold }]}>{it.name}</Text>
                      <Text style={[TYPE.monoXs, { color: it.currentStock <= it.minStock ? colors.warningInk : colors.textLight }]}>
                        Sisa: {it.currentStock} {it.unit} (Min: {it.minStock})
                      </Text>
                    </View>
                  </TouchableOpacity>

                  {it.checked && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <TouchableOpacity
                        style={{ width: 28, height: 28, borderRadius: 8, borderWidth: 1, borderColor: colors.borderSubtle, alignItems: 'center', justifyContent: 'center' }}
                        onPress={() => {
                          const updated = [...poItems];
                          updated[idx].orderQty = Math.max(1, updated[idx].orderQty - 1);
                          setPoItems(updated);
                        }}
                      >
                        <MaterialCommunityIcons name="minus" size={16} color={colors.text} />
                      </TouchableOpacity>

                      <RNTextInput
                        value={String(it.orderQty)}
                        onChangeText={(v) => {
                          const updated = [...poItems];
                          updated[idx].orderQty = parseInt(v) || 0;
                          setPoItems(updated);
                        }}
                        keyboardType="numeric"
                        style={{
                          width: 44,
                          height: 28,
                          textAlign: 'center',
                          borderRadius: 8,
                          borderWidth: 1,
                          borderColor: colors.borderSubtle,
                          color: colors.text,
                          fontFamily: FONTS.monoSemiBold,
                          fontSize: 12,
                        }}
                      />

                      <TouchableOpacity
                        style={{ width: 28, height: 28, borderRadius: 8, borderWidth: 1, borderColor: colors.borderSubtle, alignItems: 'center', justifyContent: 'center' }}
                        onPress={() => {
                          const updated = [...poItems];
                          updated[idx].orderQty = updated[idx].orderQty + 1;
                          setPoItems(updated);
                        }}
                      >
                        <MaterialCommunityIcons name="plus" size={16} color={colors.text} />
                      </TouchableOpacity>

                      <Text style={[TYPE.monoXs, { color: colors.textLight, minWidth: 26 }]}>{it.unit}</Text>
                    </View>
                  )}
                </View>
              ))}

              {/* Catatan Tambahan */}
              <View style={{ marginTop: 14, marginBottom: 16 }}>
                <FormField
                  label="CATATAN TAMBAHAN (OPSIONAL)"
                  value={poCustomNotes}
                  onChangeText={setPoCustomNotes}
                  placeholder="cth: Mohon konfirmasi ketersediaan dan no rekening"
                />
              </View>

              {/* Tombol Aksi */}
              <View style={{ gap: 10, marginBottom: 20 }}>
                <TouchableOpacity
                  style={{
                    backgroundColor: '#25D366',
                    paddingVertical: 14,
                    borderRadius: 14,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                  }}
                  onPress={handleSendPoWhatsApp}
                >
                  <MaterialCommunityIcons name="whatsapp" size={20} color="#FFFFFF" />
                  <Text style={[TYPE.body, { color: '#FFFFFF', fontFamily: FONTS.sansBold }]}>
                    Kirim PO via WhatsApp
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{
                    backgroundColor: colors.accent,
                    paddingVertical: 14,
                    borderRadius: 14,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    opacity: receivingPo ? 0.7 : 1,
                  }}
                  onPress={handleReceivePoGoods}
                  disabled={receivingPo}
                >
                  {receivingPo ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <MaterialCommunityIcons name="package-down" size={20} color="#FFFFFF" />
                      <Text style={[TYPE.body, { color: '#FFFFFF', fontFamily: FONTS.sansBold }]}>
                        Terima Barang & Tambah Stok
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const st = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 10,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 18,
    marginBottom: 12,
  },
  statCard: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  tabRow: {
    flexDirection: 'row',
    paddingHorizontal: 18,
    gap: 8,
    marginBottom: 12,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 12,
  },
  searchBarRow: {
    paddingHorizontal: 18,
    marginBottom: 10,
  },
  searchInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    height: 42,
  },
  searchInput: {
    flex: 1,
    marginLeft: 8,
    fontSize: 13,
  },
  filterChipsRow: {
    flexDirection: 'row',
    paddingHorizontal: 18,
    gap: 6,
    marginBottom: 12,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  supplyCard: {
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 10,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: 8,
  },
  lowBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  lowBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    fontFamily: FONTS.monoSemiBold,
  },
  cardActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#00000010',
  },
  quickLogBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  iconActionBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  templateChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  logCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 8,
  },
  logIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fab: {
    position: 'absolute',
    bottom: 24,
    right: 18,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 20,
    elevation: 6,
  },
  sheetCancelBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
  },
  sheetSaveBtn: {
    flex: 1.6,
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
  },
});
