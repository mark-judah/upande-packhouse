import { api } from '@/src/core/api/client';

/** One customer at a delivery point: boxes the truck's Loading Plan planned, the boxes it left with and the
 *  boxes confirmed delivered there. */
export type RawDeliveryCustomer = {
  customer?: string;
  customer_name?: string;
  planned?: number;
  dispatched?: number;
  delivered?: number;
};

export type RawDeliveryPoint = {
  delivery_point?: string;
  planned?: number;
  dispatched?: number;
  delivered?: number;
  customers?: RawDeliveryCustomer[];
};

export type RawDeliveryTruck = {
  vehicle?: string;
  loading_plan?: string;
  dispatched?: boolean;
  seal_number?: string;
  planned_boxes?: number;
  dispatched_boxes?: number;
  delivered_boxes?: number;
  points?: RawDeliveryPoint[];
};

export type RawDeliveryData = {
  delivery_date?: string;
  location?: string;
  locations?: string[];
  vehicle?: string;
  trucks?: RawDeliveryTruck[];
};

export type RawDeliveryResponse = {
  message?: { status?: string; message?: string; data?: RawDeliveryData } | string;
};

export const karenDeliveryApi = {
  fetchDelivery(deliveryDate: string, location: string, vehicle?: string): Promise<RawDeliveryResponse> {
    return api<RawDeliveryResponse>({
      method: 'GET',
      url: '/api/method/upande_packhouse.mobile.delivery.fetchDeliveryData',
      params: { delivery_date: deliveryDate, location, ...(vehicle ? { vehicle } : {}) },
    });
  },

  /** Marks the truck's boxes delivered at the delivery point: every customer's there, or `customer`'s only. */
  confirmDelivery(
    deliveryDate: string,
    location: string,
    vehicle: string,
    deliveryPoint: string,
    customer?: string,
  ): Promise<RawDeliveryResponse> {
    return api<RawDeliveryResponse>({
      method: 'POST',
      url: '/api/method/upande_packhouse.mobile.delivery.confirmDelivery',
      data: {
        delivery_date: deliveryDate,
        location,
        vehicle,
        delivery_point: deliveryPoint,
        ...(customer ? { customer } : {}),
      },
    });
  },
};
