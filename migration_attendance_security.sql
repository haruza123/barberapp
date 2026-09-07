-- Migration: Add GPS + Photo + WiFi verification to attendance system
-- Run this in Supabase SQL Editor

-- 1. Add location/WiFi config to outlets table
ALTER TABLE public.outlets
  ADD COLUMN IF NOT EXISTS latitude numeric,
  ADD COLUMN IF NOT EXISTS longitude numeric,
  ADD COLUMN IF NOT EXISTS geofence_radius_m integer DEFAULT 100,
  ADD COLUMN IF NOT EXISTS wifi_ssid text,
  ADD COLUMN IF NOT EXISTS qris_data text;

-- 2. Add verification columns to attendance table
ALTER TABLE public.attendance
  ADD COLUMN IF NOT EXISTS check_in_photo text,
  ADD COLUMN IF NOT EXISTS check_in_latitude numeric,
  ADD COLUMN IF NOT EXISTS check_in_longitude numeric,
  ADD COLUMN IF NOT EXISTS check_in_wifi text,
  ADD COLUMN IF NOT EXISTS check_out_photo text,
  ADD COLUMN IF NOT EXISTS check_out_latitude numeric,
  ADD COLUMN IF NOT EXISTS check_out_longitude numeric,
  ADD COLUMN IF NOT EXISTS check_out_wifi text;

-- 3. Example: Set your outlet's location (update with real coordinates)
-- UPDATE public.outlets
--   SET latitude = -6.200000,
--       longitude = 106.816666,
--       geofence_radius_m = 100,
--       wifi_ssid = 'BarberShop-WiFi'
--   WHERE id = 'YOUR_OUTLET_ID';
