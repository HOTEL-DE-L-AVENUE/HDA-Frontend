import api from '../lib/api';
import type {
  BarTable,
  BarCashier,
  BarSession,
  BarProduct,
  BarStockItem,
  BarPaymentMethod,
  BarPaymentAllocation,
  BarOrderPayment,
  ProductHistoryItem,
  BarEquipment,
} from '../types/bar.type';
import type { MonthlyProductSalesItem } from '../types/monthlySales';

export const BAR_HISTORY_EXCLUSIONS_CHANGED_EVENT = 'bar-history-exclusions-changed';

export const getBarApiBase = () => {
  const route = typeof window === 'undefined' ? '' : window.location.pathname.split('/')[1]?.toLowerCase();
  return route === 'vip' ? '/api/vip' : '/api/bar';
};
export const getBarBusinessModule = () => getBarApiBase() === '/api/vip' ? 'vip' : 'bar';

const notifyBarHistoryExclusionsChanged = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(BAR_HISTORY_EXCLUSIONS_CHANGED_EVENT));
};

async function get<T>(path: string, params?: Record<string, unknown>): Promise<T> {
  const { data } = await api.get<T>(`${getBarApiBase()}${path}`, params ? { params } : undefined);
  return data;
}

async function post<T>(path: string, body?: unknown): Promise<T> {
  const { data } = await api.post<T>(`${getBarApiBase()}${path}`, body);
  return data;
}

async function put<T>(path: string, body?: unknown): Promise<T> {
  const { data } = await api.put<T>(`${getBarApiBase()}${path}`, body);
  return data;
}

async function remove<T>(path: string): Promise<T> {
  const { data } = await api.delete<T>(`${getBarApiBase()}${path}`);
  return data;
}

// ==================== TABLES ====================

export const getBarTables = () => get<BarTable[]>('/tables');
export const getBarTableById = (id: number) => get<BarTable>(`/tables/${id}`);
export const createBarTable = (data: { numero: string; capacite: number }) =>
  post<BarTable>('/tables', data);
export const updateBarTable = (id: number, data: Partial<BarTable>) =>
  put<BarTable>(`/tables/${id}`, data);
export const deleteBarTable = (id: number) => remove<null>(`/tables/${id}`);
export const getBarTablesStats = () => get<{ total_tables: number; capacite_totale: number; libres: number; occupees: number; reservees: number; en_cours: number }>('/tables/stats');

// ==================== CASHIERS ====================

export const getBarCashiers = () => get<BarCashier[]>('/cashiers');
export const getBarCashierById = (id: number) => get<BarCashier>(`/cashiers/${id}`);
export const createBarCashier = (data: { nom: string }) => post<BarCashier>('/cashiers', data);
export const updateBarCashier = (id: number, data: Partial<BarCashier>) =>
  put<BarCashier>(`/cashiers/${id}`, data);
export const deleteBarCashier = (id: number) => remove<null>(`/cashiers/${id}`);

// ==================== SESSIONS ====================

export const openBarSession = (data: { cashier_id: number; user_id: number; fond_initial: number }) =>
  post<{ session_id: number; session: BarSession }>('/sessions/open', data);
export const closeBarSession = (data: { session_id: number; fond_final: number }) =>
  post<null>('/sessions/close', data);
export const getBarSessions = () => get<BarSession[]>('/sessions');
export const getBarSessionById = (id: number) => get<BarSession>(`/sessions/${id}`);
export const getBarOpenSessions = (cashier_id?: number) =>
  get<BarSession[]>('/sessions/open', cashier_id ? { cashier_id } : undefined);
export const getBarSessionStats = () => get<{ total_sessions: number; sessions_ouvertes: number }>('/sessions/stats');
export const getBarCashierStatus = () => get<BarCashier[]>('/cashier-status');

// ==================== PRODUCTS ====================

export const getBarProducts = () => get<BarProduct[]>('/products');
export const getBarProductById = (id: number) => get<BarProduct>(`/products/${id}`);

export const createBarProduct = (data: { 
  nom: string; 
  categorie: string; 
  prix: number; 
  alcool: boolean; 
  quantite: number; 
  seuil_minimum: number; 
  unite: string; 
}) => post<BarProduct>('/products', data);

export const updateBarProduct = (id: number, data: Partial<BarProduct>) =>
  put<BarProduct>(`/products/${id}`, data);
export const archiveBarProduct = (id: number) => post<{ id: number; archived: boolean }>(`/products/${id}/archive`, {});
export const deleteBarProduct = (id: number) => remove<null>(`/products/${id}`);
// ==================== EQUIPMENT ====================

