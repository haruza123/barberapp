import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Session } from '@supabase/supabase-js';
import { supabase } from '../config/supabase';
import { Profile, Outlet } from '../types';
import { hasPermission, Permission } from '../constants/permissions';
import { staffSessionService } from '../services/staffSessionService';

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof (crypto as any).randomUUID === 'function') {
    return (crypto as any).randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

interface AuthContextType {
  user: Profile | null;
  outlet: Outlet | null;
  outlets: Outlet[];
  session: Session | null;
  loading: boolean;
  switchingOutlet: boolean;
  needsOnboarding: boolean;
  onboardingDismissed: boolean;
  dismissOnboarding: () => void;
  login: (email: string, pw: string) => Promise<{ error: string | null }>;
  registerOwner: (
    outletName: string,
    outletPhone: string,
    outletAddress: string,
    ownerName: string,
    ownerPhone: string,
    ownerEmail: string,
    ownerPw: string
  ) => Promise<{ error: string | null }>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  switchOutlet: (outletId: string) => Promise<void>;
  /** Kasir yang sedang memegang perangkat: hasil pilih nama + PIN, atau akun login itu sendiri. */
  activeCashier: Profile | null;
  /** Apakah staf yang sedang bertugas punya izin ini. Server tetap memeriksa ulang. */
  can: (permission: Permission) => boolean;
  /** true bila perangkat kasir harus memilih kasir + PIN dulu sebelum masuk. */
  staffGateRequired: boolean;
  selectCashier: (cashier: Profile) => void;
  switchCashier: () => Promise<void>;
  addBranch: (name: string, phone: string, address: string) => Promise<{ error: string | null }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<Profile | null>(null);
  const [outlet, setOutlet] = useState<Outlet | null>(null);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [loading, setLoading] = useState(true);
  const [switchingOutlet, setSwitchingOutlet] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [operator, setOperator] = useState<Profile | null>(null);
  const [hasPinCashiers, setHasPinCashiers] = useState(false);
  const profileGeneration = useRef(0);

  const dismissOnboarding = (targetOutletId?: string) => {
    setOnboardingDismissed(true);
    setNeedsOnboarding(false);
    const oid = targetOutletId || outlet?.id;
    if (oid) {
      AsyncStorage.setItem(`onboarding_dismissed_${oid}`, 'true').catch(() => {});
    }
  };

  const checkOnboarding = async (outletId: string, role: string, isCurrent: () => boolean) => {
    if (role !== 'owner') {
      setNeedsOnboarding(false);
      return;
    }
    try {
      const dismissed = await AsyncStorage.getItem(`onboarding_dismissed_${outletId}`);
      if (!isCurrent()) return;
      if (dismissed === 'true') {
        setOnboardingDismissed(true);
        setNeedsOnboarding(false);
        return;
      }
      const { count, error } = await supabase
        .from('products_services')
        .select('id', { count: 'exact', head: true })
        .eq('outlet_id', outletId);
      if (!error && isCurrent()) setNeedsOnboarding((count ?? 0) === 0);
    } catch {
      if (isCurrent()) setNeedsOnboarding(false);
    }
  };

  const refreshProfile = async (knownSession?: Session) => {
    const generation = ++profileGeneration.current;
    const isCurrent = () => profileGeneration.current === generation;
    try {
      const currentSession = knownSession ?? (await supabase.auth.getSession()).data.session;
      if (!isCurrent()) return;
      if (currentSession?.user) {
        const { data: profileData, error: profileErr } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', currentSession.user.id)
          .single();

        if (!isCurrent()) return;
        if (profileErr) {
          setUser(null);
          setOutlet(null);
          setOutlets([]);
          return;
        }

        const roleOverride = await AsyncStorage.getItem('@barberease_role_override').catch(() => null);
        if (!isCurrent()) return;
        if (roleOverride === 'owner' || roleOverride === 'cashier' || roleOverride === 'employee') {
          profileData.role = roleOverride;
        }

        setUser(profileData as Profile);

        // Perangkat kasir bersama: bila outlet punya kasir ber-PIN, pilih kasir dulu.
        if (profileData.role === 'cashier' && profileData.outlet_id) {
          const cashiers = await staffSessionService.listCashiers(profileData.outlet_id);
          if (!isCurrent()) return;
          setHasPinCashiers(cashiers.some((c) => c.id !== profileData.id));
        } else {
          setHasPinCashiers(false);
        }

        if (profileData.outlet_id) {
          await checkOnboarding(profileData.outlet_id, profileData.role, isCurrent);
          if (!isCurrent()) return;
        }

        if (profileData.outlet_id) {
          const { data: outletData, error: outletErr } = await supabase
            .from('outlets')
            .select('*')
            .eq('id', profileData.outlet_id)
            .single();

          if (!isCurrent()) return;
          if (!outletErr) {
            setOutlet(outletData as Outlet);
          }
        } else {
          setOutlet(null);
        }

        // Fetch semua outlet milik owner (untuk multi-branch switcher)
        if (profileData.role === 'owner') {
          const { data: ownerOutletRows } = await supabase
            .from('owner_outlets')
            .select('outlet_id')
            .eq('owner_id', profileData.id);

          if (!isCurrent()) return;
          if (ownerOutletRows && ownerOutletRows.length > 0) {
            const outletIds = ownerOutletRows.map((r: any) => r.outlet_id);
            const { data: outletsData } = await supabase
              .from('outlets')
              .select('*')
              .in('id', outletIds);
            if (!isCurrent()) return;
            setOutlets((outletsData as Outlet[]) || []);
          } else {
            setOutlets([]);
          }
        } else {
          setOutlets([]);
        }
      } else {
        setUser(null);
        setOutlet(null);
        setOutlets([]);
      }
    } catch {
      // auth refresh failed silently
    }
  };

  const switchOutlet = async (outletId: string) => {
    if (!user || user.role !== 'owner') return;
    if (user.outlet_id === outletId) return;
    setSwitchingOutlet(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ outlet_id: outletId })
        .eq('id', user.id);
      if (error) throw error;
      await refreshProfile();
    } catch {
      Alert.alert('Gagal', 'Tidak dapat beralih cabang.');
    } finally {
      setSwitchingOutlet(false);
    }
  };

  const addBranch = async (name: string, phone: string, address: string): Promise<{ error: string | null }> => {
    if (!user || user.role !== 'owner') return { error: 'Hanya owner yang bisa menambah cabang.' };
    try {
      const newOutletId = generateUUID();
      const { error: outletErr } = await supabase
        .from('outlets')
        .insert({ id: newOutletId, name, phone: phone || null, address: address || null });

      if (outletErr) return { error: outletErr.message };

      const { error: linkErr } = await supabase
        .from('owner_outlets')
        .insert({ owner_id: user.id, outlet_id: newOutletId });

      if (linkErr) return { error: linkErr.message };

      await switchOutlet(newOutletId);
      return { error: null };
    } catch (err: any) {
      return { error: err.message || 'Gagal menambah cabang.' };
    }
  };

  // Versi lama menyimpan PIN dan token sesi kasir tanpa enkripsi di kunci ini ("PIN Kasir Cepat").
  // Ganti kasir sekarang lewat PIN yang diperiksa server, jadi sisa datanya dibuang.
  useEffect(() => {
    AsyncStorage.removeItem('@barberease_quick_pin_accounts_v1').catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    let lastUserId: string | undefined;
    let scheduled: ReturnType<typeof setTimeout> | undefined;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);

      if (!nextSession) {
        clearTimeout(scheduled);
        profileGeneration.current++;
        lastUserId = undefined;
        setOperator(null);
        setHasPinCashiers(false);
        setUser(null);
        setOutlet(null);
        setOutlets([]);
        setLoading(false);
        return;
      }

      if (event !== 'USER_UPDATED' && lastUserId === nextSession.user.id) return;
      lastUserId = nextSession.user.id;
      clearTimeout(scheduled);

      // Supabase can hold its auth lock while notifying listeners.
      scheduled = setTimeout(() => {
        void refreshProfile(nextSession).finally(() => {
          if (active) setLoading(false);
        });
      }, 0);
    });

    return () => {
      active = false;
      clearTimeout(scheduled);
      profileGeneration.current++;
      subscription.unsubscribe();
    };
  }, []);

  const login = async (email: string, pw: string) => {
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password: pw,
      });
      if (error) return { error: error.message };
      return { error: null };
    } catch (err: any) {
      return { error: err.message || 'Terjadi kesalahan sistem saat login.' };
    }
  };

  const registerOwner = async (
    outletName: string,
    outletPhone: string,
    outletAddress: string,
    ownerName: string,
    ownerPhone: string,
    ownerEmail: string,
    ownerPw: string
  ) => {
    try {
      const { data: authData, error: authErr } = await supabase.auth.signUp({
        email: ownerEmail,
        password: ownerPw,
        options: {
          data: {
            name: ownerName,
            role: 'owner',
          },
        },
      });

      if (authErr) {
        return { error: authErr.message };
      }

      if (!authData.user) {
        return { error: 'Gagal membuat pengguna. Silakan coba lagi.' };
      }

      // Kalau session null (email confirmation aktif), login manual
      if (!authData.session) {
        const { error: loginErr } = await supabase.auth.signInWithPassword({
          email: ownerEmail,
          password: ownerPw,
        });
        if (loginErr) {
          return { error: 'Akun dibuat tapi gagal login otomatis. Coba masuk manual, atau periksa apakah "Confirm email" di Supabase perlu dimatikan.' };
        }
      }

      const newOutletId = generateUUID();
      const { error: outletErr } = await supabase
        .from('outlets')
        .insert({
          id: newOutletId,
          name: outletName,
          phone: outletPhone,
          address: outletAddress,
        });

      if (outletErr) {
        return { error: `Outlet gagal dibuat: ${outletErr.message}` };
      }

      // Trigger profile bisa belum selesai atau tidak tersedia pada konfigurasi database tertentu.
      // Upsert memastikan Owner tetap punya profil yang terhubung ke outlet baru.
      const { error: profileUpdateErr } = await supabase
        .from('profiles')
        .upsert({
          id: authData.user.id,
          email: ownerEmail,
          name: ownerName,
          role: 'owner',
          outlet_id: newOutletId,
          phone: ownerPhone,
        }, { onConflict: 'id' });

      if (profileUpdateErr) {
        return { error: `Profil gagal diperbarui dengan outlet: ${profileUpdateErr.message}` };
      }

      // Link owner ke outlet di junction table. Jangan diam-diam lanjut jika relasi ini gagal,
      // karena dashboard multi-cabang tidak akan mempunyai cabang aktif.
      const { error: ownerOutletErr } = await supabase
        .from('owner_outlets')
        .upsert({ owner_id: authData.user.id, outlet_id: newOutletId }, { onConflict: 'owner_id,outlet_id' });

      if (ownerOutletErr) {
        return { error: `Relasi owner dan outlet gagal dibuat: ${ownerOutletErr.message}` };
      }

      await refreshProfile();
      return { error: null };
    } catch (err: any) {
      return { error: err.message || 'Terjadi kesalahan sistem saat registrasi.' };
    }
  };

  const selectCashier = (cashier: Profile) => setOperator(cashier);

  const switchCashier = async () => {
    await staffSessionService.end();
    setOperator(null);
  };

  const logout = async () => {
    setLoading(true);
    try {
      await staffSessionService.end();
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      setOperator(null);
      setHasPinCashiers(false);
      setSession(null);
      setUser(null);
      setOutlet(null);
      setOutlets([]);
    } catch (err: any) {
      Alert.alert('Gagal Keluar', err.message || 'Sesi tidak dapat diakhiri. Coba lagi.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        outlet,
        outlets,
        session,
        loading,
        switchingOutlet,
        needsOnboarding: needsOnboarding && !onboardingDismissed,
        onboardingDismissed,
        dismissOnboarding,
        login,
        registerOwner,
        logout,
        refreshProfile,
        switchOutlet,
        addBranch,
        activeCashier: operator ?? user,
        can: (permission) => hasPermission(operator ?? user, permission),
        staffGateRequired: !!user && user.role === 'cashier' && hasPinCashiers && !operator,
        selectCashier,
        switchCashier,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider');
  }
  return context;
};
