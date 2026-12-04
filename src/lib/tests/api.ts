import { api } from '@/lib/api';
import type {
  Address,
  BookingReport,
  CatalogCategory,
  CatalogItem,
  ReportDetail,
  Slot,
  TestBooking,
} from './types';

export const catalogApi = {
  products: async (params?: {
    type?: string;
    search?: string;
    category?: string;
    zipcode?: string;
    page?: number;
    limit?: number;
  }): Promise<{ products: CatalogItem[]; totalCount: number; page: number; limit: number; totalPages: number }> => {
    const { data } = await api.get('/api/catalog/products', { params });
    return data;
  },

  featured: async (params?: { type?: string; limit?: number }): Promise<{ products: CatalogItem[] }> => {
    const { data } = await api.get('/api/catalog/featured', { params });
    return data;
  },

  detail: async (code: string): Promise<CatalogItem> => {
    const { data } = await api.get(`/api/catalog/products/${code}`);
    return data;
  },

  parameters: async (dealType: string, dealTypeId: string | number): Promise<any> => {
    const { data } = await api.get(`/api/catalog/product-details/${dealType}/${dealTypeId}`);
    return data;
  },

  categories: async (): Promise<CatalogCategory[]> => {
    const { data } = await api.get('/api/catalog/categories');
    return data;
  },
};

export const locationApi = {
  serviceability: async (params: { lat?: number | string; long?: number | string; zipcode: string }): Promise<any> => {
    const { data } = await api.get('/api/location/serviceability', { params });
    return data;
  },

  geocode: async (pincode: string): Promise<{ lat: string; long: string; city: string; state: string }> => {
    const { data } = await api.get('/api/location/geocode', { params: { pincode } });
    return data;
  },
};

export const addressesApi = {
  list: async (): Promise<Address[]> => {
    const { data } = await api.get('/api/profile/addresses');
    return data;
  },

  add: async (params: {
    line1: string;
    city: string;
    pincode: string;
    lat?: string;
    long?: string;
  }): Promise<Address> => {
    const { data } = await api.post('/api/profile/addresses', params);
    return data;
  },

  update: async (
    id: string,
    params: { line1: string; city: string; pincode: string; lat?: string; long?: string },
  ): Promise<Address> => {
    const { data } = await api.put(`/api/profile/addresses/${id}`, params);
    return data;
  },

  delete: async (id: string): Promise<{ success: boolean }> => {
    const { data } = await api.delete(`/api/profile/addresses/${id}`);
    return data;
  },

  patchCoords: async (id: string, lat: string | number, long: string | number): Promise<void> => {
    await api.patch(`/api/profile/addresses/${id}/coords`, { lat: String(lat), long: String(long) });
  },
};

export const bookingsApi = {
  list: async (): Promise<TestBooking[]> => {
    const { data } = await api.get('/api/bookings');
    return data;
  },

  status: async (id: string): Promise<TestBooking> => {
    const { data } = await api.get(`/api/bookings/${id}/status`);
    return data;
  },

  cancel: async (id: string, remarks: string): Promise<{ success: boolean; message: string }> => {
    const { data } = await api.post(`/api/bookings/${id}/cancel`, { remarks });
    return data;
  },

  reschedulableSlots: async (id: string, date: string): Promise<{ slots: Slot[] }> => {
    const { data } = await api.get(`/api/bookings/${id}/reschedulable-slots`, { params: { date } });
    return data;
  },

  reschedule: async (
    id: string,
    params: { slot_id: string; slotDate: string; slotTime: string; reschedule_reason: string },
  ): Promise<{ success: boolean; newBookingId: string }> => {
    const { data } = await api.post(`/api/bookings/${id}/reschedule`, params);
    return data;
  },

  phleboContact: async (id: string): Promise<{ name?: string; phone?: string; trackingUrl?: string }> => {
    const { data } = await api.get(`/api/bookings/${id}/phlebo-contact`);
    return data;
  },
};

export const reportsApi = {
  forBooking: async (bookingId: string): Promise<BookingReport[]> => {
    const { data } = await api.get(`/api/reports/booking/${bookingId}`);
    return data;
  },

  downloadUrl: (reportId: string): string => {
    return `${process.env.EXPO_PUBLIC_API_URL || ''}/api/reports/${reportId}/download`;
  },

  detail: async (reportId: string): Promise<ReportDetail> => {
    const { data } = await api.get(`/api/reports/${reportId}`, { timeout: 10_000 });
    return data;
  },

  /** A link that opens the PDF without sign-in headers, for the in-app browser and downloads. */
  publicUrl: (viewToken: string): string => {
    return `${process.env.EXPO_PUBLIC_API_URL || ''}/api/reports/public/${viewToken}`;
  },
};

export const invoicesApi = {
  /** Needs the Authorization header, so a browser cannot open it; the app uses `publicUrl(link(...))`. */
  downloadUrl: (bookingId: string): string => {
    return `${process.env.EXPO_PUBLIC_API_URL || ''}/api/invoices/booking/${bookingId}/download`;
  },

  /** A signed, expiring token for the confirmed booking's invoice. 400 until the booking is paid. */
  link: async (bookingId: string): Promise<{ token: string; expiresInHours: number }> => {
    const { data } = await api.get(`/api/invoices/booking/${bookingId}/link`, { timeout: 10_000 });
    return data;
  },

  publicUrl: (token: string): string => {
    return `${process.env.EXPO_PUBLIC_API_URL || ''}/api/invoices/public/${token}`;
  },
};