export type BarEquipmentPayload = Omit<BarEquipment, 'id' | 'created_at' | 'updated_at'>;
export const getBarEquipments = () => get<BarEquipment[] | { data?: BarEquipment[] }>('/equipments');
export const createBarEquipment = (data: BarEquipmentPayload) => post<BarEquipment>('/equipments', data);
export const updateBarEquipment = (id: number, data: BarEquipmentPayload) => put<BarEquipment>(`/equipments/${id}`, data);
export const deleteBarEquipment = (id: number) => remove<null>(`/equipments/${id}`);

// ==================== STOCK ====================

export const getBarStock = () => get<BarStockItem[]>('/stock');

export const updateBarStock = (id: number, data: { quantite?: number }) =>
  put<BarStockItem>(`/stock/${id}`, data);

export const addBarTransaction = (data: { session_id?: number; product_id: number; quantite: number; prix_unitaire: number }) =>
  post<{ id: number }>('/transactions', data);

export const getBarLatestTransaction = (productId: number) =>
  get<{ id: number; product_id: number; quantite: number; prix_unitaire: number; montant: number; created_at: string }>(`/transactions/latest?product_id=${productId}`);

type BarTransactionResponse = {
  id: number;
  order_id?: number | null;
  table_id?: number | null;
  table_numero?: string | null;
  client_name?: string;
  creator_nom?: string | null;
  creator_prenom?: string | null;
  moyen_paiement?: BarPaymentMethod;
  product_id: number;
  quantite: number;
  prix_unitaire: number;
  montant: number;
  created_at: string;
  nom: string;
  categorie: string;
};

export const getBarTransactions = async (): Promise<BarTransactionResponse[]> => {
  const response = await get<BarTransactionResponse[] | { data?: BarTransactionResponse[] }>('/transactions');
  const transactions = Array.isArray(response) ? response : response.data;
  if (!Array.isArray(transactions)) {
    throw new Error('La réponse des transactions Bar est invalide.');
  }
  return transactions;
};

type BarOrderItemResponse = {
  id?: number;
  product_id?: number;
  source_product_id?: number;
  source_module?: 'BAR' | 'RESTAURANT';
  nom: string;
  product_nom?: string;
  quantite: number;
  prix: number;
  unite_consommation?: string | null;
  prix_catalogue?: number | null;
  remise_pourcentage?: number;
  categorie?: string | null;
  ready_at?: string | null;
  ready_by_nom?: string | null;
  ready_by_prenom?: string | null;
  served_at?: string | null;
  served_by_nom?: string | null;
  served_by_prenom?: string | null;
};
type BarActiveOrderItemResponse = Omit<BarOrderItemResponse, 'nom' | 'prix' | 'product_nom'> & {
  nom?: string;
  prix?: number;
  product_nom: string;
};
type BarOrderResponse = { id: number; client: string; table: number; nombre_personnes?: number; moyen_paiement?: BarPaymentMethod; observation?: string; statut: string; total: number; remise_globale_pourcentage?: number; montant_paye?: number; solde_restant?: number; payments?: BarOrderPayment[]; created_by?: number | null; creator_nom?: string | null; creator_prenom?: string | null; creator_role?: string | null; created_at?: string; started_at?: string | null; started_by_nom?: string | null; started_by_prenom?: string | null; paid_at?: string | null; paid_by_nom?: string | null; paid_by_prenom?: string | null; cloture_at?: string; hotel_reservation_id?: number | null; room_id?: number | null; room_numero?: string | null; room_guest_name?: string | null; room_account_paid?: boolean; items: BarOrderItemResponse[] };
export type BarOrderStatus = 'EN_ATTENTE' | 'EN_PREPARATION' | 'PRETE' | 'SERVIE' | 'ENCAISSEE' | 'ANNULEE';

