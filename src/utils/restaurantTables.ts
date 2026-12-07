import type { TableRestaurant } from '../components/Restaurant/types';

export const isVipRestaurantTable = (numero: string | number | null | undefined) =>
  /^T?VIP/i.test(String(numero ?? '').trim());

export const normalizeVipTableLabel = (numero: string | number | null | undefined) => {
  const value = String(numero ?? '').trim();
  if (!isVipRestaurantTable(value)) return value;
  const normalized = value.toUpperCase();
  return normalized.startsWith('T') ? normalized : `T${normalized}`;
};

export const getRestaurantTableLabel = (numero: string | number | null | undefined) => {
  const normalized = String(numero ?? '').trim().toUpperCase();
  if (!normalized) return '—';
  return normalized.startsWith('T') ? normalized : `T${normalized}`;
};

export const compareRestaurantTables = (first: TableRestaurant, second: TableRestaurant) => {
  const vipOrder = Number(isVipRestaurantTable(first.numero)) - Number(isVipRestaurantTable(second.numero));
  if (vipOrder !== 0) return vipOrder;
  return getRestaurantTableLabel(first.numero).localeCompare(
    getRestaurantTableLabel(second.numero),
    'fr',
    { numeric: true, sensitivity: 'base' }
  );
};
