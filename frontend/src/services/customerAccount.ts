import { apiRequest } from '../config/api';
import { CustomerApiError } from './customerCatalog';

type RecordData = Record<string, unknown>;

export interface CustomerProfile {
  id: string;
  username: string;
  email: string;
  fullName: string;
  phone: string;
  isActive: boolean;
  roles: string[];
  createdAt: string;
}

export interface CustomerAddress {
  id: string;
  recipientName: string;
  recipientPhone: string;
  addressLine: string;
  ward: string;
  district: string;
  city: string;
  isDefault: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CustomerAddressPayload {
  recipientName: string;
  recipientPhone: string;
  addressLine: string;
  ward: string;
  district: string;
  city: string;
  isDefault: boolean;
}

function asRecord(value: unknown): RecordData {
  return value && typeof value === 'object' ? (value as RecordData) : {};
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function readAddressArray(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  const record = asRecord(payload);
  for (const key of ['items', 'addresses', 'results', 'data']) {
    if (Array.isArray(record[key])) {
      return record[key] as unknown[];
    }
  }
  return [];
}

function unwrapObject(payload: unknown, keys: string[]): RecordData {
  const record = asRecord(payload);
  for (const key of keys) {
    const candidate = record[key];
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      return candidate as RecordData;
    }
  }
  return record;
}

export function isUnauthorizedError(error: unknown): boolean {
  return error instanceof CustomerApiError && error.status === 401;
}

export function isAddressNotFoundError(error: unknown): boolean {
  return (
    error instanceof CustomerApiError &&
    (error.status === 404 || error.code === 'ADDRESS_NOT_FOUND')
  );
}

export const ADDRESS_PHONE_REGEX = /^(?:0|\+84)[1-9][0-9]{8}$/;

export function validateAddressRecipientPhone(raw: string): string | null {
  const clean = raw.trim();
  if (!clean) {
    return 'Vui lòng nhập số điện thoại người nhận.';
  }
  if (!ADDRESS_PHONE_REGEX.test(clean)) {
    return 'Số điện thoại cần đúng định dạng 0xxxxxxxxx (10 số) hoặc +84xxxxxxxxx (VD: 0901234567).';
  }
  return null;
}

export function validateVietnamesePhone(
  raw: string,
  required: boolean
): string | null {
  const clean = raw.trim();
  if (!clean) {
    return required ? 'Vui lòng nhập số điện thoại.' : null;
  }
  if (clean.length > 20) {
    return 'Số điện thoại tối đa 20 ký tự.';
  }
  if (!/^[0-9+\-().\s]+$/.test(clean)) {
    return 'Số điện thoại chứa ký tự không hợp lệ.';
  }
  const digits = clean.replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) {
    return 'Số điện thoại cần có từ 9 đến 15 chữ số.';
  }
  return null;
}