export const getBarOrders = async () => {
  const response = await get<BarOrderResponse[] | { data?: BarOrderResponse[] }>('/orders');
  return Array.isArray(response) ? response : response.data ?? [];
};
export type BarActiveTableOrder = {
  id: number;
  table_id: number;
  statut: string;
  remise_globale_pourcentage?: number;
  created_by: number | null;
  creator_nom: string | null;
  creator_prenom: string | null;
  creator_role?: string | null;
  can_add: boolean;
  details_available: boolean;
  client?: string | null;
  nombre_personnes?: number;
  moyen_paiement?: BarPaymentMethod;
  observation?: string;
  created_at?: string;
  montant_total?: number;
  montant_paye?: number;
  solde_restant?: number;
  payments?: BarOrderPayment[];
  hotel_reservation_id?: number | null;
  room_id?: number | null;
  room_numero?: string | null;
  room_guest_name?: string | null;
  room_account_paid?: boolean;
  items?: BarActiveOrderItemResponse[];
};
export const getBarActiveOrderByTable = async (tableId: number): Promise<BarActiveTableOrder | null> => {
  const response = await get<BarActiveTableOrder | null | { data?: BarActiveTableOrder | null }>(`/orders/active-by-table/${tableId}`);
  if (response && typeof response === 'object' && 'data' in response) return response.data ?? null;
  return response as BarActiveTableOrder | null;
};
export const getBarHistory = async (includeClosed = false) => {
  const response = await get<BarOrderResponse[] | { data?: BarOrderResponse[] }>('/history', { includeClosed });
  return Array.isArray(response) ? response : response.data ?? [];
};
export const getBarHistoryExclusions = async (): Promise<Array<{ entry_type: string; entry_key: string }>> => {
  const response = await get<Array<{ entry_type: string; entry_key: string }> | { data?: Array<{ entry_type: string; entry_key: string }> }>('/history/exclusions');
  return Array.isArray(response) ? response : response.data ?? [];
};
export const hideBarHistoryEntry = async (entry_type: 'cash_order' | 'room_charge', entry_key: string) => {
  const response = await api.delete(`${getBarApiBase()}/history/exclusions`, { data: { entry_type, entry_key } });
  notifyBarHistoryExclusionsChanged();
  return response;
};
export type BarDailyReport = {
  id: number;
  reportDate: string;
  personnel: Record<string, string>;
  manual: Record<string, string>;
  metrics: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
};
export const getBarDailyReport = async (date: string): Promise<BarDailyReport | null> => {
  const response = await get<BarDailyReport | null | { data?: BarDailyReport | null }>(`/reports/${date}`);
  if (response && typeof response === 'object' && 'data' in response) return response.data ?? null;
  return response as BarDailyReport | null;
};
export const getActiveBarReport = async (): Promise<Pick<BarDailyReport, 'personnel' | 'manual'> | null> => {
  const response = await get<Pick<BarDailyReport, 'personnel' | 'manual'> | null | { data?: Pick<BarDailyReport, 'personnel' | 'manual'> | null }>('/reports/current');
  if (response && typeof response === 'object' && 'data' in response) return response.data ?? null;
  return response as Pick<BarDailyReport, 'personnel' | 'manual'> | null;
};
export const saveBarDailyReport = async (data: Omit<BarDailyReport, 'id' | 'createdAt' | 'updatedAt'>) => {
  const response = await post<BarDailyReport | { data?: BarDailyReport }>('/reports', data);
  return response && typeof response === 'object' && 'data' in response ? response.data : response;
};
export const createBarOrder = (data: { client: string; table: number; nombre_personnes: number; moyen_paiement: BarPaymentMethod; observation?: string; remise_globale_pourcentage?: number; items: Array<{ product_id?: number; source_module?: 'BAR' | 'RESTAURANT'; nom: string; quantite: number; prix: number; prix_unitaire?: number }>; hotel_reservation_id?: number | null; room_id?: number | null; room_guest_name?: string | null; room_account_paid?: boolean }) =>
  post<{ id: number; client: string; table: number; statut: string; total: number; items: BarOrderResponse['items'] }>('/orders', data);
export const appendBarItemsToActiveTable = (
  tableId: number,
  items: Array<{ product_id?: number; source_module?: 'BAR' | 'RESTAURANT'; nom: string; quantite: number; prix: number; prix_unitaire?: number }>
) => post<BarOrderResponse>(`/orders/active-table/${tableId}/items`, { items });
export const updateBarOrder = (id: number, data: { client?: string; table?: number; nombre_personnes: number; moyen_paiement: BarPaymentMethod; observation?: string; remise_globale_pourcentage?: number; items: Array<{ product_id?: number; source_module?: 'BAR' | 'RESTAURANT'; nom: string; quantite: number; prix: number; prix_unitaire?: number }>; hotel_reservation_id?: number | null; room_id?: number | null; room_guest_name?: string | null; room_account_paid?: boolean }) =>
  put<BarOrderResponse>(`/orders/${id}`, data);
export const deleteBarOrder = (id: number) => remove<{ message: string }>('/orders/' + id);
export const deleteBarOrderItem = (orderId: number, itemId: number) =>
  remove<{ orderId: number; itemId: number; total: number }>(`/orders/${orderId}/items/${itemId}`);
