import { requireOptionalNativeModule } from 'expo';

export interface PairedPrinter {
  address: string;
  name: string;
}

interface ThermalPrinterNative {
  isBluetoothEnabled(): Promise<boolean>;
  getPairedDevices(): Promise<PairedPrinter[]>;
  /** Mengirim data ESC/POS (base64) ke printer dengan alamat MAC tersebut. */
  print(address: string, base64Data: string): Promise<void>;
}

// null di web, iOS, dan APK lama yang dibangun sebelum modul ini ada.
export default requireOptionalNativeModule<ThermalPrinterNative>('ThermalPrinter');
