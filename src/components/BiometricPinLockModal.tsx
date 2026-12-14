import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  Platform,
} from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { biometricService } from '../services/biometricService';
import { soundService } from '../utils/sound';
import { FONTS, TYPE } from '../constants/typography';

interface BiometricPinLockModalProps {
  visible: boolean;
  userId?: string;
  userName: string;
  userRole: string;
  outletName: string;
  onSuccess: () => void;
  onLogout: () => void;
}

export const BiometricPinLockModal: React.FC<BiometricPinLockModalProps> = ({
  visible,
  userId,
  userName,
  userRole,
  outletName,
  onSuccess,
  onLogout,
}) => {
  const [pin, setPin] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasBiometric, setHasBiometric] = useState(false);
  const [hasPinConfigured, setHasPinConfigured] = useState(false);

  useEffect(() => {
    if (!visible) {
      setPin('');
      setErrorMsg(null);
      return;
    }

    const checkBiometric = async () => {
      const supported = await biometricService.isHardwareSupported();
      const enabled = await biometricService.isBiometricEnabled();
      const pinExists = await biometricService.hasPin(userId);
      setHasBiometric(supported && enabled);
      setHasPinConfigured(pinExists);

      // Auto trigger sensor biometrik saat lock screen muncul
      if (supported && enabled) {
        setTimeout(async () => {
          const success = await biometricService.authenticateBiometric('Buka BarberEase POS dengan Sidik Jari');
          if (success) {
            soundService.playChaChing();
            onSuccess();
          }
        }, 300);
      }
    };

    checkBiometric();
  }, [visible]);

  const handlePressDigit = (digit: string) => {
    if (pin.length >= 6) return;
    setErrorMsg(null);
    soundService.playCartAdd();
    const nextPin = pin + digit;
    setPin(nextPin);

    if (nextPin.length === 6) {
      verifyInputPin(nextPin);
    }
  };

  const handleBackspace = () => {
    if (pin.length > 0) {
      soundService.playCartRemove();
      setPin(pin.slice(0, -1));
      setErrorMsg(null);
    }
  };

  const handleTriggerBiometric = async () => {
    soundService.playCartAdd();
    const success = await biometricService.authenticateBiometric('Buka BarberEase POS dengan Sidik Jari');
    if (success) {
      soundService.playChaChing();
      onSuccess();
    }
  };

  const verifyInputPin = async (input: string) => {
    const result = await biometricService.verifyPin(input, userId);
    if (result === 'ok') {
      soundService.playChaChing();
      onSuccess();
      return;
    }
    soundService.playWarning();
    setErrorMsg(
      result === 'locked'
        ? 'Terlalu banyak percobaan salah. Coba lagi dalam 5 menit.'
        : result === 'no_pin'
          ? 'PIN belum diatur untuk akun ini.'
          : 'PIN salah. Silakan coba lagi.'
    );
    setPin('');
  };

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent>
      <View style={st.overlay}>
        <View style={st.card}>
          {/* Outlet & User Info */}
          <View style={st.userHeader}>
            <View style={st.avatarCircle}>
              <Text style={st.avatarText}>{(userName || 'U')[0].toUpperCase()}</Text>
            </View>
            <Text style={st.userNameText}>{userName}</Text>
            <Text style={st.outletText}>
              {userRole.toUpperCase()} • {outletName}
            </Text>
            <Text style={st.instructionText}>
              Masukkan 6 digit PIN atau sentuh sidik jari
            </Text>
          </View>

          {/* PIN Dots (6 bullets) */}
          <View style={st.dotsRow}>
            {[0, 1, 2, 3, 4, 5].map((i) => {
              const filled = i < pin.length;
              return (
                <View
                  key={i}
                  style={[
                    st.dot,
                    filled ? st.dotFilled : st.dotEmpty,
                    errorMsg ? st.dotError : null,
                  ]}
                />
              );
            })}
          </View>

          {errorMsg ? (
            <Text style={st.errorText}>{errorMsg}</Text>
          ) : (
            <View style={{ height: 20 }} />
          )}

          {/* Keypad */}
          <View style={st.keypad}>
            <View style={st.keypadRow}>
              {['1', '2', '3'].map((n) => (
                <TouchableOpacity key={n} style={st.keyBtn} onPress={() => handlePressDigit(n)} activeOpacity={0.6}>
                  <Text style={st.keyText}>{n}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={st.keypadRow}>
              {['4', '5', '6'].map((n) => (
                <TouchableOpacity key={n} style={st.keyBtn} onPress={() => handlePressDigit(n)} activeOpacity={0.6}>
                  <Text style={st.keyText}>{n}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={st.keypadRow}>
              {['7', '8', '9'].map((n) => (
                <TouchableOpacity key={n} style={st.keyBtn} onPress={() => handlePressDigit(n)} activeOpacity={0.6}>
                  <Text style={st.keyText}>{n}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={st.keypadRow}>
              {/* Tombol Biometrik / Sidik Jari */}
              <TouchableOpacity
                style={[st.keyBtn, st.actionBtn]}
                onPress={handleTriggerBiometric}
                activeOpacity={0.6}
              >
                <MaterialCommunityIcons name="fingerprint" size={28} color="#C59B27" />
              </TouchableOpacity>

              <TouchableOpacity style={st.keyBtn} onPress={() => handlePressDigit('0')} activeOpacity={0.6}>
                <Text style={st.keyText}>0</Text>
              </TouchableOpacity>

              {/* Tombol Hapus / Backspace */}
              <TouchableOpacity
                style={[st.keyBtn, st.actionBtn]}
                onPress={handleBackspace}
                activeOpacity={0.6}
              >
                <MaterialCommunityIcons name="backspace-outline" size={24} color="#A1A1AA" />
              </TouchableOpacity>
            </View>
          </View>

          {/* Logout / Switch Account */}
          <TouchableOpacity style={st.switchBtn} onPress={onLogout} activeOpacity={0.7}>
            <Text style={st.switchBtnText}>Ganti Akun / Keluar</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const st = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: '#09090B',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    alignItems: 'center',
  },
  userHeader: {
    alignItems: 'center',
    marginBottom: 28,
  },
  avatarCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#C59B27',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    elevation: 8,
    shadowColor: '#C59B27',
    shadowOpacity: 0.35,
    shadowRadius: 16,
  },
  avatarText: {
    color: '#09090B',
    fontSize: 26,
    fontWeight: '800',
    fontFamily: FONTS.sansBold,
  },
  userNameText: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '700',
    fontFamily: FONTS.sansBold,
    marginBottom: 4,
  },
  outletText: {
    color: '#A1A1AA',
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  instructionText: {
    color: '#71717A',
    fontSize: 12,
  },
  dotsRow: {
    flexDirection: 'row',
    gap: 16,
    marginBottom: 10,
    alignItems: 'center',
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 8,
  },
  dotEmpty: {
    borderWidth: 2,
    borderColor: '#3F3F46',
    backgroundColor: 'transparent',
  },
  dotFilled: {
    backgroundColor: '#C59B27',
    borderColor: '#C59B27',
  },
  dotError: {
    backgroundColor: '#EF4444',
    borderColor: '#EF4444',
  },
  errorText: {
    color: '#EF4444',
    fontSize: 12,
    fontWeight: '600',
    height: 20,
    marginBottom: 4,
  },
  keypad: {
    width: '100%',
    maxWidth: 290,
    gap: 14,
    marginTop: 10,
  },
  keypadRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  keyBtn: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#18181B',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#27272A',
  },
  actionBtn: {
    backgroundColor: '#18181B',
  },
  keyText: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '600',
    fontFamily: FONTS.monoSemiBold,
  },
  switchBtn: {
    marginTop: 32,
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  switchBtnText: {
    color: '#71717A',
    fontSize: 13,
    fontWeight: '600',
  },
});