export const mergeBarOrders = (source_order_id: number, target_order_id: number) =>
  post<{ source_order_id: number; target_order_id: number; montant_total: number; nombre_personnes: number }>('/orders/merge', { source_order_id, target_order_id });
export const closeAllBarOrders = (order_ids: number[]) => post<{ closed_orders: number; archived: boolean }>('/orders/close-all', { order_ids });
export const updateBarOrderStatus = (id: number, statut: BarOrderStatus, moyen_paiement?: BarPaymentMethod) =>
  put<BarOrderResponse>('/orders/' + id + '/status', { statut, moyen_paiement });
export const updateBarOrderItemStatus = (itemId: number, statut: 'PRETE' | 'SERVIE') =>
  put<{ order_id: number; item_id: number; item_status: string; statut: string }>(`/orders/items/${itemId}/status`, { statut });
export const getBarOrderPayments = async (id: number): Promise<BarOrderPayment[]> => {
  const response = await get<BarOrderPayment[] | { data?: BarOrderPayment[] }>(`/orders/${id}/payments`);
  return Array.isArray(response) ? response : response.data ?? [];
};
export const recordBarOrderPayments = (id: number, payments: BarPaymentAllocation[], discountPercent?: number) =>
  post<{ payment_ids: number[]; montant_encaisse: number; montant_paye: number; solde_restant: number; payee: boolean }>(
    `/orders/${id}/payments`,
    { payments, remise_globale_pourcentage: discountPercent }
  );
export const correctBarOrderPayment = (id: number, paymentId: number, data: { moyen_paiement: BarPaymentMethod; motif: string; credit_person?: string }) =>
  post<{ payment_id: number; reversal_id: number; motif: string }>(`/orders/${id}/payments/${paymentId}/correct`, data);

// ==================== HISTORIQUE PRODUITS ====================

export const getProductHistory = async (params: { dateFrom?: string; dateTo?: string; productName?: string; paymentMethod?: string }): Promise<ProductHistoryItem[]> => {
  const response = await get<ProductHistoryItem[] | { data?: ProductHistoryItem[] }>('/product-history', params);
  // Le backend enveloppe toujours la réponse dans { data: [...] } via `ok(res, ...)`.
  if (Array.isArray(response)) return response;
  if (response && typeof response === 'object' && 'data' in response && Array.isArray(response.data)) {
    return response.data;
  }
  throw new Error("La réponse de l'historique des produits Bar est invalide.");
};

export const deleteProductHistoryEntry = async (data: { product_id: number; date_vente: string }) => {
  const response = await api.delete(`${getBarApiBase()}/product-history`, { data });
  notifyBarHistoryExclusionsChanged();
  return response;
};

export const getMonthlySalesReport = async (year: number): Promise<MonthlyProductSalesItem[]> => {
  const response = await get<MonthlyProductSalesItem[] | { success?: boolean; message?: string; data?: MonthlyProductSalesItem[] }>(`/sales-report/${year}`);
  if (Array.isArray(response)) return response;
  if (response && response.success !== false && Array.isArray(response.data)) return response.data;
  throw new Error(response && 'message' in response ? response.message || 'Impossible de charger le rapport de vente Bar.' : 'Réponse invalide du rapport de vente Bar.');
};

const barService = {
  getBarTables, getBarTableById, createBarTable, updateBarTable, deleteBarTable, getBarTablesStats,
  getBarCashiers, getBarCashierById, createBarCashier, updateBarCashier, deleteBarCashier,
  openBarSession, closeBarSession, getBarSessions, getBarSessionById, getBarOpenSessions, getBarSessionStats, getBarCashierStatus,
  getBarProducts, getBarProductById, createBarProduct, updateBarProduct, deleteBarProduct,
  getBarEquipments, createBarEquipment, updateBarEquipment, deleteBarEquipment,
  getBarStock, updateBarStock, addBarTransaction, getBarLatestTransaction, getBarTransactions,
  getBarOrders, getBarActiveOrderByTable, getBarHistory, getBarHistoryExclusions, getBarDailyReport, getActiveBarReport, saveBarDailyReport,
  createBarOrder, appendBarItemsToActiveTable, updateBarOrder, deleteBarOrder, deleteBarOrderItem, mergeBarOrders, closeAllBarOrders, updateBarOrderStatus, updateBarOrderItemStatus,
  getBarOrderPayments, recordBarOrderPayments, correctBarOrderPayment,
  getProductHistory, deleteProductHistoryEntry, getMonthlySalesReport,
};

export default barService;
