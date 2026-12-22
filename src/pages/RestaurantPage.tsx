// src/pages/RestaurantPage.tsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useHDA } from '../context/HDAContext';
import { formatCurrency, formatDate } from '../utils/data';
import { openPrintWindow, printOrderInvoice, printOrderReceipt } from '../utils/thermalPrint';
import { ShoppingCart, Clock, CheckCircle, TrendingUp, AlertTriangle, Trash2, Plus } from 'lucide-react';

// Composants du module Restaurant
import { RestaurantHeader } from '../components/Restaurant/Entete/RestaurantHeader';
import { RestaurantTabs } from '../components/Restaurant/Tabs/RestaurantTabs';
import { CommandesTab } from '../components/Restaurant/Tabs/CommandesTab';
import { MenuTab } from '../components/Restaurant/Tabs/MenuTab';
import { StockTab } from '../components/Restaurant/Tabs/StockTab';
import { CaisseTab } from '../components/Restaurant/Tabs/CaisseTab';
import { HistoryTab } from '../components/Restaurant/Tabs/HistoryTab';
import { InventaireTab } from '../components/Restaurant/Tabs/InventaireTab';
import { RestaurantReports } from '../components/Restaurant/RestaurantReports';
import { MonthlySalesReport } from '../components/Reports/MonthlySalesReport';
import { OrderModal } from '../components/Restaurant/Modals/OrderModal';
import type { RestaurantPaymentAllocation } from '../components/Restaurant/Modals/RestaurantPaymentModal';
import { ProductModal } from '../components/Restaurant/Modals/ProductModal';
import { Button, Modal } from '../components/UI';
import { compareRestaurantTables, getRestaurantTableLabel, isVipRestaurantTable } from '../utils/restaurantTables';

// Services et types
import * as restaurantService from '../services/restaurantService';
import barService from '../services/bar.service';
import alcoholService from '../services/alcohol.service';
import type { BarProduct } from '../types/bar.type';
import type { MonthlySalesProduct } from '../types/monthlySales';
import type {
  TableRestaurant,
  Order,
  Product,
  Category,
  Client,
} from '../components/Restaurant/types';

import AuthService from '../services/authService';
import { clientService } from '../services/client.service';
import { getDefaultTabForRole, isAdmin, isCashier } from '../utils/permissions';
import { onRealtimeChange } from '../services/realtime.service';
import { useSearchParams } from 'react-router-dom';

const RESTAURANT_TABLE_COUNT = 16;
const ACTIVE_RESTAURANT_ORDER_STATUSES = new Set(['EN_ATTENTE', 'EN_COURS', 'PRETE', 'SERVIE']);
const RESTAURANT_ORDER_STATUS_LABELS: Record<string, string> = {
  EN_ATTENTE: 'En attente',
  EN_COURS: 'En cours',
  PRETE: 'Prête',
  SERVIE: 'Servie',
};
const RESTAURANT_STAFF_ROLE_STYLES: Record<string, { label: string; tile: string }> = {
  hotesse: { label: 'Hôtesse', tile: 'border-emerald-600 bg-emerald-500/40 hover:border-emerald-500 hover:bg-emerald-500/50' },
  serveur: { label: 'Serveur', tile: 'border-emerald-600 bg-emerald-500/40 hover:border-emerald-500 hover:bg-emerald-500/50' },
  caisse: { label: 'Caissier', tile: 'border-red-600 bg-red-500/40 hover:border-red-500 hover:bg-red-500/50' },
  caissier: { label: 'Caissier', tile: 'border-red-600 bg-red-500/40 hover:border-red-500 hover:bg-red-500/50' },
  cuisine: { label: 'Cuisine', tile: 'border-orange-600 bg-orange-500/40 hover:border-orange-500 hover:bg-orange-500/50' },
  manager: { label: 'Manager', tile: 'border-amber-600 bg-amber-500/40 hover:border-amber-500 hover:bg-amber-500/50' },
  admin: { label: 'Administrateur', tile: 'border-slate-500 bg-slate-400/40 hover:border-slate-400 hover:bg-slate-400/50' },
};
const DEFAULT_RESTAURANT_STAFF_STYLE = {
  label: 'Personnel',
  tile: 'border-amber-600 bg-amber-500/40 hover:border-amber-500 hover:bg-amber-500/50',
};
interface OccupiedTableOrderDetails {
  tableLabel: string;
  creatorName: string | null;
  clientName?: string | null;
  specialPersonName?: string | null;
  status: string;
  detailsAvailable: boolean;
  createdAt?: string;
  total?: number;
  items?: Array<{
    product_nom: string;
    quantite: number;
    consommation?: string | null;
    cuisson: string | null;
    statut_cuisine: string | null;
  }>;
}

const normalizeTableNumber = (value: string | number) => String(value).trim().toUpperCase().replace(/^TB?\s*/, '');

const buildRestaurantTables = (apiTables: TableRestaurant[] = []): TableRestaurant[] => {
  const standardTables = Array.from({ length: RESTAURANT_TABLE_COUNT }, (_, index) => {
    const tableNumber = index + 1;
    const tableAliases = [`TB${tableNumber}`, `T${tableNumber}`];
    const apiTable = apiTables.find((table) => String(table.numero).trim() === String(tableNumber))
      ?? apiTables.find((table) => tableAliases.includes(String(table.numero).trim().toUpperCase()))
      ?? apiTables.find((table) => Number(normalizeTableNumber(table.numero)) === tableNumber);

    return {
      id: apiTable ? Number(apiTable.id) : -tableNumber,
      numero: String(tableNumber),
      capacite: apiTable?.capacite ?? 4,
      statut: apiTable?.statut ?? 'HORS_SERVICE',
    };
  });
  const standardTableIds = new Set(standardTables.map((table) => table.id));
  const vipTables = apiTables.filter((table) =>
    isVipRestaurantTable(table.numero) && !standardTableIds.has(Number(table.id))
  ).map((table) => ({ ...table, id: Number(table.id) }));
  const customTables = apiTables.filter((table) => {
    const normalized = Number(normalizeTableNumber(table.numero));
    return !isVipRestaurantTable(table.numero) && !(Number.isInteger(normalized) && normalized >= 1 && normalized <= RESTAURANT_TABLE_COUNT);
  }).map((table) => ({ ...table, id: Number(table.id) }));

  return [...standardTables, ...vipTables, ...customTables].sort(compareRestaurantTables);
};