export function validateCustomerProfileInput(input: {
  fullName: string;
  phone: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  const cleanName = input.fullName.trim();

  if (!cleanName) {
    errors.fullName = 'Vui lòng nhập họ và tên.';
  } else if (cleanName.length < 2) {
    errors.fullName = 'Họ và tên cần có ít nhất 2 ký tự.';
  } else if (cleanName.length > 100) {
    errors.fullName = 'Họ và tên tối đa 100 ký tự.';
  }

  const phoneErr = validateVietnamesePhone(input.phone, false);
  if (phoneErr) {
    errors.phone = phoneErr;
  }

  return errors;
}

export function validateCustomerAddress(
  payload: CustomerAddressPayload
): Record<string, string> {
  const errors: Record<string, string> = {};
  const recipientName = payload.recipientName.trim();
  const addressLine = payload.addressLine.trim();
  const ward = payload.ward.trim();
  const district = payload.district.trim();
  const city = payload.city.trim();

  if (!recipientName) {
    errors.recipientName = 'Vui lòng nhập tên người nhận.';
  } else if (recipientName.length < 2) {
    errors.recipientName = 'Tên người nhận cần có ít nhất 2 ký tự.';
  } else if (recipientName.length > 100) {
    errors.recipientName = 'Tên người nhận tối đa 100 ký tự.';
  }

  const phoneErr = validateAddressRecipientPhone(payload.recipientPhone);
  if (phoneErr) {
    errors.recipientPhone = phoneErr;
  }

  if (!city) {
    errors.city = 'Vui lòng nhập tỉnh / thành phố.';
  } else if (city.length < 2) {
    errors.city = 'Tỉnh / thành phố cần có ít nhất 2 ký tự.';
  } else if (city.length > 100) {
    errors.city = 'Tỉnh / thành phố tối đa 100 ký tự.';
  }

  if (district.length > 100) {
    errors.district = 'Quận / huyện tối đa 100 ký tự.';
  }

  if (ward.length > 100) {
    errors.ward = 'Phường / xã tối đa 100 ký tự.';
  }

  if (!addressLine) {
    errors.addressLine = 'Vui lòng nhập địa chỉ cụ thể (số nhà, tên đường).';
  } else if (addressLine.length < 3) {
    errors.addressLine = 'Địa chỉ cụ thể cần có ít nhất 3 ký tự.';
  } else if (addressLine.length > 500) {
    errors.addressLine = 'Địa chỉ cụ thể tối đa 500 ký tự.';
  }

  return errors;
}

export function formatFullAddress(address: Pick<CustomerAddress, 'addressLine' | 'ward' | 'district' | 'city'>): string {
  return [address.addressLine, address.ward, address.district, address.city]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ');
}

function normalizeCustomerProfile(payload: unknown): CustomerProfile {
  const row = unwrapObject(payload, ['user', 'profile', 'data']);
  const rolesRaw = Array.isArray(row.roles) ? row.roles : [];
  return {
    id: String(row.user_id ?? row.id ?? ''),
    username: asText(row.username),
    email: asText(row.email),
    fullName: asText(row.full_name ?? row.fullName) || asText(row.username),
    phone: asText(row.phone),
    isActive: row.is_active !== false,
    roles: rolesRaw.map((role) => String(role)).filter(Boolean),
    createdAt: asText(row.created_at ?? row.createdAt),
  };
}

function normalizeCustomerAddress(payload: unknown): CustomerAddress | null {
  const row = unwrapObject(payload, ['address', 'data']);
  const id = row.address_id ?? row.id;
  if (id === undefined || id === null || id === '') return null;

  return {
    id: String(id),
    recipientName: asText(row.recipient_name ?? row.recipientName),
    recipientPhone: asText(row.recipient_phone ?? row.recipientPhone),
    addressLine: asText(row.address_line ?? row.addressLine),
    ward: asText(row.ward),
    district: asText(row.district),
    city: asText(row.city),
    isDefault: Boolean(row.is_default ?? row.isDefault),
    createdAt: asText(row.created_at ?? row.createdAt) || undefined,
    updatedAt: asText(row.updated_at ?? row.updatedAt) || undefined,
  };
}

function toBackendAddressBody(payload: CustomerAddressPayload) {
  return {
    recipient_name: payload.recipientName.trim(),
    recipient_phone: payload.recipientPhone.trim(),
    address_line: payload.addressLine.trim(),
    ward: payload.ward.trim() || null,
    district: payload.district.trim() || null,
    city: payload.city.trim(),
    is_default: Boolean(payload.isDefault),
  };
}

export async function fetchCustomerProfile(): Promise<CustomerProfile> {
  const response = await apiRequest<unknown>(
    '/auth/me',
    { cache: 'no-store' },
    true
  );

  if (!response.ok) {
    throw new CustomerApiError(
      response.status,
      response.error.code,
      response.error.message
    );
  }

  return normalizeCustomerProfile(response.data);
}

export async function updateCustomerProfile(payload: {
  fullName: string;
  phone: string | null;
}): Promise<CustomerProfile> {
  const response = await apiRequest<unknown>(
    '/auth/me',
    {
      method: 'PUT',
      cache: 'no-store',
      body: JSON.stringify({
        full_name: payload.fullName.trim(),
        phone:
          payload.phone && payload.phone.trim() ? payload.phone.trim() : null,
      }),
    },
    true
  );

  if (!response.ok) {
    throw new CustomerApiError(
      response.status,
      response.error.code,
      response.error.message
    );
  }

  return normalizeCustomerProfile(response.data);
}

export const CUSTOMER_ADDRESS_DEFAULT_PAGE_SIZE = 20;

export interface CustomerAddressPage {
  items: CustomerAddress[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface FetchCustomerAddressesParams {
  page?: number;
  pageSize?: number;
}

export async function fetchCustomerAddresses(
  params: FetchCustomerAddressesParams = {}
): Promise<CustomerAddressPage> {
  const safePage =
    typeof params.page === 'number' &&
    Number.isFinite(params.page) &&
    params.page >= 1
      ? Math.floor(params.page)
      : 1;
  const safePageSize =
    typeof params.pageSize === 'number' && Number.isFinite(params.pageSize)
      ? Math.min(100, Math.max(1, Math.floor(params.pageSize)))
      : CUSTOMER_ADDRESS_DEFAULT_PAGE_SIZE;

  const queryParams = new URLSearchParams({
    page: String(safePage),
    page_size: String(safePageSize),
  });

  const response = await apiRequest<unknown>(
    `/auth/me/addresses?${queryParams.toString()}`,
    { cache: 'no-store' },
    true
  );

  if (!response.ok) {
    throw new CustomerApiError(
      response.status,
      response.error.code,
      response.error.message
    );
  }

  const record = asRecord(response.data);
  const items = readAddressArray(response.data)
    .map(normalizeCustomerAddress)
    .filter((item): item is CustomerAddress => item !== null);

  const rawTotal = Number(record.total);
  const total =
    Number.isFinite(rawTotal) && rawTotal >= 0
      ? Math.floor(rawTotal)
      : items.length;
  const rawPage = Number(record.page);
  const page =
    Number.isFinite(rawPage) && rawPage >= 1
      ? Math.floor(rawPage)
      : safePage;
  const rawPageSize = Number(record.page_size);
  const pageSize =
    Number.isFinite(rawPageSize) && rawPageSize >= 1
      ? Math.floor(rawPageSize)
      : safePageSize;
  const totalPages = total > 0 ? Math.ceil(total / pageSize) : 1;

  return {
    items,
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function createCustomerAddress(
  payload: CustomerAddressPayload
): Promise<CustomerAddress> {
  const response = await apiRequest<unknown>(
    '/auth/me/addresses',
    {
      method: 'POST',
      cache: 'no-store',
      body: JSON.stringify(toBackendAddressBody(payload)),
    },
    true
  );

  if (!response.ok) {
    throw new CustomerApiError(
      response.status,
      response.error.code,
      response.error.message
    );
  }

  const created = normalizeCustomerAddress(response.data);
  if (!created) {
    throw new CustomerApiError(
      500,
      'INVALID_ADDRESS_RESPONSE',
      'Phản hồi địa chỉ từ Backend không hợp lệ.'
    );
  }
  return created;
}

export async function updateCustomerAddress(
  addressId: string,
  payload: CustomerAddressPayload
): Promise<CustomerAddress> {
  const response = await apiRequest<unknown>(
    `/auth/me/addresses/${encodeURIComponent(addressId)}`,
    {
      method: 'PUT',
      cache: 'no-store',
      body: JSON.stringify(toBackendAddressBody(payload)),
    },
    true
  );

  if (!response.ok) {
    throw new CustomerApiError(
      response.status,
      response.error.code,
      response.error.message
    );
  }

  const updated = normalizeCustomerAddress(response.data);
  if (!updated) {
    throw new CustomerApiError(
      500,
      'INVALID_ADDRESS_RESPONSE',
      'Phản hồi cập nhật địa chỉ từ Backend không hợp lệ.'
    );
  }
  return updated;
}

export async function setDefaultCustomerAddress(
  addressId: string
): Promise<CustomerAddress> {
  const response = await apiRequest<unknown>(
    `/auth/me/addresses/${encodeURIComponent(addressId)}`,
    {
      method: 'PUT',
      cache: 'no-store',
      body: JSON.stringify({ is_default: true }),
    },
    true
  );

  if (!response.ok) {
    throw new CustomerApiError(
      response.status,
      response.error.code,
      response.error.message
    );
  }

  const updated = normalizeCustomerAddress(response.data);
  if (!updated) {
    throw new CustomerApiError(
      500,
      'INVALID_ADDRESS_RESPONSE',
      'Phản hồi đặt địa chỉ mặc định từ Backend không hợp lệ.'
    );
  }
  return updated;
}

export async function deleteCustomerAddress(addressId: string): Promise<void> {
  const response = await apiRequest<unknown>(
    `/auth/me/addresses/${encodeURIComponent(addressId)}`,
    {
      method: 'DELETE',
      cache: 'no-store',
    },
    true
  );

  if (!response.ok) {
    throw new CustomerApiError(
      response.status,
      response.error.code,
      response.error.message
    );
  }
}
