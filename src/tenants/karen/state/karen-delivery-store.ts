import { create } from 'zustand';
import { karenDeliveryApi } from '../api/karen-delivery-api';
import type { RawDeliveryData, RawDeliveryResponse, RawDeliveryTruck } from '../api/karen-delivery-api';
import { mapAxiosError } from '@/src/core/api/client';
import { storage, StorageKeys } from '@/src/core/storage';
import { tomorrowISO } from '@/src/core/date';

export type DeliveryCustomer = {
  customer: string;
  customerName: string;
  planned: number;
  dispatched: number;
  delivered: number;
};

export type DeliveryPoint = {
  deliveryPoint: string;
  planned: number;
  dispatched: number;
  delivered: number;
  customers: DeliveryCustomer[];
};

export type DeliveryTruck = {
  vehicle: string;
  loadingPlan: string;
  dispatched: boolean;
  sealNumber: string;
  planned: number;
  dispatchedBoxes: number;
  delivered: number;
  points: DeliveryPoint[];
};

export type DeliveryOutcome = { kind: 'success'; message: string } | { kind: 'error'; message: string };

function mapTrucks(rows: RawDeliveryTruck[] | undefined): DeliveryTruck[] {
  return (rows ?? [])
    .map((t) => ({
      vehicle: (t.vehicle ?? '').toString(),
      loadingPlan: (t.loading_plan ?? '').toString(),
      dispatched: !!t.dispatched,
      sealNumber: (t.seal_number ?? '').toString(),
      planned: Number(t.planned_boxes ?? 0),
      dispatchedBoxes: Number(t.dispatched_boxes ?? 0),
      delivered: Number(t.delivered_boxes ?? 0),
      points: (t.points ?? []).map((p) => ({
        deliveryPoint: (p.delivery_point ?? '').toString(),
        planned: Number(p.planned ?? 0),
        dispatched: Number(p.dispatched ?? 0),
        delivered: Number(p.delivered ?? 0),
        customers: (p.customers ?? []).map((c) => ({
          customer: (c.customer ?? '').toString(),
          customerName: (c.customer_name ?? c.customer ?? '').toString(),
          planned: Number(c.planned ?? 0),
          dispatched: Number(c.dispatched ?? 0),
          delivered: Number(c.delivered ?? 0),
        })),
      })),
    }))
    .filter((t) => t.vehicle)
    // Trucks that left first: they are the ones delivering.
    .sort((a, b) => Number(b.dispatched) - Number(a.dispatched));
}

function unwrap(raw: RawDeliveryResponse | undefined) {
  const m = raw?.message;
  if (!m) return undefined;
  if (typeof m === 'string') {
    try {
      return JSON.parse(m) as { status?: string; message?: string; data?: RawDeliveryData };
    } catch {
      return undefined;
    }
  }
  return m;
}

type State = {
  loading: boolean;
  saving: boolean;
  selectedDate: string;
  deliveryDate: string;
  location: string;
  locations: string[];
  trucks: DeliveryTruck[];
  vehicle: string;
  error: string;
  setDate: (date: string) => Promise<void>;
  setLocation: (location: string) => Promise<void>;
  setVehicle: (vehicle: string) => void;
  initLocation: (farm: string) => Promise<void>;
  load: () => Promise<void>;
  /** Delivers the truck's boxes at the delivery point: all its customers', or `customer`'s only. */
  deliver: (deliveryPoint: string, customer?: string) => Promise<DeliveryOutcome>;
  reset: () => void;
};

const EMPTY = { trucks: [] as DeliveryTruck[], vehicle: '', deliveryDate: '', error: '' };

export const useKarenDeliveryStore = create<State>((set, get) => {
  const apply = (data: RawDeliveryData) => {
    const trucks = mapTrucks(data.trucks);
    const vehicle = trucks.some((t) => t.vehicle === get().vehicle)
      ? get().vehicle
      : (data.vehicle ?? '').toString() || trucks[0]?.vehicle || '';
    set({
      trucks,
      vehicle,
      deliveryDate: (data.delivery_date ?? '').toString(),
      ...(Array.isArray(data.locations) && data.locations.length ? { locations: data.locations } : {}),
      error: '',
    });
  };

  return {
    loading: false,
    saving: false,
    selectedDate: tomorrowISO(),
    deliveryDate: '',
    location: '',
    locations: ['Ravine', 'Karen'],
    trucks: [],
    vehicle: '',
    error: '',

    setDate: async (date) => {
      set({ selectedDate: date, ...EMPTY });
      await get().load();
    },

    setLocation: async (location) => {
      if (location === get().location) return;
      storage.set(StorageKeys.deliveryLocation, location).catch(() => {});
      set({ location, ...EMPTY });
      await get().load();
    },

    setVehicle: (vehicle) => set({ vehicle }),

    initLocation: async (farm) => {
      // A configured station sees its own location's trucks only.
      if (farm) {
        await get().setLocation(farm === 'Karen' ? 'Karen' : 'Ravine');
        return;
      }
      if (get().location) return;
      let saved: string | null = null;
      try {
        saved = await storage.get(StorageKeys.deliveryLocation);
      } catch {
        saved = null;
      }
      await get().setLocation(saved && get().locations.includes(saved) ? saved : 'Ravine');
    },

    load: async () => {
      const { selectedDate, location } = get();
      if (!location) return;
      set({ loading: true });
      try {
        const raw = await karenDeliveryApi.fetchDelivery(selectedDate, location, get().vehicle || undefined);
        // A reply for a date or location since switched off is dropped.
        if (get().selectedDate !== selectedDate || get().location !== location) return;
        const msg = unwrap(raw);
        if (msg?.status === 'error') {
          set({ loading: false, error: msg.message || 'Could not load deliveries.' });
          return;
        }
        apply(msg?.data ?? {});
        set({ loading: false });
      } catch (err) {
        set({ loading: false, error: mapAxiosError(err).message || 'Could not load deliveries.' });
      }
    },

    deliver: async (deliveryPoint, customer) => {
      const { selectedDate, location, vehicle } = get();
      set({ saving: true });
      try {
        const raw = await karenDeliveryApi.confirmDelivery(selectedDate, location, vehicle, deliveryPoint, customer);
        const msg = unwrap(raw);
        if (msg?.status !== 'success') {
          set({ saving: false });
          return { kind: 'error', message: msg?.message || 'Could not confirm delivery.' };
        }
        apply(msg.data ?? {});
        set({ saving: false });
        return { kind: 'success', message: msg.message || 'Delivered.' };
      } catch (err) {
        set({ saving: false });
        return { kind: 'error', message: mapAxiosError(err).message || 'Could not confirm delivery.' };
      }
    },

    reset: () => set({ loading: false, saving: false, selectedDate: tomorrowISO(), location: '', ...EMPTY }),
  };
});