export const RestaurantPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { state, dispatch } = useHDA();
  const currentUser = AuthService.getCurrentUser();
  const userIsAdmin = isAdmin(currentUser);
  const userIsCashier = isCashier(currentUser);
  const userIsServer = ['serveur', 'hotesse'].includes(currentUser?.role?.toLowerCase() || '');
  const currentUserId = Number(currentUser?.id_admin ?? currentUser?.id);

  // ---------- États ----------
  const [activeTab, setActiveTab] = useState(() => getDefaultTabForRole('commandes', currentUser?.role));
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [loading, setLoading] = useState(false);

  // Données réelles (tables)
  const [tables, setTables] = useState<TableRestaurant[]>([]);
  const [showCreateTableForm, setShowCreateTableForm] = useState(false);
  const [newTableNumber, setNewTableNumber] = useState('T17');
  const [newTableCapacity, setNewTableCapacity] = useState('4');
  const [isCreatingTable, setIsCreatingTable] = useState(false);
  const [createTableError, setCreateTableError] = useState('');

  // Données mockées (produits, commandes, clients) – à migrer plus tard
  const [products, setProducts] = useState<Product[]>([]);
  const [orderMenuProducts, setOrderMenuProducts] = useState<Product[]>([]);
  const [barDrinks, setBarDrinks] = useState<BarProduct[]>([]);
  const [alcoholDrinks, setAlcoholDrinks] = useState<BarProduct[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [hiddenRestaurantOrderIds, setHiddenRestaurantOrderIds] = useState<Set<number>>(new Set());
  const [clients, setClients] = useState<Client[]>([]);
  const [restaurantStock, setRestaurantStock] = useState<Array<{ quantite: number; unite?: string }>>([]);
  const ordersRequestVersion = useRef(0);
  const locallyClosedOrderIds = useRef(new Set<number>());
  const tablesRequestVersion = useRef(0);
  const catalogRequestVersion = useRef(0);

  useEffect(() => {
    let isMounted = true;
    const refreshHiddenOrders = () => {
      void restaurantService.getHiddenRestaurantOrderIds()
        .then((ids) => {
          if (isMounted) setHiddenRestaurantOrderIds(new Set(ids.map(Number)));
        })
        .catch((error) => console.error('Erreur chargement des commandes exclues des ventes Restaurant:', error));
    };
    refreshHiddenOrders();
    window.addEventListener(restaurantService.RESTAURANT_HIDDEN_SALES_CHANGED_EVENT, refreshHiddenOrders);
    return () => {
      isMounted = false;
      window.removeEventListener(restaurantService.RESTAURANT_HIDDEN_SALES_CHANGED_EVENT, refreshHiddenOrders);
    };
  }, []);

  // Modales
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [showOrderLocationModal, setShowOrderLocationModal] = useState(false);
  const [selectedOrderTable, setSelectedOrderTable] = useState<string | undefined>();
  const [selectedOrderLocation, setSelectedOrderLocation] = useState<string | undefined>();
  const [isLoadingTableOrder, setIsLoadingTableOrder] = useState(false);
  const [isRefreshingOrderLocations, setIsRefreshingOrderLocations] = useState(false);
  const [orderLocationRefreshFailed, setOrderLocationRefreshFailed] = useState(false);
  const [tableOrderError, setTableOrderError] = useState<string | null>(null);
  const [tableOrderNotice, setTableOrderNotice] = useState<string | null>(null);
  const [occupiedTableOrderDetails, setOccupiedTableOrderDetails] = useState<OccupiedTableOrderDetails | null>(null);
  const [occupiedTableOwners, setOccupiedTableOwners] = useState<Record<number, { name: string; role: string }>>({});
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [pendingDeleteProduct, setPendingDeleteProduct] = useState<Product | null>(null);
  const [isDeletingProduct, setIsDeletingProduct] = useState(false);
  const [deleteProductError, setDeleteProductError] = useState<string | null>(null);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [pendingDeleteOrder, setPendingDeleteOrder] = useState<Order | null>(null);
  const [isDeletingOrder, setIsDeletingOrder] = useState(false);
  const [deleteOrderError, setDeleteOrderError] = useState<string | null>(null);

  // ---------- Chargement initial ----------
  const fetchOrders = useCallback(async () => {
    const requestVersion = ++ordersRequestVersion.current;
    try {
      const res = await restaurantService.getOrders({ source_module: 'RESTAURANT' });
      if (requestVersion !== ordersRequestVersion.current || !res.success || !Array.isArray(res.data)) return false;
      setOrders((res.data as Order[]).filter((order) =>
        !locallyClosedOrderIds.current.has(Number(order.id))
        && !Number(order.cloturee)
        && !order.cloture_at
      ));
      return true;
    } catch (error) {
      console.warn('Erreur lors du chargement des commandes live:', error);
      return false;
    }
  }, []);

  const fetchTables = useCallback(async () => {
    const requestVersion = ++tablesRequestVersion.current;
    try {
      const res = await restaurantService.getTables({ limit: 100 });
      if (requestVersion !== tablesRequestVersion.current) return false;
      if (res.success && Array.isArray(res.data)) {
        setTables(buildRestaurantTables(res.data));
        return true;
      } else {
        console.warn('Échec du chargement des tables :', res.message);
      }
      return false;
    } catch (error) {
      console.error('Erreur réseau lors du chargement des tables', error);
      return false;
    }
  }, []);

  useEffect(() => {
    if (!showOrderLocationModal) return;
    const occupiedTables = tables.filter((table) =>
      ['OCCUPEE', 'EN_COURS'].includes(String(table.statut).toUpperCase())
      || orders.some((order) => Number(order.table_id || order.table?.id) === Number(table.id)
        && ACTIVE_RESTAURANT_ORDER_STATUSES.has(String(order.statut).toUpperCase()))
    );
    if (!occupiedTables.length) {
      setOccupiedTableOwners({});
      return;
    }
    let cancelled = false;
    void Promise.all(occupiedTables.map(async (table) => {
      try {
        const response = await restaurantService.getActiveOrderByTable(table.id);
        const order = response.data;
        const name = order && 'creator_prenom' in order
          ? [order.creator_prenom, order.creator_nom].filter(Boolean).join(' ').trim()
          : order && 'creator_name' in order ? String(order.creator_name || '').trim() : '';
        const role = order && 'creator_role' in order ? String(order.creator_role || '') : '';
        return [table.id, name ? { name, role } : null] as const;
      } catch {
        return [table.id, null] as const;
      }
    })).then((owners) => {
      if (cancelled) return;
      const next: Record<number, { name: string; role: string }> = {};
      owners.forEach(([tableId, owner]) => { if (owner) next[tableId] = owner; });
      setOccupiedTableOwners(next);
    });
    return () => { cancelled = true; };
  }, [showOrderLocationModal, tables, orders]);

  const refreshRestaurantCatalog = useCallback(async () => {
    const requestVersion = ++catalogRequestVersion.current;
    const stockRequest = userIsServer || userIsCashier
      ? Promise.resolve([])
      : restaurantService.getStocks();
    const [productsResult, menuResult, categoriesResult, stockResult, barProductsResult, alcoholProductsResult] = await Promise.allSettled([
      // Charger aussi les produits inactifs pour qu'ils restent visibles dans la gestion du menu.
      // Les écrans de commande filtrent eux-mêmes les produits actifs.
      restaurantService.getProducts(),
      restaurantService.getMenu(),
      restaurantService.getCategories(),
      stockRequest,
      barService.getBarProducts(),
      alcoholService.getAlcoholProducts(),
    ]);
    if (requestVersion !== catalogRequestVersion.current) return;
    // A caisse restaurant may not have permission to read the Bar/Alcool
    // catalogues. Their failure must not prevent the Restaurant menu from loading.
    const productsRes = productsResult.status === 'fulfilled' ? productsResult.value : null;
    const menuRes = menuResult.status === 'fulfilled' ? menuResult.value : null;
    const categoriesRes = categoriesResult.status === 'fulfilled' ? categoriesResult.value : null;
    const stockRes = stockResult.status === 'fulfilled' ? stockResult.value : [];
    const barProducts = barProductsResult.status === 'fulfilled' ? barProductsResult.value : [];
    const alcoholProducts = alcoholProductsResult.status === 'fulfilled' ? alcoholProductsResult.value : [];
    const restaurantProducts = productsRes?.success && Array.isArray(productsRes.data)
      ? productsRes.data as Product[]
      : menuRes?.success && Array.isArray(menuRes.data)
        ? menuRes.data as Product[]
        : [];
    const orderProducts = menuRes?.success && Array.isArray(menuRes.data)
      ? menuRes.data as Product[]
      : restaurantProducts.filter((product) => Number(product.actif) === 1);
    const visibleMenuProducts = Array.from(new Map<number, Product>(
      [...restaurantProducts, ...orderProducts].map((product): [number, Product] => [product.id, product])
    ).values());
    setProducts(visibleMenuProducts);
    setOrderMenuProducts(orderProducts);
    setCategories(categoriesRes?.success && Array.isArray(categoriesRes.data) ? categoriesRes.data as Category[] : []);
    const stockData = Array.isArray(stockRes) ? stockRes : (stockRes as { data?: Array<{ quantite: number; unite?: string }> }).data;
    setRestaurantStock(Array.isArray(stockData) ? stockData : []);
    const barData = Array.isArray(barProducts) ? barProducts : (barProducts as { data?: BarProduct[] }).data;
    setBarDrinks(Array.isArray(barData) ? barData : []);
    setAlcoholDrinks(Array.isArray(alcoholProducts) ? alcoholProducts : []);
  }, [userIsCashier, userIsServer]);

  const loadSalesReportProducts = useCallback(async (): Promise<MonthlySalesProduct[]> => [
    ...products
      .filter((product) => ['PRODUIT_FINI', 'BOISSON', 'SERVICE'].includes(product.type_produit))
      .map((product) => ({
        source_module: 'RESTAURANT',
        product_id: product.id,
        produit: product.nom,
        categorie: product.category_nom || 'Autre',
      })),
    ...barDrinks.map((product) => ({
      source_module: 'BAR',
      product_id: product.id,
      produit: product.nom,
      categorie: product.categorie || 'Autre',
    })),
    ...alcoholDrinks.map((product) => ({
      source_module: 'ALCOOL',
      product_id: product.id,
      produit: product.nom,
      categorie: product.categorie || 'Autre',
    })),
  ], [products, barDrinks, alcoholDrinks]);

  useEffect(() => {
    void fetchTables();
    void fetchOrders();
    void refreshRestaurantCatalog().catch((error) => console.error('Erreur lors du chargement du menu/stock Restaurant', error));
    const clientsRequest = (userIsServer || userIsCashier)
      ? Promise.resolve([])
      : clientService.getClients();
    void clientsRequest
      .then((data) => setClients(Array.isArray(data) ? data as Client[] : []))
      .catch((error) => console.error('Erreur lors du chargement des clients Restaurant', error));

    const refreshTimer = window.setInterval(() => {
      void fetchTables();
      void fetchOrders();
      void refreshRestaurantCatalog().catch((error) => console.error('Erreur actualisation menu/stock Restaurant', error));
    }, 30_000);
    const unsubscribeRealtime = onRealtimeChange(({ module }) => {
      if (module === 'restaurant' || module === 'global') {
        void fetchTables();
        void fetchOrders();
      }
      if (['restaurant', 'stock', 'bar', 'alcool', 'global'].includes(module)) {
        void refreshRestaurantCatalog().catch((error) => console.error('Erreur actualisation menu/stock Restaurant', error));
      }
    });
    return () => {
      window.clearInterval(refreshTimer);
      unsubscribeRealtime();
      catalogRequestVersion.current += 1;
    };
  }, [fetchOrders, fetchTables, refreshRestaurantCatalog, userIsCashier, userIsServer]);

  // ---------- Handlers Tables (API) ----------
  const refreshOrderLocations = async () => {
    setIsRefreshingOrderLocations(true);
    setOrderLocationRefreshFailed(false);
    try {
      const [tablesLoaded, ordersLoaded] = await Promise.all([fetchTables(), fetchOrders()]);
      const refreshFailed = !tablesLoaded || !ordersLoaded;
      setOrderLocationRefreshFailed(refreshFailed);
      if (refreshFailed) {
        setTableOrderError('Impossible d’actualiser les statuts des tables. Réessayez avant de choisir un emplacement.');
      }
    } catch (error) {
      console.error('Erreur lors de l’actualisation des emplacements Restaurant', error);
      setOrderLocationRefreshFailed(true);
      setTableOrderError('Impossible d’actualiser les statuts des tables. Réessayez avant de choisir un emplacement.');
    } finally {
      setIsRefreshingOrderLocations(false);
    }
  };

  const handleNewOrder = () => {
    setEditingOrder(null);
    setTableOrderError(null);
    setTableOrderNotice(null);
    setOrderLocationRefreshFailed(false);
    setShowOrderLocationModal(true);
    void refreshOrderLocations();
  };

  useEffect(() => {
    const requestedTab = searchParams.get('tab');
    const requestedAction = searchParams.get('action');
    if (requestedTab) setActiveTab(requestedTab);
    if (requestedAction === 'new') {
      setActiveTab('commandes');
      handleNewOrder();
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('action');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const handleSetActiveTab = (tab: string) => {
    setActiveTab(tab);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', tab);
    nextParams.delete('action');
    setSearchParams(nextParams, { replace: true });
  };

  const handleCreateRestaurantTable = async (event: React.FormEvent) => {
    event.preventDefault();
    const numero = newTableNumber.trim();
    const capacite = Number(newTableCapacity);
    if (!numero || !Number.isInteger(capacite) || capacite < 1) {
      setCreateTableError('Saisissez un numéro et une capacité entière supérieure à zéro.');
      return;
    }
    if (tables.some((tableItem) => String(tableItem.numero).trim().toLowerCase() === numero.toLowerCase())) {
      setCreateTableError('Ce numéro de table existe déjà.');
      return;
    }
    setIsCreatingTable(true);
    setCreateTableError('');
    try {
      await restaurantService.createTable({ numero, capacite, statut: 'LIBRE' });
      await fetchTables();
      setShowCreateTableForm(false);
      setTableOrderNotice(`La table ${numero} a été créée.`);
    } catch (error) {
      setCreateTableError(error instanceof Error ? error.message : 'Impossible de créer cette table.');
    } finally {
      setIsCreatingTable(false);
    }
  };

  const handleShowOccupiedTable = async (restaurantTable: TableRestaurant) => {
    setTableOrderError(null);
    setTableOrderNotice(null);
    setIsLoadingTableOrder(true);
    try {
      const response = await restaurantService.getActiveOrderByTable(restaurantTable.id);
      if (!response.success) throw new Error(response.message || 'Impossible de vérifier le serveur qui occupe cette table.');
      if (!response.data) {
        setTableOrderNotice(`La table ${getRestaurantTableLabel(restaurantTable.numero)} n’a plus de commande active.`);
        await Promise.all([fetchOrders(), fetchTables()]);
        return;
      }
      if (Number(response.data.table_id) !== Number(restaurantTable.id)) {
        throw new Error('Le ticket actif renvoyé ne correspond pas à cette table. Actualisez les tables avant de continuer.');
      }
      if (response.data.can_add === false) {
        setOccupiedTableOrderDetails({
          tableLabel: getRestaurantTableLabel(restaurantTable.numero),
          creatorName: response.data.creator_name,
          clientName: [response.data.client_prenom, response.data.client_nom].filter(Boolean).join(' ').trim() || null,
          specialPersonName: response.data.special_person_name,
          status: response.data.statut,
          detailsAvailable: response.data.details_available,
          createdAt: response.data.created_at,
          total: response.data.montant_total,
          items: response.data.items,
        });
      } else {
        setTableOrderNotice(`Le ticket de la table ${getRestaurantTableLabel(restaurantTable.numero)} vous appartient. Actualisez la liste des commandes.`);
        await fetchOrders();
      }
    } catch (error: any) {
      setTableOrderError(error?.response?.data?.message || error?.message || 'Impossible de vérifier le serveur qui occupe cette table.');
    } finally {
      setIsLoadingTableOrder(false);
    }
  };

  const handleSelectOrderLocation = async (tableId: number, locationLabel?: string) => {
    setTableOrderError(null);
    setTableOrderNotice(null);
    if (userIsServer && tableId > 0) {
      const activeTableOrder = orders.find((order) =>
        Number(order.table_id || order.table?.id) === tableId
        && ACTIVE_RESTAURANT_ORDER_STATUSES.has(String(order.statut).toUpperCase())
      );
      if (activeTableOrder && Number(activeTableOrder.created_by) !== currentUserId) {
        setTableOrderError('Cette table est occupée par un autre serveur.');
        return;
      }
      if (!activeTableOrder && String(tables.find((table) => table.id === tableId)?.statut).toUpperCase() === 'OCCUPEE') {
        setTableOrderError('Cette table est occupée par un autre serveur.');
        return;
      }
    }
    setIsLoadingTableOrder(true);
    let activeOrder: Order | null = null;
    try {
      if (tableId > 0) {
        const response = await restaurantService.getActiveOrderByTable(tableId);
        if (!response.success) throw new Error(response.message || 'Impossible de vérifier le ticket de cette table.');
        if (response.data) {
          if (Number(response.data.table_id) !== Number(tableId)) {
            throw new Error('Le ticket actif renvoyé ne correspond pas à cette table. Actualisez les tables avant de continuer.');
          }
          if (response.data.can_add === false || (userIsServer && Number(response.data.created_by) !== currentUserId)) {
            throw new Error('Cette table est occupée par un autre serveur.');
          }
          const activeStatus = (['EN_ATTENTE', 'EN_COURS', 'PRETE', 'SERVIE'] as const)
            .find((status) => status === response.data?.statut);
          if (!activeStatus) throw new Error('Le statut de la commande de cette table ne permet pas un ajout.');
          activeOrder = {
            ...response.data,
            client_id: response.data.client_id ?? null,
            table_id: Number(response.data.table_id || tableId),
            source_module: 'RESTAURANT',
            statut: activeStatus,
            table_numero: response.data.table_numero ?? undefined,
            location_type: response.data.location_type ?? undefined,
          };
        }
      }
    } catch (error: any) {
      setTableOrderError(error?.response?.data?.message || error?.message || 'Impossible de vérifier le ticket de cette table.');
      setIsLoadingTableOrder(false);
      return;
    }

    setSelectedOrderTable(String(tableId));
    setSelectedOrderLocation(locationLabel);
    setEditingOrder(activeOrder);
    setShowOrderLocationModal(false);
    setShowOrderModal(true);
    setIsLoadingTableOrder(false);
  };

  const getRestaurantLocationLabel = (location?: string) => {
    const normalized = location?.trim().toUpperCase();
    if (normalized === 'POKER GRATUIT' || normalized === 'POCKER GRATUIT' || normalized === 'GRATUIT POCKER' || normalized === 'POKER' || normalized === 'POCKER') return 'Poker gratuit';
    if (normalized === 'GRATUIT') return 'Gratuit';
    if (normalized === 'CHAMBRE') return 'Chambre';
    return undefined;
  };

  // ---------- Handlers Commandes ----------
  const handleAddOrder = async (formData: any) => {
    let clientId = Number(formData.client_id) || undefined;
    const enteredClientName = String(formData.client_name || '').trim().replace(/\s+/g, ' ');
    if (enteredClientName) {
      const normalizedName = enteredClientName.toLocaleLowerCase('fr-FR');
      const existingClient = clients.find((candidate) =>
        `${candidate.nom || ''} ${candidate.prenom || ''}`.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr-FR') === normalizedName
      );
      if (existingClient) {
        clientId = existingClient.id;
      } else {
        const created = await clientService.createClient({ nom: enteredClientName, statut: 'ACTIF' });
        const normalizedClient: Client = {
          id: created.id,
          code_client: created.code_client || `CL${String(created.id).padStart(3, '0')}`,
          nom: created.nom,
          prenom: created.prenom || '',
          telephone: created.telephone || '',
          email: created.email || '',
          adresse: created.adresse || '',
          date_naissance: created.date_naissance || '',
          type_piece: created.type_piece || '',
          numero_piece: created.numero_piece || '',
          statut: created.statut,
        };
        setClients((current) => [...current, normalizedClient].sort((first, second) =>
          `${first.nom} ${first.prenom || ''}`.trim().localeCompare(`${second.nom} ${second.prenom || ''}`.trim(), 'fr')
        ));
        clientId = created.id;
      }
    }

    const submittedItems = (formData.items || []).map((item: any) => ({
      product_id: item.product_id,
      source_module: item.source_module,
      source_product_id: item.source_product_id,
      nom: item.nom,
      quantite: item.quantite,
      prix_unitaire: item.prix_unitaire ?? item.prix,
      cuisson: item.cuisson,
    }));

    if (editingOrder) {
      try {
        const res = await restaurantService.updateOrder(Number(editingOrder.id), {
          client_id: clientId,
          table_id: formData.table_id || undefined,
          items: submittedItems,
          notes: formData.notes,
          moyen_paiement: formData.moyen_paiement,
          location_type: formData.location_type,
          special_person_name: formData.special_person_name,
          hotel_reservation_id: formData.hotel_reservation_id,
          room_id: formData.room_id,
        });
        if (!res.success) throw new Error(res.message || 'Modification de la commande impossible.');
        await Promise.all([fetchOrders(), fetchTables()]);
        setEditingOrder(null);
        setShowOrderModal(false);
        return;
      } catch (error) {
        console.error('Erreur modification commande restaurant', error);
        throw error;
      }
    }

    try {
      const res = await restaurantService.createOrder({
        client_id: clientId,
        table_id: formData.table_id || undefined,
        items: submittedItems,
        notes: formData.notes,
        moyen_paiement: formData.moyen_paiement,
        location_type: formData.location_type,
        special_person_name: formData.special_person_name,
        hotel_reservation_id: formData.hotel_reservation_id,
        room_id: formData.room_id,
      });
      if (res.success) {
        await Promise.all([fetchOrders(), fetchTables()]);
        setShowOrderModal(false);
        return;
      }
      throw new Error(res.message || 'Création de la commande impossible.');
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response?.status;
      const errorDetails = (error as {
        response?: { data?: { error?: { details?: unknown } } };
      })?.response?.data?.error?.details;
      const tableId = Number(formData.table_id);
      if (status === 409 && tableId > 0 && !Array.isArray(errorDetails)) {
        const activeResponse = await restaurantService.getActiveOrderByTable(tableId);
        const activeOrder = activeResponse.data;
        if (!activeResponse.success || !activeOrder) {
          throw new Error(activeResponse.message || 'La table vient d’être occupée et son ticket ne peut pas être récupéré.');
        }
        if (activeOrder.can_add === false || (userIsServer && Number(activeOrder.created_by) !== currentUserId)) {
          throw new Error('Cette table est occupée par un autre serveur.');
        }
        const existingItems = (activeOrder.items || []).map((item: any) => ({
          product_id: item.product_id,
          source_module: item.source_module || 'RESTAURANT',
          source_product_id: item.source_product_id,
          nom: item.product_nom || item.nom,
          quantite: Number(item.quantite),
          prix_unitaire: Number(item.prix_unitaire),
          cuisson: item.cuisson,
        }));
        const appendResponse = await restaurantService.updateOrder(Number(activeOrder.id), {
          client_id: activeOrder.client_id || undefined,
          table_id: activeOrder.table_id || tableId,
          items: [...existingItems, ...submittedItems],
          notes: activeOrder.notes,
          moyen_paiement: activeOrder.moyen_paiement_prevu || activeOrder.moyen_paiement || undefined,
          location_type: activeOrder.location_type ?? undefined,
          special_person_name: activeOrder.special_person_name,
          hotel_reservation_id: activeOrder.hotel_reservation_id ?? null,
          room_id: activeOrder.room_id ?? null,
        });
        if (!appendResponse.success) {
          throw new Error(appendResponse.message || 'Les articles n’ont pas pu être ajoutés au ticket déjà ouvert.');
        }
        await Promise.all([fetchOrders(), fetchTables()]);
        setShowOrderModal(false);
        return;
      }
      console.error('Création commande restaurant échouée:', error);
      throw error;
    }
  };

  const handleMoveOrder = async (order: Order, tableId: number, locationType?: string) => {
    const response = await restaurantService.updateOrder(Number(order.id), {
      client_id: order.client_id || undefined,
      table_id: tableId || undefined,
      items: (order.items || []).map((item: any) => ({
        product_id: item.product_id,
        source_module: item.source_module || item.sourceModule,
        source_product_id: item.source_product_id || item.sourceProductId,
        nom: item.nom || item.product_nom || item.product?.nom,
        quantite: item.quantite,
        prix_unitaire: item.prix_unitaire,
        cuisson: item.cuisson,
      })),
      notes: order.notes,
      moyen_paiement: order.moyen_paiement_prevu || order.moyen_paiement || undefined,
      location_type: locationType || (tableId ? undefined : (typeof order.location_type === 'string' ? order.location_type : undefined)),
      special_person_name: order.special_person_name,
      hotel_reservation_id: order.hotel_reservation_id ?? null,
      room_id: order.room_id ?? null,
    });
    if (!response.success) throw new Error(response.message || "Le changement d'emplacement a échoué.");
    await Promise.all([fetchOrders(), fetchTables()]);
  };

  const handleMergeRestaurantOrders = async (sourceOrderId: number, targetOrderId: number) => {
    const response = await restaurantService.mergeOrders(sourceOrderId, targetOrderId);
    if (!response.success) throw new Error(response.message || 'La fusion des commandes a échoué.');
    await Promise.all([fetchOrders(), fetchTables()]);
  };

  const handleUpdateOrderStatus = async (orderId: number | string, status: Order['statut']) => {
    const numericId = Number(orderId);
    try {
      const res = await restaurantService.updateOrderStatus(numericId, status);
      if (res && res.success) {
        await Promise.all([fetchOrders(), fetchTables()]);
        return;
      }
      throw new Error("Le statut de la commande n'a pas pu être mis à jour.");
    } catch (err) {
      console.error('Erreur mise à jour statut commande restaurant:', err);
      throw err;
    }
  };

  const handlePayment = async (orderId: number | string, payments: RestaurantPaymentAllocation[], discountPercent?: number) => {
    const numericId = Number(orderId);
    const order = orders.find(o => Number(o.id) === numericId);
    if (!order) {
      throw new Error(`Commande #${numericId} introuvable.`);
    }
    const printWindow = openPrintWindow();

    // Une lecture lancée avant l'encaissement ne doit pas remplacer l'état plus récent.
    ordersRequestVersion.current += 1;

    const montantEncaisse = payments.reduce((sum, payment) => sum + Number(payment.montant), 0);
    const receiptClientName = [order.client_prenom, order.client_nom].filter(Boolean).join(' ').trim();
    const receiptCreatorName = [order.creator_prenom, order.creator_nom].filter(Boolean).join(' ').trim();
    const receiptSpecialPerson = order.special_person_name?.trim();
    const receiptContact = receiptClientName && receiptClientName.toLocaleLowerCase('fr-FR') !== 'client anonyme'
      ? { client: receiptClientName, clientLabel: 'Client' }
      : receiptSpecialPerson
        ? { client: receiptSpecialPerson, clientLabel: 'Bénéficiaire' }
        : receiptCreatorName
          ? { client: receiptCreatorName, clientLabel: 'Saisie par' }
          : { client: 'Client anonyme', clientLabel: 'Client' };

    // La commande ne doit passer en PAYEE qu'après confirmation de l'API.
    try {
      const res = await restaurantService.processPayment({
        order_id: numericId,
        payments,
        client_id: order?.client_id || undefined,
        remise_globale_pourcentage: discountPercent,
      });
      if (!res?.success) throw new Error(res?.message || 'Le paiement n’a pas été confirmé.');
    } catch (err) {
      console.error('Échec de l’encaissement Restaurant:', err);
      printWindow?.close();
      if ((err as any)?.response?.status === 404) {
        await fetchOrders();
      }
      throw err;
    }

    const paymentLabels: Record<string, string> = {
      ESPECES: 'Espèces',
      TPE: 'TPE',
      MVOLA: 'MVola',
      ORANGE_MONEY: 'Orange Money',
      CREDIT: 'Crédit',
      GRATUIT: 'Gratuit',
    };
    const paymentSummary = payments.map((payment) => {
      const method = String(payment.moyen_paiement).toUpperCase();
      const label = paymentLabels[method] || method;
      const creditPerson = method === 'CREDIT' && payment.credit_person?.trim()
        ? ` (${payment.credit_person.trim()})`
        : '';
      return `${label}${creditPerson} : ${formatCurrency(payment.montant)}`;
    }).join(' · ');
    printOrderReceipt({
      module: 'RESTAURANT',
      orderId: numericId,
      ...receiptContact,
      table: order.table?.numero || order.table_numero
        ? `${getRestaurantTableLabel(order.table?.numero || order.table_numero || '')}${isVipRestaurantTable(order.table?.numero || order.table_numero || '') ? ' · VIP' : ''}`
        : order.location_type || (order.table_id ? `Table ${order.table_id}` : '—'),
      date: new Date(),
      cashier: [state.currentUser?.prenom, state.currentUser?.nom].filter(Boolean).join(' ') || state.currentUser?.email || 'Utilisateur connecté',
      terminal: 'RESTAURANT-CAISSE',
      paymentMethod: paymentSummary,
      items: (order.items || []).map((item) => ({
        name: `${item.product_nom || item.product?.nom || products.find((product) => product.id === item.product_id)?.nom || `Article #${item.product_id}`}${item.cuisson ? ` (${item.cuisson})` : ''}`,
        quantity: Number(item.quantite) || 0,
        unitPrice: Number(item.prix_unitaire) || 0,
      })),
      total: montantEncaisse,
      discountPercent: Number(discountPercent ?? order.remise_globale_pourcentage ?? 0),
    }, printWindow);
    await Promise.all([fetchOrders(), fetchTables()]);

    // Enregistrement dans le HDAContext (Caisse)
    if (order || montantEncaisse > 0) {
      dispatch({
        type: 'ADD_TRANSACTION',
        payload: {
          type: 'entree',
          montant: montantEncaisse,
          description: `Encaissement Commande #${numericId} (${payments.map((payment) => payment.moyen_paiement).join(' + ')}) ${order?.table?.numero ? '(Table ' + order.table.numero + ')' : ''}`,
          categorie: 'Ventes Restaurant',
          userId: String(state.currentUser?.id || 'caisse'),
          module: 'restaurant',
          userName: state.currentUser ? `${state.currentUser.prenom} ${state.currentUser.nom}` : 'Caisse',
        }
      });
    }
  };

  const handleCancelOrder = async (orderId: number | string) => {
    if (!window.confirm('Annuler cette commande ?')) return;
    const numericId = Number(orderId);
    try {
      const res = await restaurantService.updateOrderStatus(numericId, 'ANNULEE');
      if (res && res.success) {
        await Promise.all([fetchOrders(), fetchTables()]);
        return;
      }
      throw new Error(res?.message || "L'annulation de la commande a échoué.");
    } catch (err) {
      console.error('Erreur annulation commande restaurant:', err);
      throw err;
    }
  };

  const handleRequestDeleteOrder = (orderId: number | string) => {
    const order = orders.find((candidate) => Number(candidate.id) === Number(orderId));
    if (order) {
      setDeleteOrderError(null);
      setPendingDeleteOrder(order);
    }
  };

  const handleDeleteOrder = async () => {
    if (!pendingDeleteOrder || isDeletingOrder) return;
    try {
      setIsDeletingOrder(true);
      await restaurantService.deleteOrder(Number(pendingDeleteOrder.id));
      await Promise.all([fetchOrders(), fetchTables()]);
      setPendingDeleteOrder(null);
      setDeleteOrderError(null);
    } catch (error) {
      console.error('Erreur suppression commande', error);
      const apiError = error as {
        response?: { data?: { message?: string; error?: { message?: string } } };
      };
      setDeleteOrderError(
        apiError.response?.data?.message
        || apiError.response?.data?.error?.message
        || (error instanceof Error ? error.message : 'Impossible de supprimer cette commande. Veuillez réessayer.')
      );
    } finally {
      setIsDeletingOrder(false);
    }
  };

  // Facture au format ticket 80 mm (imprimante thermique). La fenêtre est ouverte avant
  // le chargement de la commande pour ne pas être bloquée par le navigateur.
  const handlePrintInvoice = (orderId: number | string) => {
    const numericId = Number(orderId);
    const printWindow = openPrintWindow();
    if (!printWindow) return;
    (async () => {
      try {
        const res = await restaurantService.getOrderById(numericId);
        const order = (res as any).data ?? res;
        const items: any[] = order.items || [];
        const total = Number(order.montant_total || items.reduce((sum, item) => sum + Number(item.quantite) * Number(item.prix_unitaire || 0), 0));
        const paymentLabels: Record<string, string> = {
          ESPECES: 'Espèces', TPE: 'TPE', CARTE: 'Carte bancaire', CREDIT: 'Crédit',
          ORANGE_MONEY: 'Orange Money', MVOLA: 'MVola', GRATUIT: 'Gratuit',
          VIREMENT: 'Virement', CHEQUE: 'Chèque', EURO: 'Euro', DOLLAR: 'Dollar',
        };
        const paymentMethod = order.moyen_paiement
          ? paymentLabels[String(order.moyen_paiement).toUpperCase()] || String(order.moyen_paiement)
          : '';
        const client = clients.find((candidate) => candidate.id === order.client_id);
        const clientName = client ? `${client.nom || ''} ${client.prenom || ''}`.trim() : `${order.client_nom || ''} ${order.client_prenom || ''}`.trim();
        const creatorName = `${order.creator_prenom || ''} ${order.creator_nom || ''}`.trim();
        const specialPersonName = order.special_person_name?.trim();
        const isPokerGratuit = ['POKER GRATUIT', 'POCKER GRATUIT', 'GRATUIT POCKER', 'POKER', 'POCKER'].includes(String(order.location_type || '').trim().toUpperCase());
        const hasNamedClient = clientName && clientName.toLocaleLowerCase('fr-FR') !== 'client anonyme';
        const printContact = isPokerGratuit
          ? { client: 'Poker gratuit', clientLabel: 'Activité' }
          : hasNamedClient
            ? { client: clientName, clientLabel: 'Client' }
            : specialPersonName
              ? { client: specialPersonName, clientLabel: 'Bénéficiaire' }
              : creatorName
                ? { client: creatorName, clientLabel: 'Saisie par' }
                : { client: 'Client anonyme', clientLabel: 'Client' };
        printOrderInvoice({
          module: 'RESTAURANT',
          orderId: numericId,
          status: order.statut || 'EN_ATTENTE',
          ...printContact,
          table: isPokerGratuit ? 'Poker gratuit' : order.table_numero || order.table?.numero || order.location_type || order.table_id || '—',
          date: order.created_at,
          notes: order.notes,
          paymentMethod,
          items: items.map((item) => ({
            name: `${item.product_nom || `#${item.product_id || ''}`}${item.cuisson ? ` (${item.cuisson})` : ''}`,
            quantity: Number(item.quantite) || 0,
            unitPrice: Number(item.prix_unitaire) || 0,
          })),
          total,
          discountPercent: Number(order.remise_globale_pourcentage || 0),
        }, printWindow);
      } catch (err) {
        printWindow.close();
        console.error('Erreur récupération facture', err);
        alert('Impossible de récupérer la facture. Vous êtes peut-être déconnecté.');
      }
    })();
  };

  // Produits (mock)
  const handleAddProduct = async (formData: any) => {
    try {
      const { ingredients = [], category_nom, ...productData } = formData;
      const category = typeof category_nom === 'string' && category_nom.trim()
        ? await handleCreateRestaurantCategory(category_nom.trim())
        : null;
      const res = await restaurantService.createProduct({
        ...productData,
        category_id: category?.id ?? null,
        prix_achat: 0,
        ingredients,
      });
      if (!res.success) throw new Error(res.message || 'Création du produit impossible.');
      setProducts(prev => [...prev, res.data as Product]);
      setShowProductModal(false);
    } catch (error) {
      console.error('Erreur création produit', error);
      const apiError = error as {
        response?: { data?: { message?: string; error?: { message?: string } } };
      };
      throw new Error(
        apiError.response?.data?.message
        || apiError.response?.data?.error?.message
        || 'Impossible d’ajouter ce plat. Veuillez réessayer.'
      );
    }
  };

  const handleCreateRestaurantCategory = async (name: string): Promise<Category> => {
    const existingCategory = categories.find(
      (category) => category.nom.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase()
    );
    if (existingCategory) return existingCategory;

    const response = await restaurantService.createCategory({ nom: name });
    if (!response.success || !response.data) {
      throw new Error(response.message || 'Création de la catégorie impossible.');
    }
    const createdCategory = response.data as Category;
    setCategories((current) => current.some((category) => category.id === createdCategory.id)
      ? current
      : [...current, createdCategory]);
    return createdCategory;
  };

  const handleEditProduct = (product: Product) => {
    setEditingProduct(product);
    setShowProductModal(true);
  };

  const handleUpdateProduct = async (formData: any) => {
    if (!editingProduct) return;
    try {
      const { ingredients = [], category_nom, ...productData } = formData;
      const category = typeof category_nom === 'string' && category_nom.trim()
        ? await handleCreateRestaurantCategory(category_nom.trim())
        : null;
      productData.category_id = category?.id ?? null;
      const res = await restaurantService.updateProduct(editingProduct.id, productData);
      if (!res.success) throw new Error(res.message || 'Modification du produit impossible.');
      await restaurantService.saveProductRecipe(editingProduct.id, ingredients);
      setProducts(prev => prev.map(p => p.id === editingProduct.id
        ? { ...res.data as Product, category_nom: category?.nom || undefined, category: category || undefined }
        : p));
      setEditingProduct(null);
      setShowProductModal(false);
    } catch (error) {
      console.error('Erreur modification produit', error);
      const apiError = error as { response?: { data?: { message?: string; error?: { message?: string } } } };
      throw new Error(apiError.response?.data?.message
        || apiError.response?.data?.error?.message
        || (error instanceof Error ? error.message : 'Impossible de modifier ce plat. Veuillez réessayer.'));
    }
  };

  const handleDeleteProduct = async (id: number) => {
    const product = products.find((item) => item.id === id);
    if (product) {
      setDeleteProductError(null);
      setPendingDeleteProduct(product);
    }
  };

  const confirmDeleteProduct = async () => {
    if (!pendingDeleteProduct || isDeletingProduct) return;

    setIsDeletingProduct(true);
    try {
      await restaurantService.deleteProduct(pendingDeleteProduct.id);
      setProducts(prev => prev.filter(p => p.id !== pendingDeleteProduct.id));
      setPendingDeleteProduct(null);
      setDeleteProductError(null);
    } catch (error) {
      console.error('Erreur suppression produit', error);
      const apiError = error as {
        response?: { data?: { message?: string; error?: { message?: string } } };
      };
      setDeleteProductError(
        apiError.response?.data?.message
        || apiError.response?.data?.error?.message
        || (error instanceof Error ? error.message : 'Impossible de retirer ce plat du menu.')
      );
    } finally {
      setIsDeletingProduct(false);
    }
  };

  // ---------- Statistiques ----------
  const ordersForStats = orders.filter((order) => !hiddenRestaurantOrderIds.has(Number(order.id)));
  const activeOrdersForList = ordersForStats.filter((order) =>
    !['PAYE', 'PAYEE', 'ANNULEE'].includes(String(order.statut).toUpperCase())
  );
  const isFreeRestaurantOrder = (order: Order) => {
    const location = String(order.location_type || '').trim().toUpperCase();
    return ['GRATUIT', 'POKER GRATUIT', 'POCKER GRATUIT', 'GRATUIT POCKER', 'POKER', 'POCKER'].includes(location)
      || String(order.moyen_paiement || order.moyen_paiement_prevu || '').toUpperCase() === 'GRATUIT'
      || (order.payments || []).some((payment) => String(payment.moyen_paiement || '').toUpperCase() === 'GRATUIT');
  };
  const stats: any[] = [
    { label: 'Total Commandes', value: activeOrdersForList.length, icon: <ShoppingCart size={20} className="text-black" /> },
    { label: 'En cours de traitement', value: ordersForStats.filter(o => ['EN_ATTENTE', 'EN_COURS', 'PRETE'].includes(o.statut)).length, icon: <Clock size={20} className="text-black" /> },
    { label: 'Payées', value: ordersForStats.filter(o => o.statut === 'PAYE' || o.statut === 'PAYEE').length, icon: <CheckCircle size={20} className="text-black" /> },
    { label: 'CA Journée', value: formatCurrency(ordersForStats.filter(o => (o.statut === 'PAYE' || o.statut === 'PAYEE') && !isFreeRestaurantOrder(o)).reduce((sum, o) => sum + Number(o.montant_total || 0), 0)), icon: <TrendingUp size={20} className="text-black" /> },
  ];

  return (
    <div className="w-full max-w-full space-y-6 overflow-x-hidden">
      {/* Header avec statistiques */}
      <RestaurantHeader stats={userIsServer ? [] : stats} />

      {/* Barre de recherche et filtres - Masquée uniquement sur l'onglet menu */}
      {activeTab !== 'menu' && (
        <div className="flex flex-col sm:flex-row gap-3 w-full">
          <div className="relative flex-1">
            <input
              type="text"
              placeholder="Rechercher..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-10 pl-9 pr-4 rounded-xl text-primary placeholder-subtle text-sm"
              style={{
                backgroundColor: 'var(--color-surface-2)',
                border: '1px solid var(--color-border)',
                outline: 'none',
              }}
            />
          </div>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="w-full sm:w-48 h-10 rounded-xl text-primary text-sm px-4"
            style={{
              backgroundColor: 'var(--color-surface-2)',
              border: '1px solid var(--color-border)',
              outline: 'none',
            }}
          >
            <option value="">Tous les statuts</option>
            <option value="EN_ATTENTE">En attente</option>
            <option value="EN_COURS">En cours de traitement</option>
            <option value="PRETE">Prête</option>
            <option value="SERVIE">Servie</option>
            <option value="PAYEE">Payée</option>
          </select>
        </div>
      )}

      {/* Onglets */}
      <RestaurantTabs activeTab={activeTab} setActiveTab={handleSetActiveTab} />

      {/* Contenu des onglets */}
      <div className="w-full">
        {activeTab === 'commandes' && (
          <CommandesTab
            orders={orders.filter((order) => !hiddenRestaurantOrderIds.has(Number(order.id)))}
            tables={tables}
            products={products}
            onUpdateStatus={handleUpdateOrderStatus}
            onUpdateItemStatus={async (itemId, status) => {
              const requiresPreparation = orders.some((order) =>
                (order.items || []).some((item) => Number(item.id) === Number(itemId) && Boolean(Number(item.envoyer_en_cuisine)))
              );
              const response = status === 'PRETE' && requiresPreparation
                ? await restaurantService.markKitchenOrderItemReady(itemId, 'RESTAURANT')
                : await restaurantService.updateOrderItemStatus(itemId, status);
              if (!response.success) throw new Error('Le statut de l’article n’a pas pu être mis à jour.');
              await Promise.all([fetchOrders(), fetchTables()]);
            }}
            onPayment={handlePayment}
            onPrintInvoice={handlePrintInvoice}
            onCancel={handleCancelOrder}
            onDelete={handleRequestDeleteOrder}
            onNewOrder={handleNewOrder}
            onEditOrder={(order) => {
              setEditingOrder(order);
              setSelectedOrderTable(String(order.table_id || order.table?.id || 0));
              setSelectedOrderLocation(getRestaurantLocationLabel(order.location_type));
              setShowOrderModal(true);
            }}
            onMoveOrder={handleMoveOrder}
            onMergeOrders={handleMergeRestaurantOrders}
          />
        )}
        {activeTab === 'menu' && (
          <MenuTab
            products={products}
            barDrinks={[]}
            alcoholDrinks={[]}
            categories={categories}
            userIsAdmin={userIsAdmin}
            onAddProduct={() => {
              setEditingProduct(null);
              setShowProductModal(true);
            }}
            onEditProduct={handleEditProduct}
            onDeleteProduct={handleDeleteProduct}
          />
        )}
        {activeTab === 'stock' && <StockTab />}
        {(userIsAdmin || userIsCashier) && activeTab === 'caisse' && (
          <CaisseTab
            orders={orders}
            onPayment={handlePayment}
            onUpdateOrderStatus={handleUpdateOrderStatus}
            onCloseAllOrders={async (orderIds) => {
              await restaurantService.closeAllOrders(orderIds);
              const closedIds = new Set(orderIds.map(Number));
              closedIds.forEach((id) => locallyClosedOrderIds.current.add(id));
              setOrders((current) => current.filter((order) => !closedIds.has(Number(order.id))));
            }}
            onRefresh={async () => { await Promise.all([fetchOrders(), fetchTables()]); }}
            onInvoice={handlePrintInvoice}
          />
        )}
        {(userIsAdmin || userIsCashier || userIsServer) && activeTab === 'historique' && <HistoryTab orders={orders} />}
        {userIsAdmin && activeTab === 'inventaire' && <InventaireTab />}
        {activeTab === 'rapports' && <RestaurantReports orders={orders} stock={restaurantStock} />}
        {activeTab === 'rapport-vente' && (
          <MonthlySalesReport
            moduleName="Restaurant"
            salesBasis="commandes payées uniquement"
            realtimeModule="restaurant"
            loadMonthlySales={restaurantService.getMonthlySalesReport}
            loadProducts={loadSalesReportProducts}
          />
        )}
      </div>

      {/* Modales */}
      <Modal
        isOpen={pendingDeleteOrder !== null}
        onClose={() => { if (!isDeletingOrder) setPendingDeleteOrder(null); }}
        title="Supprimer la commande"
        size="sm"
      >
        <div className="space-y-5">
          <div className="flex gap-3 rounded-xl border border-red-500/25 bg-red-500/10 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-red-400">
              <AlertTriangle size={20} />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-primary">Supprimer définitivement cette commande ?</p>
              <p className="mt-1 text-sm leading-relaxed text-secondary">
                Cette action supprimera la commande et tous ses articles. Elle est irréversible.
              </p>
            </div>
          </div>

          {deleteOrderError && (
            <p role="alert" className="rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {deleteOrderError}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setPendingDeleteOrder(null);
                setDeleteOrderError(null);
              }}
              disabled={isDeletingOrder}
              className="w-full sm:w-auto"
            >
              Annuler
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => void handleDeleteOrder()}
              disabled={isDeletingOrder}
              className="w-full sm:w-auto"
            >
              <Trash2 size={16} />
              {isDeletingOrder ? 'Suppression...' : 'Supprimer'}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={pendingDeleteProduct !== null}
        onClose={() => {
          if (!isDeletingProduct) {
            setPendingDeleteProduct(null);
            setDeleteProductError(null);
          }
        }}
        title="Supprimer le produit"
        size="sm"
      >
        <div className="space-y-5">
          <div className="flex gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-red-300">
              <Trash2 size={20} />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-primary">Supprimer ce produit ?</p>
              <p className="mt-1 break-words text-sm leading-relaxed text-secondary">
                Le produit « {pendingDeleteProduct?.nom} » sera retiré du menu.
              </p>
              <p className="mt-2 text-xs leading-relaxed text-muted">L’article sera supprimé définitivement. Les commandes garderont son nom dans l’historique ; son stock et sa fiche recette seront retirés.</p>
            </div>
          </div>
          {deleteProductError && (
            <p role="alert" className="rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {deleteProductError}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setPendingDeleteProduct(null);
                setDeleteProductError(null);
              }}
              disabled={isDeletingProduct}
              className="w-full sm:w-auto"
            >
              Annuler
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => void confirmDeleteProduct()}
              disabled={isDeletingProduct}
              className="w-full sm:w-auto"
            >
              <Trash2 size={16} />
              {isDeletingProduct ? 'Suppression...' : 'Supprimer'}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={showOrderLocationModal}
        onClose={() => { if (!isLoadingTableOrder && !isRefreshingOrderLocations) setShowOrderLocationModal(false); }}
        title="Choisir l'emplacement de la commande"
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-secondary">Sélectionnez une table ou un type de réservation.</p>
          {currentUser && (
            <p className="text-xs text-muted">
              Compte connecté : {[currentUser.prenom, currentUser.nom].filter(Boolean).join(' ')}
            </p>
          )}
          {tableOrderError && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400">{tableOrderError}</p>}
          {tableOrderNotice && <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-300">{tableOrderNotice}</p>}
          {isRefreshingOrderLocations && <p role="status" className="text-sm text-secondary">Actualisation des statuts des tables…</p>}
          <div className="grid grid-cols-4 gap-2">
            {[...tables].sort(compareRestaurantTables).map((restaurantTable) => {
              const vipTable = isVipRestaurantTable(restaurantTable.numero);
              const activeTableOrder = orders.find((order) =>
                Number(order.table_id || order.table?.id) === Number(restaurantTable.id)
                && ACTIVE_RESTAURANT_ORDER_STATUSES.has(String(order.statut).toUpperCase())
              );
              const isOwnedActiveOrder = userIsServer
                && activeTableOrder
                && Number(activeTableOrder.created_by) === currentUserId;
              const normalizedTableStatus = String(restaurantTable.statut).toUpperCase();
              const isFree = normalizedTableStatus === 'LIBRE';
              const isOccupied = normalizedTableStatus === 'OCCUPEE'
                || Boolean(activeTableOrder);
              const tableOwner = occupiedTableOwners[restaurantTable.id];
              const creatorRole = String(activeTableOrder?.creator_role || tableOwner?.role || '').toLowerCase();
              const creatorStyle = RESTAURANT_STAFF_ROLE_STYLES[creatorRole] || DEFAULT_RESTAURANT_STAFF_STYLE;
              const creatorName = [activeTableOrder?.creator_prenom, activeTableOrder?.creator_nom].filter(Boolean).join(' ').trim() || tableOwner?.name || '';
              const isUnavailable = normalizedTableStatus === 'HORS_SERVICE'
                || (userIsServer && !isOwnedActiveOrder && !isOccupied && !isFree);
              const statusLabel = isOwnedActiveOrder
                ? 'Ajouter au ticket'
                : isOccupied
                  ? 'Occupée'
                  : normalizedTableStatus === 'RESERVEE'
                    ? 'Réservée'
                    : normalizedTableStatus === 'HORS_SERVICE'
                      ? 'Hors service'
                      : 'Disponible';
              return (
              <button
                key={restaurantTable.id}
                type="button"
                disabled={isLoadingTableOrder || isRefreshingOrderLocations || orderLocationRefreshFailed || isUnavailable}
                onClick={() => {
                  if (userIsServer && isOccupied && !isOwnedActiveOrder) {
                    void handleShowOccupiedTable(restaurantTable);
                    return;
                  }
                  void handleSelectOrderLocation(restaurantTable.id);
                }}
                aria-label={`Table ${getRestaurantTableLabel(restaurantTable.numero)}${vipTable ? ', VIP' : ''}, ${statusLabel}${isOccupied && creatorName ? `, occupée par ${creatorName}${creatorRole ? `, ${creatorStyle.label}` : ''}` : ''}`}
                className={`flex min-h-16 flex-col items-center justify-center rounded-lg border px-2 py-2 text-center text-xs font-semibold text-primary transition ${isOccupied ? creatorStyle.tile : isOwnedActiveOrder ? 'border-emerald-600 bg-emerald-500/30 hover:border-emerald-500 hover:bg-emerald-500/40' : vipTable ? 'border-violet-400/40 bg-violet-400/10 hover:border-violet-300 hover:bg-violet-400/20' : 'border-base bg-surface-2 hover:border-accent hover:bg-accent/10'} ${isUnavailable ? 'cursor-not-allowed opacity-75' : ''}`}
              >
                <span>{getRestaurantTableLabel(restaurantTable.numero)}</span>
                {vipTable && <span className="mt-1 rounded-full bg-violet-300/15 px-1.5 py-0.5 text-[9px] font-bold tracking-wide">VIP</span>}
                <span className="mt-1 block text-[10px]">{statusLabel}</span>
                {isOccupied && <span className="mt-1 block max-w-full truncate text-[9px] font-medium text-primary">{creatorName || 'Responsable non identifié'}{creatorRole ? ` · ${creatorStyle.label}` : ''}</span>}
              </button>
              );
            })}
            {userIsAdmin && <button type="button" onClick={() => {
              const nextNumber = Math.max(RESTAURANT_TABLE_COUNT, ...tables.map((tableItem) => Number(normalizeTableNumber(tableItem.numero)) || 0)) + 1;
              setNewTableNumber(`T${nextNumber}`);
              setNewTableCapacity('4');
              setCreateTableError('');
              setShowCreateTableForm((visible) => !visible);
            }} className="flex min-h-16 flex-col items-center justify-center rounded-lg border border-dashed border-accent/50 bg-accent/5 px-2 py-2 text-center text-xs font-semibold text-accent transition hover:bg-accent/10">
              <Plus size={18} /><span className="mt-1">Créer une table</span>
            </button>}
            {tables.length === 0 && <p className="col-span-4 py-6 text-center text-xs text-muted">Aucune table disponible.</p>}
            {['Gratuit', 'Poker gratuit', 'Chambre'].map((label) => (
              <button
                key={label}
                type="button"
                disabled={isLoadingTableOrder || isRefreshingOrderLocations || orderLocationRefreshFailed}
                onClick={() => void handleSelectOrderLocation(0, label)}
                className="flex min-h-16 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-2 text-center text-xs font-semibold text-amber-300 transition hover:border-amber-400 hover:bg-amber-500/20"
              >
                {label}
              </button>
            ))}
          </div>
          {isLoadingTableOrder && <p role="status" className="text-sm text-secondary">Vérification de la commande en cours…</p>}
          {showCreateTableForm && userIsAdmin && <form onSubmit={(event) => void handleCreateRestaurantTable(event)} className="mb-3 grid grid-cols-1 gap-3 rounded-lg border border-accent/30 bg-surface-2 p-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
            <label className="block text-xs text-secondary">Numéro de table<input autoFocus value={newTableNumber} onChange={(event) => setNewTableNumber(event.target.value)} maxLength={30} className="mt-1 w-full rounded-lg border border-base bg-surface px-3 py-2 text-sm text-primary" placeholder="T17" /></label>
            <label className="block text-xs text-secondary">Nombre de places<input type="number" min="1" step="1" value={newTableCapacity} onChange={(event) => setNewTableCapacity(event.target.value)} className="mt-1 w-full rounded-lg border border-base bg-surface px-3 py-2 text-sm text-primary" /></label>
            <Button type="submit" size="sm" disabled={isCreatingTable}>{isCreatingTable ? 'Création…' : 'Enregistrer'}</Button>
            <Button type="button" variant="secondary" size="sm" disabled={isCreatingTable} onClick={() => setShowCreateTableForm(false)}>Annuler</Button>
            {createTableError && <p role="alert" className="text-xs text-red-400 sm:col-span-4">{createTableError}</p>}
          </form>}
          {orderLocationRefreshFailed && (
            <Button type="button" variant="secondary" disabled={isRefreshingOrderLocations} onClick={() => void refreshOrderLocations()}>
              Réessayer
            </Button>
          )}
          <Button variant="danger" size="sm" type="button" disabled={isLoadingTableOrder || isRefreshingOrderLocations} onClick={() => setShowOrderLocationModal(false)} className="w-auto self-end rounded-md px-3 py-1.5">
            Annuler
          </Button>
        </div>
      </Modal>
      <Modal
        isOpen={occupiedTableOrderDetails !== null}
        onClose={() => setOccupiedTableOrderDetails(null)}
        title={`Commande · Table ${occupiedTableOrderDetails?.tableLabel || ''}`}
        size="md"
      >
        {occupiedTableOrderDetails && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-base bg-surface-2 p-3">
                <p className="text-xs text-muted">Serveur</p>
                <p className="mt-1 font-semibold text-primary">{occupiedTableOrderDetails.creatorName || 'Non renseigné'}</p>
              </div>
              <div className="rounded-lg border border-base bg-surface-2 p-3">
                <p className="text-xs text-muted">Statut</p>
                <p className="mt-1 font-semibold text-primary">
                  {RESTAURANT_ORDER_STATUS_LABELS[occupiedTableOrderDetails.status] || occupiedTableOrderDetails.status}
                </p>
              </div>
            </div>
            {(occupiedTableOrderDetails.clientName || occupiedTableOrderDetails.specialPersonName) && (
              <div className="rounded-lg border border-base bg-surface-2 p-3">
                <p className="text-xs text-muted">Client / chambre</p>
                <p className="mt-1 font-semibold text-primary">
                  {occupiedTableOrderDetails.specialPersonName || occupiedTableOrderDetails.clientName}
                </p>
              </div>
            )}
            {occupiedTableOrderDetails.createdAt && (
              <p className="text-sm text-secondary">Créée le {formatDate(occupiedTableOrderDetails.createdAt)}</p>
            )}
            {occupiedTableOrderDetails.detailsAvailable ? (
              <div>
                <h4 className="mb-2 font-semibold text-primary">Articles commandés</h4>
                {occupiedTableOrderDetails.items?.length ? (
                  <ul className="divide-y divide-border rounded-lg border border-base">
                    {occupiedTableOrderDetails.items.map((item, index) => (
                      <li key={`${item.product_nom}-${index}`} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                        <span className="text-primary">
                          {item.product_nom}
                          {item.cuisson && <span className="ml-1 text-xs text-muted">· {item.cuisson}</span>}
                        </span>
                        <span className="shrink-0 font-semibold text-secondary">×{item.quantite}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="rounded-lg border border-base p-3 text-sm text-secondary">Aucun article dans cette commande.</p>
                )}
                {occupiedTableOrderDetails.total !== undefined && (
                  <p className="mt-3 flex justify-between border-t border-border pt-3 font-semibold text-primary">
                    <span>Total</span>
                    <span>{formatCurrency(occupiedTableOrderDetails.total)}</span>
                  </p>
                )}
              </div>
            ) : (
              <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-300">
                Le détail des articles est disponible pour les commandes en cours de préparation ou prêtes.
              </p>
            )}
            <div className="flex justify-end">
              <Button type="button" variant="secondary" onClick={() => setOccupiedTableOrderDetails(null)}>Fermer</Button>
            </div>
          </div>
        )}
      </Modal>
      <OrderModal
        isOpen={showOrderModal}
        onClose={() => { setShowOrderModal(false); setEditingOrder(null); setSelectedOrderTable(undefined); setSelectedOrderLocation(undefined); }}
        tables={tables}
        products={orderMenuProducts}
        barDrinks={[]}
        categories={categories}
        clients={clients}
        onSubmit={handleAddOrder}
        orderToEdit={editingOrder || undefined}
        initialTableId={selectedOrderTable}
        initialLocation={selectedOrderLocation}
      />
      <ProductModal
        isOpen={showProductModal}
        onClose={() => {
          setShowProductModal(false);
          setEditingProduct(null);
        }}
        onSubmit={editingProduct ? handleUpdateProduct : handleAddProduct}
        products={products}
        categories={categories}
        editingProduct={editingProduct}
      />
    </div>
  );
};
