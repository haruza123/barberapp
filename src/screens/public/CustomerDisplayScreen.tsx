import React, { useState, useEffect } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  useWindowDimensions,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { useAppTheme } from '../../context/ThemeContext';
import { formatRupiah } from '../../constants/theme';
import { FONTS, TYPE } from '../../constants/typography';
import { BarberPoleStripe } from '../../components';
import { cfdService, CFDState } from '../../utils/cfdChannel';
import { supabase } from '../../config/supabase';

export const CustomerDisplayScreen: React.FC = () => {
  const { colors } = useAppTheme();
  const { width: windowWidth } = useWindowDimensions();
  const isWide = windowWidth >= 768;

  const [state, setState] = useState<CFDState>(() => cfdService.getLatestState());
  const [outletQris, setOutletQris] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState<string>('');
  const [currentDate, setCurrentDate] = useState<string>('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [selectedRating, setSelectedRating] = useState<number | null>(null);

  // Clock ticker
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
      setCurrentDate(
        now.toLocaleDateString('id-ID', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Listen to CFD events
  useEffect(() => {
    const unsub = cfdService.subscribe((newState) => {
      setState(newState);
    });
    return unsub;
  }, []);

  // Load outlet QRIS data if configured, otherwise fallback to dummy QRIS
  useEffect(() => {
    if (!state.outletId) return;
    supabase
      .from('outlets')
      .select('qris_data')
      .eq('id', state.outletId)
      .single()
      .then(({ data }) => {
        if (data?.qris_data) setOutletQris(data.qris_data);
      });
  }, [state.outletId]);

  const toggleFullscreen = () => {
    if (typeof document !== 'undefined') {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
        setIsFullscreen(true);
      } else {
        if (document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
          setIsFullscreen(false);
        }
      }
    }
  };

  const isOrdering = state.status === 'ordering' || (state.items && state.items.length > 0);
  const isQRIS = state.payMethod === 'qris' && state.total > 0;
  const isPayment = state.status === 'payment_pending' || isQRIS;
  const isSuccess = state.status === 'success';

  // Capster name from items
  const activeCapster = state.items.find(i => i.employeeName)?.employeeName;

  const handleRate = async (score: number) => {
    setSelectedRating(score);
    try {
      if (state.outletId) {
        await supabase.from('customer_reviews').insert({
          outlet_id: state.outletId,
          rating: score,
        });
      }
    } catch {
      // non-blocking
    }
  };

  return (
    <SafeAreaView style={[st.container, { backgroundColor: '#121214' }]} edges={['top', 'bottom']}>
      {/* Barber Pole Accent Stripe */}
      <BarberPoleStripe height={6} />

      {/* CFD Header */}
      <View style={st.headerBar}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={st.brandIconBox}>
            <MaterialCommunityIcons name="content-cut" size={24} color="#C59B27" />
          </View>
          <View>
            <Text style={[st.outletTitle, { color: '#FFFFFF' }]}>
              {state.outletName || 'BARBEREASE POS'}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={st.liveDot} />
              <Text style={st.subTitleText}>Layar Pelanggan (Customer Display)</Text>
            </View>
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <View style={st.timeBox}>
            <Text style={st.timeText}>{currentTime}</Text>
            <Text style={st.dateText}>{currentDate}</Text>
          </View>
          {Platform.OS === 'web' && (
            <TouchableOpacity
              onPress={toggleFullscreen}
              style={st.fullscreenBtn}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons
                name={isFullscreen ? 'fullscreen-exit' : 'fullscreen'}
                size={22}
                color="#FFFFFF"
              />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Main Body */}
      <View style={st.mainBody}>
        {isSuccess ? (
          /* ══════════════ 1. SUCCESS / THANK YOU MODE ══════════════ */
          <View style={st.successContainer}>
            <View style={st.successCircle}>
              <MaterialCommunityIcons name="check-decagram" size={68} color="#16A34A" />
            </View>
            <Text style={st.successTitle}>PEMBAYARAN BERHASIL</Text>
            <Text style={st.successSub}>
              Terima kasih telah mempercayakan ketampanan & perawatan rambut Anda di {state.outletName}!
            </Text>
            <View style={st.successAmountBox}>
              <Text style={st.successAmountLabel}>TOTAL PEMBAYARAN</Text>
              <Text style={st.successAmountValue}>{formatRupiah(state.total)}</Text>
              <Text style={st.successMethodText}>
                Metode: {state.payMethod === 'qris' ? 'QRIS Dinamis' : state.payMethod === 'cash' ? 'Uang Tunai' : state.payMethod.toUpperCase()}
              </Text>
            </View>
            {/* Interactive Rating Section */}
            <View style={st.ratingBox}>
              <Text style={st.ratingPrompt}>
                Bagaimana pelayanan {activeCapster ? `Mas ${activeCapster}` : 'capster kami'} hari ini?
              </Text>
              <Text style={st.ratingSub}>
                Sentuh salah satu emoji di bawah untuk menilai hasil cukur:
              </Text>

              <View style={st.emojiRow}>
                {[
                  { score: 5, emoji: '🤩', label: 'Keren Banget', color: '#E5B842' },
                  { score: 4, emoji: '😊', label: 'Puas Rapi', color: '#16A34A' },
                  { score: 3, emoji: '😐', label: 'Biasa Saja', color: '#F59E0B' },
                  { score: 1, emoji: '😞', label: 'Kurang Rapi', color: '#EF4444' },
                ].map((r) => (
                  <TouchableOpacity
                    key={r.score}
                    style={[
                      st.emojiCard,
                      selectedRating === r.score && {
                        borderColor: r.color,
                        backgroundColor: 'rgba(255,255,255,0.1)',
                        transform: [{ scale: 1.05 }],
                      },
                    ]}
                    onPress={() => handleRate(r.score)}
                    activeOpacity={0.7}
                  >
                    <Text style={{ fontSize: 36 }}>{r.emoji}</Text>
                    <Text style={[st.emojiLabel, { color: r.color }]}>{r.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {selectedRating && selectedRating >= 4 ? (
                <View style={st.googleReviewBox}>
                  <MaterialCommunityIcons name="star-circle" size={26} color="#E5B842" />
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={st.googleTitle}>Terima kasih banyak atas apresiasi Anda! ⭐⭐⭐⭐⭐</Text>
                    <Text style={st.googleSub}>Dukungan ulasan Anda sangat memotivasi para capster kami.</Text>
                  </View>
                </View>
              ) : selectedRating && selectedRating < 4 ? (
                <View style={st.feedbackApologyBox}>
                  <Text style={st.apologyText}>
                    Mohon maaf bila hasil pangkas belum sempurna. Masukan Anda langsung kami sampaikan ke manajemen untuk evaluasi.
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        ) : isOrdering || isPayment ? (
          /* ══════════════ 2. ACTIVE ORDER & PAYMENT MODE ══════════════ */
          <View style={[st.dualColumn, { flexDirection: isWide ? 'row' : 'column' }]}>
            {/* Left: Ordered Items */}
            <View style={[st.leftColumn, { flex: isWide ? 1.3 : 1 }]}>
              <View style={st.columnHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <MaterialCommunityIcons name="receipt-text-outline" size={22} color="#C59B27" />
                  <Text style={st.columnTitle}>Rincian Layanan & Produk</Text>
                </View>
                {state.customerName ? (
                  <View style={st.customerBadge}>
                    <Text style={st.customerBadgeText}>Pelanggan: {state.customerName}</Text>
                  </View>
                ) : null}
              </View>

              <ScrollView style={st.itemsScroll} showsVerticalScrollIndicator={false}>
                {state.items && state.items.length > 0 ? (
                  state.items.map((item, idx) => (
                    <View key={idx} style={st.itemCard}>
                      <View style={{ flex: 1 }}>
                        <Text style={st.itemName}>{item.name}</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
                          <Text style={st.itemQtyPrice}>
                            {item.quantity}x @ {formatRupiah(item.price)}
                          </Text>
                          {item.employeeName ? (
                            <View style={st.capsterTag}>
                              <MaterialCommunityIcons name="content-cut" size={12} color="#E5B842" />
                              <Text style={st.capsterTagText}>{item.employeeName}</Text>
                            </View>
                          ) : null}
                        </View>
                      </View>
                      <Text style={st.itemTotal}>{formatRupiah(item.price * item.quantity)}</Text>
                    </View>
                  ))
                ) : (
                  <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                    <Text style={{ color: '#71717A' }}>Belum ada item ditambahkan kasir...</Text>
                  </View>
                )}
              </ScrollView>
            </View>

            {/* Right: Payment Details & QRIS */}
            <View style={[st.rightColumn, { flex: isWide ? 1 : 1 }]}>
              {isQRIS ? (
                /* QRIS Mode */
                <View style={st.qrisCard}>
                  <View style={st.qrisHeader}>
                    <Text style={st.qrisTitle}>SCAN QRIS UNTUK MEMBAYAR</Text>
                    <Text style={st.qrisSub}>BCA Mobile, Mandiri Livin, GoPay, OVO, Dana, ShopeePay</Text>
                  </View>
                  <View style={st.qrBox}>
                    {outletQris ? (
                      <QRCode value={outletQris} size={isWide ? 210 : 170} />
                    ) : (
                      // Tanpa QRIS yang diatur outlet tidak ada kode yang bisa dibayar: jangan tampilkan kode tiruan.
                      <Text style={{ width: isWide ? 210 : 170, textAlign: 'center', color: '#18181B', fontSize: 14, lineHeight: 20 }}>
                        QRIS belum diatur di Profil Outlet. Minta kode QRIS ke kasir.
                      </Text>
                    )}
                  </View>
                  <Text style={st.qrisTotalLabel}>TOTAL NOMINAL PAS</Text>
                  <Text style={st.qrisTotalValue}>{formatRupiah(state.total)}</Text>
                  <View style={st.qrisInstructionPill}>
                    <MaterialCommunityIcons name="cellphone-check" size={15} color="#E5B842" />
                    <Text style={st.qrisInstructionText}>Buka aplikasi m-banking atau e-wallet & scan kode di atas</Text>
                  </View>
                </View>
              ) : (
                /* Bill Summary & Cash Change */
                <View style={st.summaryCard}>
                  <Text style={st.summaryTitle}>RINGKASAN PEMBAYARAN</Text>
                  <View style={st.summaryDivider} />

                  <View style={st.sumRow}>
                    <Text style={st.sumLabel}>Subtotal</Text>
                    <Text style={st.sumVal}>{formatRupiah(state.subtotal)}</Text>
                  </View>

                  {state.discountAmount > 0 ? (
                    <View style={st.sumRow}>
                      <Text style={[st.sumLabel, { color: '#F87171' }]}>
                        Diskon {state.discountType === 'percent' ? `(${state.discountValue}%)` : ''}
                      </Text>
                      <Text style={[st.sumVal, { color: '#F87171' }]}>
                        -{formatRupiah(state.discountAmount)}
                      </Text>
                    </View>
                  ) : null}

                  <View style={st.totalBigBox}>
                    <Text style={st.totalBigLabel}>TOTAL HARUS DIBAYAR</Text>
                    <Text style={st.totalBigValue}>{formatRupiah(state.total)}</Text>
                  </View>

                  {state.cashReceived > 0 ? (
                    <View style={st.cashDetailBox}>
                      <View style={st.sumRow}>
                        <Text style={st.sumLabel}>Uang Tunai Diterima:</Text>
                        <Text style={st.sumVal}>{formatRupiah(state.cashReceived)}</Text>
                      </View>
                      <View style={[st.sumRow, { marginTop: 6 }]}>
                        <Text style={[st.sumLabel, { fontWeight: '700', color: '#4ADE80' }]}>Kembalian Anda:</Text>
                        <Text style={[st.sumVal, { fontWeight: '700', color: '#4ADE80', fontSize: 18 }]}>
                          {formatRupiah(Math.max(0, state.change))}
                        </Text>
                      </View>
                    </View>
                  ) : null}

                  <View style={st.cashierInfoBox}>
                    <MaterialCommunityIcons name="account-check-outline" size={16} color="#A1A1AA" />
                    <Text style={st.cashierInfoText}>Kasir Siaga: {state.cashierName}</Text>
                  </View>
                </View>
              )}
            </View>
          </View>
        ) : (
          /* ══════════════ 3. IDLE / WELCOME / PROMO MODE ══════════════ */
          <View style={st.idleContainer}>
            <View style={st.idleHeroBox}>
              <View style={st.idleLogoCircle}>
                <MaterialCommunityIcons name="content-cut" size={54} color="#C59B27" />
              </View>
              <Text style={st.idleWelcomeTitle}>SELAMAT DATANG</Text>
              <Text style={st.idleOutletName}>{state.outletName.toUpperCase()}</Text>
              <Text style={st.idleTagline}>
                Gentleman Grooming · Professional Haircut · Premium Shave
              </Text>
            </View>

            {/* Promo Showcase Banners */}
            <View style={[st.promoRow, { flexDirection: isWide ? 'row' : 'column' }]}>
              <View style={st.promoCard}>
                <View style={[st.promoBadge, { backgroundColor: '#C59B27' }]}>
                  <Text style={st.promoBadgeText}>FAVORIT</Text>
                </View>
                <MaterialCommunityIcons name="scissors-cutting" size={32} color="#C59B27" />
                <Text style={st.promoTitle}>Gentleman Full Cut</Text>
                <Text style={st.promoDesc}>Potong rambut rapi + cuci rambut + pijat relaksasi kepala & bahu.</Text>
              </View>

              <View style={st.promoCard}>
                <View style={[st.promoBadge, { backgroundColor: '#2563EB' }]}>
                  <Text style={st.promoBadgeText}>SPECIAL</Text>
                </View>
                <MaterialCommunityIcons name="bottle-tonic-outline" size={32} color="#60A5FA" />
                <Text style={st.promoTitle}>Premium Pomade & Clay</Text>
                <Text style={st.promoDesc}>Styling rambut rapi tahan seharian dengan aroma eksklusif pria.</Text>
              </View>

              <View style={st.promoCard}>
                <View style={[st.promoBadge, { backgroundColor: '#16A34A' }]}>
                  <Text style={st.promoBadgeText}>RELAX</Text>
                </View>
                <MaterialCommunityIcons name="face-man-shimmer-outline" size={32} color="#4ADE80" />
                <Text style={st.promoTitle}>Hot Towel Shave</Text>
                <Text style={st.promoDesc}>Cukur kumis & jenggot presisi dengan handuk hangat aromaterapi.</Text>
              </View>
            </View>

            <View style={st.idleFooterPill}>
              <MaterialCommunityIcons name="qrcode-scan" size={18} color="#C59B27" />
              <Text style={st.idleFooterText}>
                Melayani Pembayaran Tunai, QRIS Dinamis, Kartu Debit & Transfer Bank
              </Text>
            </View>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
};

const st = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingVertical: 14,
    backgroundColor: '#18181B',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(197,155,39,0.3)',
  },
  brandIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#27272A',
    borderWidth: 1,
    borderColor: '#C59B27',
    alignItems: 'center',
    justifyContent: 'center',
  },
  outletTitle: {
    fontSize: 18,
    fontWeight: '700',
    fontFamily: FONTS.sansBold,
    letterSpacing: 0.5,
  },
  subTitleText: {
    fontSize: 12,
    color: '#A1A1AA',
    fontFamily: FONTS.sansMedium,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#22C55E',
  },
  timeBox: {
    alignItems: 'flex-end',
  },
  timeText: {
    fontSize: 18,
    fontWeight: '700',
    color: '#E5B842',
    fontFamily: FONTS.monoSemiBold,
  },
  dateText: {
    fontSize: 11,
    color: '#A1A1AA',
    marginTop: 2,
  },
  fullscreenBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mainBody: {
    flex: 1,
    padding: 20,
  },
  dualColumn: {
    flex: 1,
    gap: 20,
  },
  leftColumn: {
    backgroundColor: '#18181B',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    padding: 20,
    display: 'flex',
    flexDirection: 'column',
  },
  rightColumn: {
    display: 'flex',
    flexDirection: 'column',
  },
  columnHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  columnTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
    fontFamily: FONTS.sansBold,
  },
  customerBadge: {
    backgroundColor: 'rgba(197,155,39,0.15)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(197,155,39,0.4)',
  },
  customerBadgeText: {
    fontSize: 11,
    color: '#E5B842',
    fontWeight: '600',
  },
  itemsScroll: {
    flex: 1,
    marginTop: 12,
  },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.04)',
    marginBottom: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  itemName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
    fontFamily: FONTS.sansSemiBold,
  },
  itemQtyPrice: {
    fontSize: 13,
    color: '#A1A1AA',
    fontFamily: FONTS.monoSemiBold,
  },
  capsterTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(197,155,39,0.15)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  capsterTagText: {
    fontSize: 11,
    color: '#E5B842',
    fontWeight: '600',
  },
  itemTotal: {
    fontSize: 16,
    fontWeight: '700',
    color: '#E5B842',
    fontFamily: FONTS.monoSemiBold,
  },
  summaryCard: {
    backgroundColor: '#18181B',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(197,155,39,0.4)',
    padding: 24,
    flex: 1,
  },
  summaryTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#E5B842',
    letterSpacing: 0.5,
  },
  summaryDivider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.1)',
    marginVertical: 14,
  },
  sumRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sumLabel: {
    fontSize: 14,
    color: '#A1A1AA',
  },
  sumVal: {
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
    fontFamily: FONTS.monoSemiBold,
  },
  totalBigBox: {
    backgroundColor: '#09090B',
    borderRadius: 16,
    padding: 20,
    marginTop: 14,
    borderWidth: 1,
    borderColor: 'rgba(197,155,39,0.5)',
    alignItems: 'center',
  },
  totalBigLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#A1A1AA',
    letterSpacing: 1,
  },
  totalBigValue: {
    fontSize: 34,
    fontWeight: '700',
    color: '#E5B842',
    fontFamily: FONTS.monoSemiBold,
    marginTop: 6,
  },
  cashDetailBox: {
    backgroundColor: 'rgba(22,163,74,0.12)',
    borderRadius: 14,
    padding: 14,
    marginTop: 14,
    borderWidth: 1,
    borderColor: 'rgba(22,163,74,0.3)',
  },
  cashierInfoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 18,
    justifyContent: 'center',
  },
  cashierInfoText: {
    fontSize: 12,
    color: '#71717A',
  },
  qrisCard: {
    backgroundColor: '#18181B',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#C59B27',
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
  },
  qrisHeader: {
    alignItems: 'center',
    marginBottom: 16,
  },
  qrisTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  qrisSub: {
    fontSize: 12,
    color: '#A1A1AA',
    marginTop: 4,
  },
  qrBox: {
    backgroundColor: '#FFFFFF',
    padding: 18,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
  },
  qrisTotalLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#A1A1AA',
    letterSpacing: 0.8,
    marginTop: 16,
  },
  qrisTotalValue: {
    fontSize: 30,
    fontWeight: '700',
    color: '#E5B842',
    fontFamily: FONTS.monoSemiBold,
    marginTop: 4,
  },
  qrisInstructionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.06)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    marginTop: 12,
  },
  qrisInstructionText: {
    fontSize: 11,
    color: '#D4D4D8',
    fontFamily: FONTS.sansMedium,
  },
  idleContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 20,
  },
  idleHeroBox: {
    alignItems: 'center',
    marginBottom: 30,
  },
  idleLogoCircle: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: '#18181B',
    borderWidth: 2,
    borderColor: '#C59B27',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    shadowColor: '#C59B27',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
  },
  idleWelcomeTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#E5B842',
    letterSpacing: 2,
  },
  idleOutletName: {
    fontSize: 32,
    fontWeight: '800',
    color: '#FFFFFF',
    fontFamily: FONTS.sansExtraBold,
    letterSpacing: 1,
    marginTop: 4,
  },
  idleTagline: {
    fontSize: 14,
    color: '#A1A1AA',
    marginTop: 8,
    fontStyle: 'italic',
  },
  promoRow: {
    width: '100%',
    maxWidth: 960,
    gap: 16,
    marginBottom: 30,
  },
  promoCard: {
    flex: 1,
    backgroundColor: '#18181B',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    padding: 20,
    alignItems: 'center',
    position: 'relative',
  },
  promoBadge: {
    position: 'absolute',
    top: 12,
    right: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  promoBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  promoTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
    marginTop: 12,
    fontFamily: FONTS.sansBold,
  },
  promoDesc: {
    fontSize: 12,
    color: '#A1A1AA',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 16,
  },
  idleFooterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.05)',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  idleFooterText: {
    fontSize: 12,
    color: '#D4D4D8',
    fontFamily: FONTS.sansMedium,
  },
  successContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  successCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: 'rgba(22,163,74,0.15)',
    borderWidth: 2,
    borderColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  successTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: '#FFFFFF',
    fontFamily: FONTS.sansExtraBold,
    letterSpacing: 1,
  },
  successSub: {
    fontSize: 14,
    color: '#A1A1AA',
    textAlign: 'center',
    maxWidth: 500,
    marginTop: 8,
    lineHeight: 20,
  },
  successAmountBox: {
    backgroundColor: '#18181B',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    padding: 22,
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    marginTop: 24,
  },
  successAmountLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#A1A1AA',
    letterSpacing: 0.8,
  },
  successAmountValue: {
    fontSize: 32,
    fontWeight: '700',
    color: '#4ADE80',
    fontFamily: FONTS.monoSemiBold,
    marginTop: 6,
  },
  successMethodText: {
    fontSize: 12,
    color: '#A1A1AA',
    marginTop: 6,
  },
  ratingBox: {
    marginTop: 24,
    alignItems: 'center',
    width: '100%',
    maxWidth: 600,
  },
  ratingPrompt: {
    fontSize: 16,
    fontWeight: '700',
    color: '#E5B842',
    textAlign: 'center',
    fontFamily: FONTS.sansBold,
  },
  ratingSub: {
    fontSize: 12,
    color: '#A1A1AA',
    marginTop: 4,
    textAlign: 'center',
  },
  emojiRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 18,
    justifyContent: 'center',
    flexWrap: 'wrap',
  },
  emojiCard: {
    backgroundColor: '#18181B',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    minWidth: 105,
  },
  emojiLabel: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 6,
    fontFamily: FONTS.sansSemiBold,
  },
  googleReviewBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(229,184,66,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(229,184,66,0.3)',
    borderRadius: 14,
    padding: 14,
    marginTop: 16,
    width: '100%',
  },
  googleTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#E5B842',
    fontFamily: FONTS.sansBold,
  },
  googleSub: {
    fontSize: 11,
    color: '#D4D4D8',
    marginTop: 2,
  },
  feedbackApologyBox: {
    backgroundColor: 'rgba(239,68,68,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.3)',
    borderRadius: 14,
    padding: 14,
    marginTop: 16,
    width: '100%',
  },
  apologyText: {
    fontSize: 12,
    color: '#FCA5A5',
    textAlign: 'center',
    lineHeight: 18,
  },
});
