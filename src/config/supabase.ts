import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

// Mengambil variabel lingkungan yang didukung bawaan oleh Expo (harus berawalan EXPO_PUBLIC_)
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

if (__DEV__ && (!supabaseUrl || !supabaseAnonKey)) {
  console.warn(
    'Peringatan: EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY belum dikonfigurasi.'
  );
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

export const supabaseDetached = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storageKey: 'sb_detached_key',
    autoRefreshToken: false,
    persistSession: false,
  },
});
