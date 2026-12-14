// ─── Real-Time Customer Facing Display (CFD) Synchronization Service ───
// Uses BroadcastChannel for 0ms same-origin multi-window communication,
// with localStorage fallback for complete browser and desktop compatibility.

export interface CFDItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
  type?: 'service' | 'product';
  employeeName?: string | null;
}

export type CFDStatus = 'idle' | 'ordering' | 'payment_pending' | 'success';

export interface CFDState {
  status: CFDStatus;
  outletId?: string;
  outletName: string;
  cashierName: string;
  items: CFDItem[];
  subtotal: number;
  discountValue: number;
  discountType: 'percent' | 'nominal';
  discountAmount: number;
  total: number;
  payMethod: 'cash' | 'qris' | 'transfer' | 'card';
  cashReceived: number;
  change: number;
  customerName?: string;
  timestamp: number;
}

const CHANNEL_NAME = 'barberease_cfd_sync';
const STORAGE_KEY = '@barberease_cfd_state';

class CFDService {
  private channel: BroadcastChannel | null = null;
  private listeners: ((state: CFDState) => void)[] = [];

  constructor() {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
        this.channel.onmessage = (event) => {
          if (event.data) {
            this.notify(event.data);
          }
        };
      } catch {
        this.channel = null;
      }
    }

    // Storage event fallback for older windows or cross-tab
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('storage', (e) => {
        if (e.key === STORAGE_KEY && e.newValue) {
          try {
            const parsed = JSON.parse(e.newValue);
            this.notify(parsed);
          } catch {
            // ignore
          }
        }
      });
    }
  }

  public broadcast(state: Partial<CFDState>) {
    const fullState: CFDState = {
      status: state.status || 'idle',
      outletId: state.outletId,
      outletName: state.outletName || 'BarberEase',
      cashierName: state.cashierName || 'Kasir',
      items: state.items || [],
      subtotal: state.subtotal || 0,
      discountValue: state.discountValue || 0,
      discountType: state.discountType || 'percent',
      discountAmount: state.discountAmount || 0,
      total: state.total || 0,
      payMethod: state.payMethod || 'cash',
      cashReceived: state.cashReceived || 0,
      change: state.change || 0,
      customerName: state.customerName,
      timestamp: Date.now(),
    };

    if (this.channel) {
      try {
        this.channel.postMessage(fullState);
      } catch {
        // channel error
      }
    }

    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fullState));
      } catch {
        // storage full
      }
    }

    this.notify(fullState);
  }

  public getLatestState(): CFDState {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) return JSON.parse(raw);
      } catch {
        // fallback
      }
    }
    return {
      status: 'idle',
      outletName: 'BarberEase',
      cashierName: 'Kasir',
      items: [],
      subtotal: 0,
      discountValue: 0,
      discountType: 'percent',
      discountAmount: 0,
      total: 0,
      payMethod: 'cash',
      cashReceived: 0,
      change: 0,
      timestamp: Date.now(),
    };
  }

  public subscribe(cb: (state: CFDState) => void): () => void {
    this.listeners.push(cb);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  private notify(state: CFDState) {
    this.listeners.forEach((l) => l(state));
  }

  public openDisplayWindow() {
    if (typeof window !== 'undefined') {
      const url = window.location.origin + '/cfd';
      const features = 'width=1100,height=750,menubar=no,toolbar=no,location=no,status=no';
      const win = window.open(url, 'BarberEaseCustomerDisplay', features);
      if (win) {
        win.focus();
      }
    }
  }
}

export const cfdService = new CFDService();
