import React, { createContext, useContext, useState, useEffect } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '../config/supabase';
import { Profile, Outlet } from '../types';

interface AuthContextType {
  user: Profile | null;
  outlet: Outlet | null;
  session: Session | null;
  loading: boolean;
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
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<Profile | null>(null);
  const [outlet, setOutlet] = useState<Outlet | null>(null);
  const [loading, setLoading] = useState(true);

  // Fungsi untuk memuat ulang data profil & outlet terbaru
  const refreshProfile = async () => {
    try {
      const { data: { session: currentSession } } = await supabase.auth.getSession();
      if (currentSession?.user) {
        // Ambil data profil dari tabel public.profiles
        const { data: profileData, error: profileErr } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', currentSession.user.id)
          .single();

        if (profileErr) {
          console.error('Error fetching profile:', profileErr);
          setUser(null);
          setOutlet(null);
          return;
        }

        setUser(profileData as Profile);

        // Jika profil memiliki outlet_id, ambil data outlet
        if (profileData.outlet_id) {
          const { data: outletData, error: outletErr } = await supabase
            .from('outlets')
            .select('*')
            .eq('id', profileData.outlet_id)
            .single();

          if (!outletErr) {
            setOutlet(outletData as Outlet);
          }
        } else {
          setOutlet(null);
        }
      } else {
        setUser(null);
        setOutlet(null);
      }
    } catch (err) {
      console.error('Error refreshing auth profile:', err);
    }
  };

  useEffect(() => {
    // 1. Dapatkan sesi pertama kali
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) {
        refreshProfile().finally(() => setLoading(false));
      } else {
        setLoading(false);
      }
    });

    // 2. Berlangganan perubahan status autentikasi
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (_event, session) => {
      setSession(session);
      if (session) {
        setLoading(true);
        await refreshProfile();
        setLoading(false);
      } else {
        setUser(null);
        setOutlet(null);
        setLoading(false);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  // Login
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

  // Registrasi Owner dan Outlet Baru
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
      // Langkah 1: Sign up user di Supabase Auth
      // Kita kirimkan metadata nama dan role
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

      // Langkah 2: Buat Outlet baru
      const { data: outletData, error: outletErr } = await supabase
        .from('outlets')
        .insert({
          name: outletName,
          phone: outletPhone,
          address: outletAddress,
        })
        .select()
        .single();

      if (outletErr) {
        // Hapus user jika pembuatan outlet gagal agar konsisten (opsional)
        // Catatan: Di Supabase, kita tidak bisa dengan mudah menghapus auth.users secara instan dari client anonim.
        return { error: `Outlet gagal dibuat: ${outletErr.message}` };
      }

      // Langkah 3: Update profil owner untuk menautkan outlet_id & phone number
      // Catatan: Karena trigger handlenewuser telah berjalan, baris profil sudah ada.
      const { error: profileUpdateErr } = await supabase
        .from('profiles')
        .update({
          outlet_id: outletData.id,
          phone: ownerPhone,
        })
        .eq('id', authData.user.id);

      if (profileUpdateErr) {
        return { error: `Profil gagal diperbarui dengan outlet: ${profileUpdateErr.message}` };
      }

      // Berhasil
      await refreshProfile();
      return { error: null };
    } catch (err: any) {
      return { error: err.message || 'Terjadi kesalahan sistem saat registrasi.' };
    }
  };

  // Logout
  const logout = async () => {
    setLoading(true);
    await supabase.auth.signOut();
    setUser(null);
    setOutlet(null);
    setLoading(false);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        outlet,
        session,
        loading,
        login,
        registerOwner,
        logout,
        refreshProfile,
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
