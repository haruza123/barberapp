import React, { useEffect, useState } from 'react';
import { View, StyleSheet, FlatList, ScrollView, Alert, TouchableOpacity, useWindowDimensions } from 'react-native';
import {
  Text,
  Button,
  Card,
  List,
  IconButton,
  Dialog,
  Portal,
  TextInput,
  RadioButton,
  ActivityIndicator,
  useTheme,
  Chip,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import QRCode from 'react-native-qrcode-svg';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { COLORS } from '../../constants/theme';
import { ProductService, Profile, Customer, Outlet } from '../../types';

interface CartItem {
  productService: ProductService;
  quantity: number;
  selectedEmployee: Profile | null;
}

export const POSScreen: React.FC<{ route: any, navigation: any }> = ({ route, navigation }) => {
  const { user } = useAuth();
  const theme = useTheme();
  const { colors } = useAppTheme();
  const { width: windowWidth } = useWindowDimensions();

  const isTablet = windowWidth >= 600;
  const numCatalogColumns = isTablet ? (windowWidth >= 900 ? 3 : 2) : 1;
  const cartWidth = isTablet ? Math.min(Math.max(windowWidth * 0.36, 340), 440) : '100%';

  // Data States
  const [items, setItems] = useState<ProductService[]>([]);
  const [employees, setEmployees] = useState<Profile[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);

  // Cart & POS States
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discountType, setDiscountType] = useState<'nominal' | 'percentage'>('nominal');
  const [discount, setDiscount] = useState('0');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [cashReceived, setCashReceived] = useState('');
  const [outletData, setOutletData] = useState<Outlet | null>(null);

  // Modals / Dialogs
  const [payDialogVisible, setPayDialogVisible] = useState(false);
  const [custPickerVisible, setCustPickerVisible] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'qris' | 'transfer' | 'card'>('cash');
  const [checkoutLoading, setCheckoutLoading] = useState(false);

  const fetchData = async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      // 1. Fetch Produk & Layanan yang aktif
      const { data: itemsData } = await supabase
        .from('products_services')
        .select('*')
        .eq('outlet_id', user.outlet_id);
      setItems((itemsData as ProductService[]) || []);

      // 2. Fetch semua staff (stylist bisa employee atau cashier)
      const { data: empData } = await supabase
        .from('profiles')
        .select('*')
        .eq('outlet_id', user.outlet_id)
        .in('role', ['employee', 'cashier']);
      setEmployees((empData as Profile[]) || []);

      // 3. Fetch Pelanggan
      const { data: custData } = await supabase
        .from('customers')
        .select('*')
        .eq('outlet_id', user.outlet_id);
      setCustomers((custData as Customer[]) || []);

      // 4. Fetch Outlet data (for QRIS)
      const { data: olData } = await supabase
        .from('outlets')
        .select('*')
        .eq('id', user.outlet_id)
        .single();
      if (olData) setOutletData(olData as Outlet);
    } catch (err) {
      console.error('Error fetching POS data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

  useEffect(() => {
    if (route.params) {
      const { customer, service } = route.params;
      if (customer) {
        setSelectedCustomer(customer);
      }
      if (service) {
        addToCart(service);
      }
    }
  }, [route.params]);

  // Tambah item ke keranjang
  const addToCart = (item: ProductService) => {
    setCart(prevCart => {
      const existingIndex = prevCart.findIndex(c => c.productService.id === item.id);
      if (existingIndex > -1) {
        const newCart = [...prevCart];
        newCart[existingIndex].quantity += 1;
        return newCart;
      } else {
        return [...prevCart, { productService: item, quantity: 1, selectedEmployee: null }];
      }
    });
  };

  // Kurang/Ubah Kuantitas
  const updateQuantity = (index: number, change: number) => {
    const newCart = [...cart];
    newCart[index].quantity += change;
    if (newCart[index].quantity <= 0) {
      newCart.splice(index, 1);
    }
    setCart(newCart);
  };

  // Kalkulasi total
  const getSubtotal = () => {
    return cart.reduce((sum, item) => sum + item.productService.price * item.quantity, 0);
  };

  const getDiscountAmount = () => {
    const sub = getSubtotal();
    const disc = parseFloat(discount) || 0;
    if (discountType === 'percentage') {
      return (sub * disc) / 100;
    }
    return disc;
  };

  const getTotal = () => {
    const sub = getSubtotal();
    const discAmt = getDiscountAmount();
    return Math.max(0, sub - discAmt);
  };

  const getChangeAmount = () => {
    const total = getTotal();
    const received = parseFloat(cashReceived) || 0;
    return Math.max(0, received - total);
  };

  // Kirim transaksi ke Database (Checkout)
  const handleCheckout = async () => {
    if (cart.length === 0 || !user?.outlet_id) return;

    // Validasi stylist: wajib hanya kalau ada karyawan terdaftar
    if (employees.length > 0) {
      const missingStylist = cart.some(
        item => item.productService.type === 'service' && !item.selectedEmployee
      );
      if (missingStylist) {
        Alert.alert('Perhatian', 'Harap pilih stylist (karyawan) untuk setiap layanan jasa terlebih dahulu.');
        return;
      }
    }

    const totalAmount = getTotal();

    // Validasi Uang Cash Diterima
    if (paymentMethod === 'cash') {
      const receivedVal = parseFloat(cashReceived) || 0;
      if (receivedVal < totalAmount) {
        Alert.alert('Uang Kurang', 'Jumlah uang yang diterima kurang dari total tagihan.');
        return;
      }
    }

    setCheckoutLoading(true);
    try {
      const subtotal = getSubtotal();

      // 1. Simpan Transaksi Utama
      const { data: txData, error: txErr } = await supabase
        .from('transactions')
        .insert({
          outlet_id: user.outlet_id,
          customer_id: selectedCustomer ? selectedCustomer.id : null,
          cashier_id: user.id,
          total_amount: totalAmount,
          discount: getDiscountAmount(),
          payment_method: paymentMethod,
          status: 'success',
          cash_received: paymentMethod === 'cash' ? (parseFloat(cashReceived) || 0) : null,
        })
        .select()
        .single();

      if (txErr) throw txErr;

      // 2. Simpan Item Detail & Update Stok & Komisi
      for (const item of cart) {
        // Kalkulasi komisi
        let commAmount = 0;
        if (item.productService.type === 'service' && item.selectedEmployee) {
          const rate = item.productService.commission_value;
          if (item.productService.commission_type === 'percentage') {
            commAmount = (item.productService.price * (rate / 100)) * item.quantity;
          } else {
            commAmount = rate * item.quantity;
          }
        }

        const { error: itemErr } = await supabase.from('transaction_items').insert({
          transaction_id: txData.id,
          product_service_id: item.productService.id,
          quantity: item.quantity,
          price: item.productService.price,
          employee_id: item.selectedEmployee ? item.selectedEmployee.id : null,
          commission_amount: commAmount,
        });

        if (itemErr) throw itemErr;

        // Jika tipe produk fisik, kurangi stok secara atomic di database
        if (item.productService.type === 'product') {
          const { error: stockErr } = await supabase.rpc('reduce_stock', {
            product_id: item.productService.id,
            qty: item.quantity,
          });
          if (stockErr) throw stockErr;
        }
      }

      // Berhasil
      Alert.alert('Pembayaran Berhasil', 'Transaksi telah disimpan.', [
        {
          text: 'Cetak Struk (PDF)',
          onPress: () => {
            printReceipt(txData.id);
          },
        },
        { text: 'Selesai', onPress: () => resetPOS() },
      ]);
    } catch (err) {
      console.error('Error during checkout:', err);
      Alert.alert('Gagal', 'Gagal memproses transaksi. Coba lagi.');
    } finally {
      setCheckoutLoading(false);
      setPayDialogVisible(false);
    }
  };

  const printReceipt = async (transactionId: string) => {
    try {
      const now = new Date();
      const dateStr = now.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
      const timeStr = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

      const itemRows = cart
        .map(
          item =>
            `<tr>
              <td>${item.productService.name}</td>
              <td style="text-align:center">${item.quantity}</td>
              <td style="text-align:right">${formatRupiah(item.productService.price)}</td>
              <td style="text-align:right">${formatRupiah(item.productService.price * item.quantity)}</td>
            </tr>`
        )
        .join('');

      const html = `
        <html><head><meta charset="utf-8"/>
        <style>
          body { font-family: monospace; font-size: 12px; padding: 10px; max-width: 300px; margin: 0 auto; }
          h2 { text-align: center; margin: 5px 0; }
          .center { text-align: center; }
          .line { border-top: 1px dashed #000; margin: 8px 0; }
          table { width: 100%; border-collapse: collapse; }
          td { padding: 2px 0; }
          .total { font-weight: bold; font-size: 14px; }
        </style></head><body>
          <h2>${outletData?.name || 'BarberEase POS'}</h2>
          <p class="center">${outletData?.address || ''}</p>
          <p class="center">${outletData?.phone ? 'Telp: ' + outletData.phone : ''}</p>
          <div class="line"></div>
          <p>${dateStr} ${timeStr}</p>
          <p>Kasir: ${user?.name || '-'}</p>
          <p>Pelanggan: ${selectedCustomer?.name || 'Pelanggan Umum'}</p>
          <p>No: ${transactionId.substring(0, 8).toUpperCase()}</p>
          <div class="line"></div>
          <table>
            <tr><td><b>Item</b></td><td style="text-align:center"><b>Qty</b></td><td style="text-align:right"><b>Harga</b></td><td style="text-align:right"><b>Total</b></td></tr>
            ${itemRows}
          </table>
          <div class="line"></div>
          <table>
            <tr><td>Subtotal</td><td style="text-align:right">${formatRupiah(getSubtotal())}</td></tr>
            <tr><td>Diskon</td><td style="text-align:right">-${formatRupiah(getDiscountAmount())}</td></tr>
            <tr class="total"><td>TOTAL</td><td style="text-align:right">${formatRupiah(getTotal())}</td></tr>
            ${paymentMethod === 'cash' ? `<tr><td>Tunai</td><td style="text-align:right">${formatRupiah(parseFloat(cashReceived) || 0)}</td></tr>
            <tr><td>Kembali</td><td style="text-align:right">${formatRupiah(getChangeAmount())}</td></tr>` : ''}
          </table>
          <p>Metode: ${paymentMethod === 'cash' ? 'Tunai' : paymentMethod === 'qris' ? 'QRIS' : paymentMethod === 'transfer' ? 'Transfer' : 'Kartu'}</p>
          <div class="line"></div>
          <p class="center">Terima Kasih!</p>
          <p class="center" style="font-size:10px">Powered by BarberEase POS</p>
        </body></html>
      `;

      const { uri } = await Print.printToFileAsync({ html });
      await Sharing.shareAsync(uri, { UTI: '.pdf', mimeType: 'application/pdf' });
    } catch (err) {
      console.error('Error printing receipt:', err);
      Alert.alert('Gagal', 'Gagal mencetak struk');
    } finally {
      resetPOS();
    }
  };

  const resetPOS = () => {
    setCart([]);
    setDiscount('0');
    setDiscountType('nominal');
    setSelectedCustomer(null);
    setPaymentMethod('cash');
    setCashReceived('');
    fetchData(); // Refresh list produk (stok terupdate)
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
          Kasir POS
        </Text>
        <IconButton icon="refresh" size={22} onPress={fetchData} />
      </View>

      {loading ? (
        <ActivityIndicator style={styles.centered} size="large" />
      ) : (
        <View style={[styles.mainLayout, { flexDirection: isTablet ? 'row' : 'column' }]}>
          {/* BAGIAN KIRI: PRODUK & JASA */}
          <View style={[styles.catalogSection, { backgroundColor: colors.background }]}>
            <Text variant="titleMedium" style={[styles.sectionTitle, { color: colors.text }]}>
              Katalog Layanan & Produk
            </Text>
            <FlatList
              key={`pos-catalog-${numCatalogColumns}`}
              data={items}
              numColumns={numCatalogColumns}
              keyExtractor={item => item.id}
              contentContainerStyle={isTablet ? { paddingBottom: 20 } : undefined}
              renderItem={({ item }) => (
                <Card
                  style={[
                    styles.catalogCard,
                    isTablet && styles.catalogCardGrid,
                    { backgroundColor: colors.surface }
                  ]}
                  onPress={() => addToCart(item)}
                  disabled={item.type === 'product' && item.stock <= 0}
                >
                  <Card.Content style={[styles.catalogCardContent, isTablet && styles.catalogCardContentGrid]}>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                        <MaterialCommunityIcons
                          name={item.type === 'service' ? 'content-cut' : 'package-variant-closed'}
                          size={15}
                          color={item.type === 'service' ? colors.accent : '#FB8C00'}
                        />
                        <Text variant="titleSmall" style={{ fontWeight: 'bold', flex: 1 }} numberOfLines={2}>
                          {item.name}
                        </Text>
                      </View>
                      <Text variant="bodySmall" style={{ color: colors.textSecondary, fontWeight: '600' }}>
                        {formatRupiah(item.price)}
                      </Text>
                      {item.type === 'product' && (
                        <Chip
                          compact
                          textStyle={{ fontSize: 9 }}
                          style={{
                            marginTop: 4,
                            alignSelf: 'flex-start',
                            backgroundColor: item.stock > 0 ? '#E8F5E9' : '#FFEBEE',
                          }}
                        >
                          {item.stock > 0 ? `Stok: ${item.stock}` : 'Habis'}
                        </Chip>
                      )}
                    </View>
                    <IconButton
                      icon="plus-circle"
                      iconColor={theme.colors.primary}
                      size={isTablet ? 26 : 24}
                      disabled={item.type === 'product' && item.stock <= 0}
                      onPress={() => addToCart(item)}
                    />
                  </Card.Content>
                </Card>
              )}
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Katalog kosong. Konfigurasi produk/jasa terlebih dahulu.</Text>
                </View>
              }
            />
          </View>

          {/* BAGIAN KANAN: KERANJANG */}
          <View
            style={[
              styles.cartSection,
              {
                width: cartWidth,
                flex: isTablet ? undefined : 1,
                borderLeftWidth: isTablet ? 1 : 0,
                borderTopWidth: isTablet ? 0 : 1,
                backgroundColor: colors.surface,
                borderLeftColor: colors.border,
                borderTopColor: colors.border,
              },
            ]}
          >
            <Text variant="titleMedium" style={[styles.sectionTitle, { color: colors.text }]}>
              Keranjang Belanja
            </Text>

            {/* Pemilihan Pelanggan */}
            <Button
              mode="outlined"
              compact
              icon="account-outline"
              onPress={() => setCustPickerVisible(true)}
              style={styles.customerButton}
              labelStyle={{ fontSize: 12 }}
            >
              Pelanggan: {selectedCustomer ? selectedCustomer.name : 'Pelanggan Umum'}
            </Button>

            <ScrollView style={styles.cartList}>
              {cart.map((item, index) => (
                <View key={index} style={styles.cartItem}>
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyMedium" style={{ fontWeight: 'bold' }}>
                      {item.productService.name}
                    </Text>
                    <Text variant="bodySmall" style={{ color: colors.textSecondary }}>
                      {formatRupiah(item.productService.price)} x {item.quantity}
                    </Text>

                    {item.productService.type === 'service' && item.selectedEmployee && (
                      <Text variant="bodySmall" style={{ color: colors.accent, marginTop: 2 }}>
                        Stylist: {item.selectedEmployee.name}
                      </Text>
                    )}
                  </View>

                  <View style={styles.cartActions}>
                    <IconButton icon="minus-box" size={24} onPress={() => updateQuantity(index, -1)} />
                    <Text style={styles.qtyText}>{item.quantity}</Text>
                    <IconButton
                      icon="plus-box"
                      size={24}
                      onPress={() => {
                        // Cek batas stok untuk produk fisik
                        if (
                          item.productService.type === 'product' &&
                          item.quantity >= item.productService.stock
                        ) {
                          Alert.alert('Peringatan', 'Stok produk tidak mencukupi.');
                          return;
                        }
                        updateQuantity(index, 1);
                      }}
                    />
                  </View>
                </View>
              ))}
              {cart.length === 0 && (
                <View style={{ padding: 20, alignItems: 'center' }}>
                  <Text style={{ color: colors.textLight, fontSize: 12 }}>Keranjang kosong</Text>
                </View>
              )}
            </ScrollView>

            {/* SUMMARY POS */}
            <View style={[styles.cartSummary, { borderTopColor: colors.border }]}>
              <View style={styles.summaryRow}>
                <Text style={{ color: colors.text }}>Subtotal</Text>
                <Text style={{ fontWeight: '600', color: colors.text }}>{formatRupiah(getSubtotal())}</Text>
              </View>

              <View style={[styles.summaryRow, { alignItems: 'center' }]}>
                <Text style={{ color: colors.text }}>Diskon</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <TouchableOpacity
                    onPress={() => setDiscountType('nominal')}
                    style={[
                      styles.toggleBtn,
                      discountType === 'nominal' && styles.toggleBtnActive
                    ]}
                  >
                    <Text style={[styles.toggleBtnText, discountType === 'nominal' && styles.toggleBtnTextActive]}>Rp</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setDiscountType('percentage')}
                    style={[
                      styles.toggleBtn,
                      discountType === 'percentage' && styles.toggleBtnActive
                    ]}
                  >
                    <Text style={[styles.toggleBtnText, discountType === 'percentage' && styles.toggleBtnTextActive]}>%</Text>
                  </TouchableOpacity>
                  <TextInput
                    value={discount}
                    onChangeText={setDiscount}
                    keyboardType="numeric"
                    mode="outlined"
                    dense
                    style={[styles.discountInput, { marginLeft: 8, height: 35, width: 80 }]}
                  />
                </View>
              </View>

              <View style={[styles.summaryRow, { marginTop: 10, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }]}>
                <Text style={{ fontWeight: 'bold', fontSize: 16, color: colors.text }}>Total</Text>
                <Text style={{ fontWeight: 'bold', fontSize: 16, color: '#e53935' }}>
                  {formatRupiah(getTotal())}
                </Text>
              </View>

              <Button
                mode="contained"
                onPress={() => setPayDialogVisible(true)}
                disabled={cart.length === 0}
                style={styles.payButton}
              >
                Bayar Sekarang
              </Button>
            </View>
          </View>
        </View>
      )}

      {/* PORTAL DIALOGS */}
      <Portal>
        {/* Dialog Pilih Pelanggan */}
        <Dialog visible={custPickerVisible} onDismiss={() => setCustPickerVisible(false)} style={styles.dialogModal}>
          <Dialog.Title>Pilih Pelanggan</Dialog.Title>
          <Dialog.Content>
            <ScrollView style={{ maxHeight: 200 }}>
              <List.Item
                title="Pelanggan Umum"
                left={props => <List.Icon {...props} icon="account-off" />}
                onPress={() => {
                  setSelectedCustomer(null);
                  setCustPickerVisible(false);
                }}
              />
              {customers.map(cust => (
                <List.Item
                  key={cust.id}
                  title={cust.name}
                  description={cust.phone || ''}
                  left={props => <List.Icon {...props} icon="account" />}
                  onPress={() => {
                    setSelectedCustomer(cust);
                    setCustPickerVisible(false);
                  }}
                />
              ))}
            </ScrollView>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setCustPickerVisible(false)}>Tutup</Button>
          </Dialog.Actions>
        </Dialog>

        {/* Dialog Pembayaran + Stylist */}
        <Dialog visible={payDialogVisible} onDismiss={() => setPayDialogVisible(false)} style={styles.dialogModal}>
          <Dialog.Title>Pembayaran</Dialog.Title>
          <Dialog.Content>
            <ScrollView style={{ maxHeight: 450 }}>
              {/* STEP 1: Pilih Stylist per layanan */}
              {employees.length > 0 && cart.some(i => i.productService.type === 'service') && (
                <View style={{ marginBottom: 15 }}>
                  <Text style={{ fontWeight: 'bold', fontSize: 14, marginBottom: 8, color: colors.text }}>
                    Pilih Stylist untuk Setiap Layanan:
                  </Text>
                  {cart.map((item, index) => {
                    if (item.productService.type !== 'service') return null;
                    return (
                      <View key={index} style={{ backgroundColor: colors.background, borderRadius: 8, padding: 10, marginBottom: 8 }}>
                        <Text style={{ fontWeight: '600', fontSize: 13 }}>
                          {item.productService.name} (x{item.quantity})
                        </Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 6 }}>
                          {employees.map(emp => (
                            <TouchableOpacity
                              key={emp.id}
                              onPress={() => {
                                const newCart = [...cart];
                                newCart[index].selectedEmployee = emp;
                                setCart(newCart);
                              }}
                              style={{
                                paddingHorizontal: 12,
                                paddingVertical: 6,
                                borderRadius: 20,
                                marginRight: 8,
                                backgroundColor: item.selectedEmployee?.id === emp.id ? colors.accent : colors.surface,
                                borderWidth: 1,
                                borderColor: item.selectedEmployee?.id === emp.id ? colors.accent : colors.border,
                              }}
                            >
                              <Text style={{
                                fontSize: 12,
                                color: item.selectedEmployee?.id === emp.id ? '#fff' : colors.text,
                                fontWeight: item.selectedEmployee?.id === emp.id ? 'bold' : 'normal',
                              }}>
                                {emp.name}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </ScrollView>
                        {!item.selectedEmployee && (
                          <Text style={{ fontSize: 11, color: '#e53935', marginTop: 4 }}>
                            Belum dipilih
                          </Text>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}

              {/* STEP 2: Metode Pembayaran */}
              <Text style={{ fontWeight: 'bold', fontSize: 14, marginBottom: 8, color: colors.text }}>
                Metode Pembayaran:
              </Text>
              <RadioButton.Group
                onValueChange={value => setPaymentMethod(value as any)}
                value={paymentMethod}
              >
                <View style={styles.payOptionRow}>
                  <View style={styles.payOption}>
                    <RadioButton value="cash" />
                    <Text>Tunai</Text>
                  </View>
                  <View style={styles.payOption}>
                    <RadioButton value="qris" />
                    <Text>QRIS / E-Wallet</Text>
                  </View>
                </View>
                <View style={styles.payOptionRow}>
                  <View style={styles.payOption}>
                    <RadioButton value="transfer" />
                    <Text>Transfer Bank</Text>
                  </View>
                  <View style={styles.payOption}>
                    <RadioButton value="card" />
                    <Text>Kartu Debit/Kredit</Text>
                  </View>
                </View>
              </RadioButton.Group>

              {paymentMethod === 'cash' && (
                <View style={{ marginTop: 15 }}>
                  <Text style={{ fontWeight: 'bold', marginBottom: 5 }}>Total Tagihan: {formatRupiah(getTotal())}</Text>
                  <TextInput
                    label="Uang Diterima"
                    value={cashReceived}
                    onChangeText={setCashReceived}
                    keyboardType="numeric"
                    mode="outlined"
                    dense
                    style={{ backgroundColor: colors.surface, marginBottom: 8 }}
                  />
                  <Text style={{ fontSize: 13, color: colors.textSecondary }}>
                    Kembalian: <Text style={{ fontWeight: 'bold', color: '#43a047' }}>{formatRupiah(getChangeAmount())}</Text>
                  </Text>
                </View>
              )}

              {paymentMethod === 'qris' && (
                <View style={{ marginTop: 15, alignItems: 'center' }}>
                  <Text style={{ fontWeight: 'bold', marginBottom: 10 }}>Total: {formatRupiah(getTotal())}</Text>
                  {outletData?.qris_data ? (
                    <>
                      <View style={{ backgroundColor: colors.surface, padding: 16, borderRadius: 12, elevation: 2 }}>
                        <QRCode value={outletData.qris_data} size={200} />
                      </View>
                      <Text style={{ marginTop: 10, color: colors.textSecondary, fontSize: 12, textAlign: 'center' }}>
                        Minta pelanggan scan QR di atas untuk membayar
                      </Text>
                    </>
                  ) : (
                    <View style={{ padding: 20, backgroundColor: '#FFF3E0', borderRadius: 8 }}>
                      <Text style={{ color: '#e65100', textAlign: 'center', fontSize: 13 }}>
                        QRIS belum diatur. Owner harus mengisi data QRIS di Pengaturan {'>'} Edit Outlet.
                    </Text>
                  </View>
                )}
              </View>
            )}
            </ScrollView>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setPayDialogVisible(false)} disabled={checkoutLoading}>
              Batal
            </Button>
            <Button
              onPress={handleCheckout}
              loading={checkoutLoading}
              disabled={checkoutLoading}
              mode="contained"
            >
              Konfirmasi & Cetak
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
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
    justifyContent: 'space-between',
  },
  headerTitle: {
    fontWeight: 'bold',
  },
  mainLayout: {
    flex: 1,
  },
  catalogSection: {
    flex: 1,
    padding: 10,
    backgroundColor: '#f9f9f9',
  },
  catalogCard: {
    marginBottom: 8,
    backgroundColor: '#ffffff',
    elevation: 1,
    borderRadius: 8,
  },
  catalogCardGrid: {
    flex: 1,
    margin: 5,
    marginBottom: 10,
  },
  catalogCardContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  catalogCardContentGrid: {
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  cartSection: {
    backgroundColor: '#ffffff',
    padding: 12,
  },
  sectionTitle: {
    fontWeight: 'bold',
    marginBottom: 10,
    color: '#333',
  },
  customerButton: {
    marginBottom: 10,
    borderRadius: 6,
  },
  cartList: {
    flex: 1,
  },
  dialogModal: {
    maxWidth: 520,
    width: '92%',
    alignSelf: 'center',
    borderRadius: 14,
  },
  cartItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  cartActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  qtyText: {
    fontWeight: 'bold',
    fontSize: 14,
  },
  cartSummary: {
    marginTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#eee',
    paddingTop: 10,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  discountInput: {
    width: 80,
    height: 35,
    backgroundColor: '#fff',
  },
  toggleBtn: {
    borderWidth: 1,
    borderColor: '#ccc',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    marginLeft: 4,
  },
  toggleBtnActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  toggleBtnText: {
    fontSize: 12,
    color: '#333',
    fontWeight: 'bold',
  },
  toggleBtnTextActive: {
    color: '#fff',
  },
  payButton: {
    marginTop: 15,
    borderRadius: 8,
    paddingVertical: 4,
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
  payOptionRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginVertical: 10,
  },
  payOption: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
