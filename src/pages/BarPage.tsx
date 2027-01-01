import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { AlertCircle } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { StockManager, CaisseManager } from '../components/StockManager';
import barService, { BAR_HISTORY_EXCLUSIONS_CHANGED_EVENT } from '../services/bar.service';
import * as restaurantService from '../services/restaurantService';
import { BarPaymentAllocation, BarPaymentMethod, BarProduct, BarTable } from '../types/bar.type';
import type { Product as RestaurantProduct } from '../types/restaurant';

// â”€â”€â”€ Layout â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
import { BarHeader } from '../components/Bar/BarHeader';
import { BarStats } from '../components/Bar/BarStats';
import { BarTabs } from '../components/Bar/BarTabs';

// â”€â”€â”€ Data & types â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
import { BAR_TABS, BarTabId } from '../data/Bar.data';
import { CocktailMenu, deduplicateBarProducts } from '../components/Bar/CocktailMenu';
import { BestSellers } from '../components/Bar/BestSellers';
import { BarCommandeView } from '../components/Bar/BarCommande';
import { BarReports } from '../components/Bar/BarReports';
import { MonthlySalesReport } from '../components/Reports/MonthlySalesReport';
import { PafSection } from '../components/Bar/PafSection';
import { BarHistory } from '../components/Bar/BarHistory';
import { BarOrderInventory } from '../components/Bar/BarOrderInventory';
import { BarEquipmentManager } from '../components/Bar/BarEquipmentManager';
import type { BarCommande } from '../types/bar.type';
import type { BarOrderStatus } from '../services/bar.service';
import type { MonthlySalesProduct } from '../types/monthlySales';

import AuthService from '../services/authService';
import { getDefaultTabForRole, isAdmin, isCashier, isBarman, isHostess, parseUserModules } from '../utils/permissions';
import { useToast } from '../context/ToastContext';
import { printOrderInvoice } from '../utils/thermalPrint';
import { onRealtimeChange } from '../services/realtime.service';
import { normalizeVipTableLabel } from '../utils/restaurantTables';
import { normalizeBarTables } from '../utils/barTables';

export const BarPage: React.FC<{ mode?: 'bar' | 'vip' }> = ({ mode = 'bar' }) => {
  const isVipModule = mode === 'vip';
  const [searchParams, setSearchParams] = useSearchParams();
  const currentUser = AuthService.getCurrentUser();
  const userIsAdmin = isAdmin(currentUser);
  const userIsCashier = isCashier(currentUser);
  const userIsBarman = isBarman(currentUser);
  const userIsHostess = isHostess(currentUser);
  const canManageHistoryExclusions = userIsAdmin || String(currentUser?.role || '').trim().toLowerCase() === 'manager';
  const assignedModules = parseUserModules(currentUser?.module);
  // Bar orders can include restaurant menu items (for example pizza and billiards).
  // A cashier assigned to Bar needs the same read-only catalog to ring these items.
  const canLoadRestaurantProducts = !userIsCashier || assignedModules.includes(isVipModule ? 'vip' : 'bar');
  const { showToast } = useToast();
  const previousOrderStatuses = useRef<Record<number, string> | null>(null);
  const alertAudioContext = useRef<AudioContext | null>(null);
  const ordersRequestVersion = useRef(0);
  const historyRequestVersion = useRef(0);
  const dataRequestVersion = useRef(0);
  const [openNewOrderRequested, setOpenNewOrderRequested] = useState(false);

  const [activeTab, setActiveTab] = useState<BarTabId>(() => getDefaultTabForRole('commandes', currentUser?.role) as BarTabId);
  const handleTabChange = (nextTab: BarTabId) => {
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', nextTab);
    nextParams.delete('action');
    setSearchParams(nextParams, { replace: true });
  };

  useEffect(() => {
    const requestedTab = searchParams.get('tab');
    const role = String(currentUser?.role || '').toLowerCase();
    const isVipRestrictedUser = isVipModule && (userIsHostess || userIsCashier);
    const isAllowedVipTab = !isVipRestrictedUser
      || (userIsHostess
        ? requestedTab === 'commandes'
        : ['commandes', 'caisse', 'rapports', 'rapport-vente'].includes(requestedTab || ''));
    const isAllowedTab = isAllowedVipTab && (requestedTab === 'commandes'
      || (requestedTab === 'caisse' && (userIsAdmin || userIsCashier))
      || (isVipModule && userIsCashier && ['rapports', 'rapport-vente'].includes(requestedTab || ''))
      || requestedTab === 'historique'
      || requestedTab === 'inventaire');
    if (isAllowedTab && BAR_TABS.some((tab) => tab.id === requestedTab)) {
      // Lire l'onglet depuis l'URL ne doit pas relancer le handler de clic,
      // qui rÃ©Ã©crit lui-mÃªme les paramÃ¨tres et provoquait des navigations rÃ©pÃ©tÃ©es.
      setActiveTab(requestedTab as BarTabId);
    }

    if (searchParams.get('action') === 'new' && requestedTab === 'commandes'
        && ['admin', 'super_admin', 'superadmin', 'super admin', 'manager', 'water', 'barman', 'hotesse', 'receptioniste', 'caissier', 'caisse', 'serveur'].includes(role)) {
      setOpenNewOrderRequested(true);
    }

    if (searchParams.has('action')) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('action');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams, currentUser?.role, userIsAdmin, userIsCashier, userIsHostess, isVipModule]);

  useEffect(() => {
    if (!isVipModule) return;
    const allowedTabs = userIsHostess
      ? ['commandes']
      : userIsCashier
        ? ['commandes', 'caisse', 'rapports', 'rapport-vente']
        : null;
    if (allowedTabs && !allowedTabs.includes(activeTab)) setActiveTab('commandes');
  }, [activeTab, isVipModule, userIsCashier, userIsHostess]);

  const [cocktails, setCocktails] = useState<BarProduct[]>([]);
  const [restaurantBarProducts, setRestaurantBarProducts] = useState<BarProduct[]>([]);
  const [stockMap, setStockMap] = useState<Record<number, { quantite: number; unite: string }>>({});
  const [tables, setTables] = useState<BarTable[]>([]);
  const [commandes, setCommandes] = useState<BarCommande[]>([]);
  const [archivedOrders, setArchivedOrders] = useState<BarCommande[]>([]);
  const [hiddenBarOrderIds, setHiddenBarOrderIds] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  const orderStatusLabels: Record<string, BarCommande['statut']> = {
    EN_ATTENTE: 'En attente',
    EN_PREPARATION: 'En préparation',
    PRETE: 'Prête',
    SERVIE: 'Servie',
    ENCAISSEE: 'Encaissée',
    ANNULEE: 'Annulée',
  };

  useEffect(() => {
    let isMounted = true;
    const unlockOrderAlerts = () => {
      try {
        const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioContextClass) return;
        const audioContext = alertAudioContext.current || new AudioContextClass();
        alertAudioContext.current = audioContext;
        if (audioContext.state === 'suspended') void audioContext.resume();
      } catch {
        // L'audio peut ne pas etre disponible sur cet appareil.
      }
    };
    const refreshHiddenOrders = () => {
      if (canManageHistoryExclusions) {
        void barService.getBarHistoryExclusions()
          .then((entries) => {
            if (!isMounted) return;
            setHiddenBarOrderIds(new Set(entries
              .filter((entry) => entry.entry_type === 'cash_order')
              .map((entry) => Number(entry.entry_key))
              .filter((id) => Number.isInteger(id) && id > 0)));
          })
          .catch((loadError) => console.error('Erreur chargement des ventes Bar exclues:', loadError));
      } else {
        setHiddenBarOrderIds(new Set());
      }
      void loadOrders();
    };
    refreshHiddenOrders();
    window.addEventListener('pointerdown', unlockOrderAlerts, { once: true });
    window.addEventListener('keydown', unlockOrderAlerts, { once: true });
    window.addEventListener(BAR_HISTORY_EXCLUSIONS_CHANGED_EVENT, refreshHiddenOrders);
    return () => {
      isMounted = false;
      window.removeEventListener('pointerdown', unlockOrderAlerts);
      window.removeEventListener('keydown', unlockOrderAlerts);
      window.removeEventListener(BAR_HISTORY_EXCLUSIONS_CHANGED_EVENT, refreshHiddenOrders);
    };
  }, []);

  const playOrderAlert = () => {
    try {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate([250, 100, 250, 100, 350]);
      }
    } catch {
      // La vibration n'est pas prise en charge ou autorisee sur cet appareil.
    }
    try {
      const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextClass) return;
      const audioContext = alertAudioContext.current || new AudioContextClass();
      alertAudioContext.current = audioContext;
      if (audioContext.state === 'suspended') void audioContext.resume();
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(880, audioContext.currentTime);
      oscillator.frequency.setValueAtTime(660, audioContext.currentTime + 0.2);
      gain.gain.setValueAtTime(0.0001, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.32, audioContext.currentTime + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.65);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start();
      oscillator.stop(audioContext.currentTime + 0.68);
    } catch {
      // Le navigateur peut bloquer l'audio avant une premiÃ¨re interaction.
    }
  };

  const refreshArchivedOrders = async () => {
    const requestVersion = ++historyRequestVersion.current;
    try {
      const history = await barService.getBarHistory(true);
      if (requestVersion !== historyRequestVersion.current) return;
      setArchivedOrders(history.map((order) => ({
        id: Number(order.id),
        client: order.client || '',
        table: Number(order.table || 0),
        moyen_paiement: order.moyen_paiement,
        statut: orderStatusLabels[order.statut] || (order.statut as BarCommande['statut']),
        total: Number(order.total || 0),
        created_at: order.created_at,
        cloture_at: order.cloture_at,
        paid_at: order.paid_at,
        items: (order.items || []).map((item) => ({
          product_id: item.product_id,
          source_module: item.source_module,
          nom: item.nom,
          quantite: Number(item.quantite || 0),
          prix: Number(item.prix || 0),
        })),
      })));
    } catch (historyError) {
      console.warn('Impossible de charger les commandes archivees pour les statistiques Bar:', historyError);
    }
  };

  const loadOrders = async () => {
    const requestVersion = ++ordersRequestVersion.current;
    try {
      const data = await barService.getBarOrders();
      if (requestVersion !== ordersRequestVersion.current) return;
      const nextOrders = Array.isArray(data) ? data.map((order) => ({
        id: order.id,
        client: order.client,
        table: order.table,
        nombre_personnes: order.nombre_personnes,
        moyen_paiement: order.moyen_paiement,
        observation: order.observation,
        statut: orderStatusLabels[order.statut] || (order.statut as BarCommande['statut']),
        total: Number(order.total || 0),
        created_at: order.created_at,
        started_at: order.started_at,
        started_by_nom: order.started_by_nom,
        started_by_prenom: order.started_by_prenom,
        paid_at: order.paid_at,
        paid_by_nom: order.paid_by_nom,
        paid_by_prenom: order.paid_by_prenom,
        created_by: order.created_by ?? null,
        creator_nom: order.creator_nom || null,
        creator_prenom: order.creator_prenom || null,
        creator_role: order.creator_role || null,
        montant_paye: Number(order.montant_paye || 0),
        solde_restant: Number(order.solde_restant ?? order.total ?? 0),
        payments: order.payments || [],
        items: (order.items || []).map((item) => ({
          ...item,
          categorie: item.categorie ?? undefined,
          prix_catalogue: item.prix_catalogue ?? undefined,
        })),
      })) : [];
      if (previousOrderStatuses.current) {
        nextOrders.forEach((order) => {
          const oldStatus = previousOrderStatuses.current?.[order.id];
          if (!oldStatus) {
            showToast(`Nouvelle commande : #${order.id}`, 'info', 8000);
            playOrderAlert();
            return;
          }
          if (oldStatus !== order.statut && ['En prÃ©paration', 'PrÃªte', 'Servie'].includes(order.statut)) {
            const statusMessage = order.statut === 'En prÃ©paration' ? 'Commande dÃ©marrÃ©e' : order.statut === 'PrÃªte' ? 'Commande prÃªte Ã  servir' : 'Commande servie, prÃªte Ã  encaisser';
            showToast(`${statusMessage} : #${order.id}`, 'info', 8000);
            playOrderAlert();
          }
        });
      }
      previousOrderStatuses.current = Object.fromEntries(nextOrders.map((order) => [order.id, order.statut]));
      setCommandes(nextOrders);
    } catch (error) {
      if (requestVersion === ordersRequestVersion.current) {
        console.error('Erreur chargement commandes bar:', error);
      }
    }
  };

  const handleCreateCommande = async ({ client, table, nombre_personnes, moyen_paiement, observation, items, hotel_reservation_id, room_id, room_guest_name, room_account_paid }: { client: string; table: number; nombre_personnes: number; moyen_paiement: BarPaymentMethod; observation?: string; items: BarCommande['items']; hotel_reservation_id?: number | null; room_id?: number | null; room_guest_name?: string | null; room_account_paid?: boolean }) => {
    try {
      const normalizedItems = items
        .map((item) => ({
          product_id: Number(item.product_id ?? 0),
          nom: String(item.nom || '').trim(),
          quantite: Number(item.quantite) || 1,
          prix: Number(item.prix) || 0,
          prix_unitaire: Number(item.prix) || 0,
          source_module: item.source_module || 'BAR',
        }))
        .filter((item) => item.product_id > 0 && item.nom && item.quantite > 0);

      if (!normalizedItems.length) {
        throw new Error('La commande doit contenir au moins un article valide.');
      }

      const safeTable = Number(table) || 0;
      const safeGuestCount = Number(nombre_personnes) || 1;
      const safePayment = String(moyen_paiement || 'ESPECES').trim().toUpperCase() as BarPaymentMethod;

      const createdOrder = await barService.createBarOrder({ client, table: safeTable, nombre_personnes: safeGuestCount, moyen_paiement: safePayment, observation, items: normalizedItems, hotel_reservation_id, room_id, room_guest_name, room_account_paid });
      if (createdOrder) {
        void loadOrders();
        void fetchData();
        setError(null);
        showToast('Commande crÃ©Ã©e avec succÃ¨s.', 'success');
      }
    } catch (error) {
      console.error('Erreur crÃ©ation commande bar:', error);
      const apiError = error as { response?: { data?: { error?: { message?: string } } }; message?: string };
      const message = apiError.response?.data?.error?.message || apiError.message || "La commande bar n'a pas pu Ãªtre crÃ©Ã©e.";
      setError(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleUpdateCommande = async ({ id, client, table, nombre_personnes, moyen_paiement, observation, items, hotel_reservation_id, room_id, room_guest_name, room_account_paid }: { id: number; client: string; table?: number; nombre_personnes: number; moyen_paiement: BarPaymentMethod; observation?: string; items: BarCommande['items']; hotel_reservation_id?: number | null; room_id?: number | null; room_guest_name?: string | null; room_account_paid?: boolean }) => {
    try {
      const normalizedItems = items
        .map((item) => ({
          product_id: Number(item.product_id ?? 0),
          nom: String(item.nom || '').trim(),
          quantite: Number(item.quantite) || 1,
          prix: Number(item.prix) || 0,
          prix_unitaire: Number(item.prix) || 0,
          source_module: item.source_module || 'BAR',
        }))
        .filter((item) => item.product_id > 0 && item.nom && item.quantite > 0);

      if (!normalizedItems.length) {
        throw new Error('La commande doit contenir au moins un article valide.');
      }

      const safeGuestCount = Number(nombre_personnes) || 1;
      const safePayment = String(moyen_paiement || 'ESPECES').trim().toUpperCase() as BarPaymentMethod;

      await barService.updateBarOrder(id, {
        client,
        ...(table !== undefined ? { table: Number(table) || 0 } : {}),
        nombre_personnes: safeGuestCount,
        moyen_paiement: safePayment,
        observation,
        items: normalizedItems,
        hotel_reservation_id,
        room_id,
        room_guest_name,
        room_account_paid,
      });
      void loadOrders();
      void fetchData();
    } catch (error) {
      console.error('Erreur modification commande bar:', error);
      setError("La commande bar n'a pas pu Ãªtre modifiÃ©e.");
      throw error;
    }
  };

  const handleDeleteCommande = async (id: number) => {
    try {
      await barService.deleteBarOrder(id);
      void loadOrders();
    } catch (error) {
      console.error('Erreur suppression commande bar:', error);
      setError("La commande bar n'a pas pu Ãªtre supprimÃ©e.");
      throw error;
    }
  };

  const handleDeleteTicketItem = async (orderId: number, itemId: number) => {
    await barService.deleteBarOrderItem(orderId, itemId);
    void loadOrders();
    void fetchData();
  };

  const handleMergeBarOrders = async (sourceOrderId: number, targetOrderId: number) => {
    try {
      await barService.mergeBarOrders(sourceOrderId, targetOrderId);
      void loadOrders();
    } catch (error: any) {
      console.error('Erreur fusion des factures Bar:', error);
      const message = error?.response?.data?.error?.message || error?.response?.data?.message || 'Les factures nâ€™ont pas pu Ãªtre fusionnÃ©es.';
      setError(message);
      throw new Error(message);
    }
  };

  const handleUpdateStatut = async (id: number, statut: BarOrderStatus, moyenPaiement?: NonNullable<BarCommande['moyen_paiement']>) => {
    try {
      await barService.updateBarOrderStatus(id, statut, moyenPaiement);
      void loadOrders();
      if (statut === 'ENCAISSEE') void refreshArchivedOrders();
    } catch (error: any) {
      console.error('Erreur mise Ã  jour statut commande bar:', error);
      const errorMessage = error?.response?.data?.error?.message
        || error?.response?.data?.message
        || (statut === 'SERVIE'
          ? 'Impossible de servir cette commande. Elle doit dâ€™abord Ãªtre marquÃ©e prÃªte.'
          : "Le statut de la commande bar n'a pas pu Ãªtre mis Ã  jour.");
      setError(errorMessage);
      throw error;
    }
  };

  const handleAppendItemsToTable = async (tableId: number, items: BarCommande['items']) => {
    await barService.appendBarItemsToActiveTable(tableId, items);
    void loadOrders();
    void fetchData();
  };

  const handleEncaisserCommande = async (orderId: number, payments: BarPaymentAllocation[], discountPercent?: number) => {
    await barService.recordBarOrderPayments(orderId, payments, discountPercent);
    void loadOrders();
    void fetchData();
    void refreshArchivedOrders();
  };

  const getBarTableLabel = (tableId: number) => {
    const tableNumber = tables.find((table) => Number(table.id) === Number(tableId))?.numero;
    return tableNumber ? normalizeVipTableLabel(tableNumber) : String(tableId);
  };

  const getOrderCreatorName = (order: BarCommande) =>
    [order.creator_prenom, order.creator_nom].filter(Boolean).join(' ').trim();

  const getOrderPrintContact = (order: BarCommande) => {
    const clientName = String(order.client || '').trim();
    if (clientName && clientName.toLocaleLowerCase('fr-FR') !== 'client anonyme') {
      return { client: clientName, clientLabel: 'Client' };
    }
    const creatorName = getOrderCreatorName(order);
    return creatorName
      ? { client: creatorName, clientLabel: 'Saisie par' }
      : { client: 'Client anonyme', clientLabel: 'Client' };
  };

  const handlePrintBarInvoice = (orderId: number) => {
    const order = commandes.find((commande) => commande.id === orderId);
    if (!order) {
      showToast('La commande est introuvable ; la facture ne peut pas Ãªtre imprimÃ©e.', 'error');
      return;
    }

    const printContact = getOrderPrintContact(order);
    printOrderInvoice({
      module: isVipModule ? 'VIP' : 'BAR',
      orderId: order.id,
      status: order.statut,
      ...printContact,
      table: order.table ? `Table ${getBarTableLabel(order.table)}` : order.observation || 'Sans table',
      date: order.created_at,
      notes: order.observation,
      items: order.items.map((item) => ({
        name: item.nom,
        quantity: item.quantite,
        unitPrice: item.prix,
      })),
      total: order.total,
      discountPercent: Number(order.remise_globale_pourcentage || 0),
    });
  };

  const handleProductAdded = (newProduct: BarProduct) => {
    setCocktails((prev) => [...prev, newProduct]);
  };

  const fetchData = async () => {
    const requestVersion = ++dataRequestVersion.current;
    setError(null);
    try {
      const restaurantProductsPromise = !canLoadRestaurantProducts
        ? Promise.resolve(null)
        : restaurantService.getProducts().catch((error) => {
          console.warn('Impossible de charger les menus Restaurant dans les commandes Bar', error);
          return null;
        });
      const tablesPromise = barService.getBarTables();
      const cocktailsRes = await barService.getBarProducts();
      if (requestVersion !== dataRequestVersion.current) return;
      const cocktailsData = Array.isArray(cocktailsRes) ? cocktailsRes : (cocktailsRes as { data?: BarProduct[] }).data;
      const baseCocktails = (Array.isArray(cocktailsData) ? (cocktailsData as BarProduct[]) : [])
        .filter((product) => product.archived_at == null)
        .filter((product) => isVipModule
          ? Number(product.stock_bar_quantite || 0) > 0
          : product.stock_bar_quantite != null
            || product.stock_bar_product_id != null
            || product.stock_alcool_product_id != null
            || product.stock_frigo_product_id != null
            || product.fridge_product_id != null)
        .map((product) => isVipModule
          ? { ...product, quantite: Number(product.stock_bar_quantite || 0) }
          : product);
      setCocktails(baseCocktails);
      const map: Record<number, { quantite: number; unite: string }> = {};
      baseCocktails.forEach((product) => {
        map[product.id] = {
          quantite: Number(product.quantite ?? product.quantite_stock ?? 0),
          unite: product.unite || 'unités',
        };
      });
      setStockMap(map);

      const [restaurantProductsRes, tablesRes] = await Promise.all([restaurantProductsPromise, tablesPromise]);
      if (requestVersion !== dataRequestVersion.current) return;
      setTables(normalizeBarTables(Array.isArray(tablesRes) ? tablesRes : []));
      const restaurantProducts = restaurantProductsRes?.success && Array.isArray(restaurantProductsRes.data)
        ? restaurantProductsRes.data as Array<RestaurantProduct & { archived_at?: string | null; category_nom?: string }>
        : [];
      setRestaurantBarProducts(restaurantProducts
        .filter((product) => product.archived_at == null && Number(product.actif) === 1 && Number(product.afficher_dans_bar) === 1)
        .map((product) => ({
          id: -Number(product.id),
          restaurant_product_id: Number(product.id),
          source_module: 'RESTAURANT',
          nom: product.nom,
          ingredients: '',
          prix: Number(product.prix_vente || 0),
          categorie: product.category_nom || 'Plats',
          alcool: false,
        })));
    } catch (err) {
      if (requestVersion === dataRequestVersion.current) console.error('Erreur chargement bar:', err);
    }
  };
  const loadBarReportProducts = useCallback(async (): Promise<MonthlySalesProduct[]> => deduplicateBarProducts(
    [...cocktails, ...restaurantBarProducts],
    stockMap,
  ).map((product) => ({
      source_module: product.source_module === 'RESTAURANT' ? 'RESTAURANT' : 'BAR',
      product_id: product.source_module === 'RESTAURANT'
        ? Number(product.restaurant_product_id ?? Math.abs(product.id))
        : product.id,
      produit: product.nom,
      categorie: product.categorie || 'Autre',
    })), [cocktails, restaurantBarProducts, stockMap]);

  useEffect(() => {
    void fetchData();
    void loadOrders();
    void refreshArchivedOrders();
    const refreshOrders = window.setInterval(() => {
      void loadOrders();
    }, 30_000);
    const unsubscribeRealtime = onRealtimeChange(({ module }) => {
      if ([isVipModule ? 'vip' : 'bar', 'restaurant', 'global'].includes(module)) void loadOrders();
      if ([isVipModule ? 'vip' : 'bar', 'restaurant', 'stock', 'alcool', 'global'].includes(module)) void fetchData();
    });
    return () => {
      window.clearInterval(refreshOrders);
      unsubscribeRealtime();
    };
  }, []);

  const filteredCommandes = useMemo(() => commandes.filter((commande) => {
    const search = searchQuery.trim().toLowerCase();
    const matchesSearch = !search
      || String(commande.client || '').toLowerCase().includes(search)
      || String(commande.table || '').toLowerCase().includes(search)
      || String(commande.id).includes(search);
    const matchesStatus = !filterStatus
      || String(commande.statut).toUpperCase().replaceAll(' ', '_') === filterStatus;
    return matchesSearch && matchesStatus;
  }), [commandes, searchQuery, filterStatus]);
  const statsCommandes = useMemo(() => {
    const statsOrdersById = new Map<number, BarCommande>();
    archivedOrders.forEach((order) => statsOrdersById.set(Number(order.id), order));
    commandes.forEach((order) => {
      if (!hiddenBarOrderIds.has(Number(order.id))) statsOrdersById.set(Number(order.id), order);
    });
    return [...statsOrdersById.values()];
  }, [archivedOrders, commandes, hiddenBarOrderIds]);
  const displayedActiveOrderCount = useMemo(() => filteredCommandes.filter((commande) => {
    const normalizedStatus = commande.statut.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    return !['ENCAISSEE', 'ANNULEE'].includes(normalizedStatus);
  }).length, [filteredCommandes]);
  const barOrderProducts = useMemo(
    () => deduplicateBarProducts([...cocktails, ...restaurantBarProducts], stockMap),
    [cocktails, restaurantBarProducts, stockMap],
  );

  return (
    <div className="space-y-6">
      <BarHeader
        title={isVipModule ? 'VIP' : 'Bar & Lounge'}
        subtitle={isVipModule ? 'Commandes VIP avec les articles du Bar' : undefined}
        compact={activeTab === 'bar'}
      />

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {!userIsBarman && !userIsHostess && (
        <div>
          <BarStats commandes={statsCommandes} stockMap={stockMap} compact={activeTab === 'bar'} displayedOrdersCount={displayedActiveOrderCount} />
        </div>
      )}

      {activeTab !== 'bar' && (
        <div className="flex w-full flex-col gap-3 sm:flex-row">
          <input
            type="text"
            placeholder="Rechercher..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="h-10 flex-1 rounded-xl border border-base bg-surface-2 px-4 pl-9 text-sm text-primary placeholder:text-subtle outline-none"
          />
          <select
            value={filterStatus}
            onChange={(event) => setFilterStatus(event.target.value)}
            className="h-10 w-full rounded-xl border border-base bg-surface-2 px-4 text-sm text-primary outline-none sm:w-48"
          >
            <option value="">Tous les statuts</option>
            <option value="EN_ATTENTE">En attente</option>
            <option value="EN_PREPARATION">En prÃ©paration</option>
            <option value="PRETE">PrÃªte</option>
            <option value="SERVIE">Servie</option>
            <option value="ENCAISSEE">PayÃ©e</option>
          </select>
        </div>
      )}

      <div>
        <BarTabs activeTab={activeTab} onTabChange={handleTabChange} compact={activeTab === 'bar'} moduleName={isVipModule ? 'VIP' : 'Bar'} />
      </div>

      {!userIsCashier && activeTab === 'bar' && (
        <div className="space-y-6">
          <div>
            <CocktailMenu
              cocktails={barOrderProducts}
              stockMap={stockMap}
              onStockUpdate={fetchData}
              onProductAdded={handleProductAdded}
              userIsAdmin={userIsAdmin}
              compact
            />
          </div>
          <div className="lg:hidden">
            <BestSellers commandes={commandes} />
          </div>
          <details className="hidden rounded-xl border border-base bg-surface px-4 py-2 lg:block lg:shrink-0">
            <summary className="cursor-pointer text-sm font-semibold text-primary">Meilleures ventes</summary>
            <div className="mt-3 max-h-48 overflow-y-auto">
              <BestSellers commandes={commandes} showTitle={false} />
            </div>
          </details>
        </div>
      )}

      {userIsAdmin && activeTab === 'equipement' && <BarEquipmentManager />}

      {activeTab === 'commandes' && (
        <BarCommandeView
          visible
          openNewOrder={openNewOrderRequested}
          onNewOrderOpened={() => setOpenNewOrderRequested(false)}
          commandes={filteredCommandes}
          onCreateCommande={handleCreateCommande}
          onUpdateCommande={handleUpdateCommande}
          onDeleteCommande={handleDeleteCommande}
          onDeleteTicketItem={handleDeleteTicketItem}
          onMergeCommandes={handleMergeBarOrders}
          onUpdateStatut={handleUpdateStatut}
          onUpdateItemStatus={async (itemId, status) => {
            await barService.updateBarOrderItemStatus(itemId, status);
            void loadOrders();
          }}
          onAppendItemsToTable={handleAppendItemsToTable}
          onEncaisserCommande={handleEncaisserCommande}
          onPrintInvoice={handlePrintBarInvoice}
          cocktails={barOrderProducts}
          stockMap={stockMap}
          moduleName={isVipModule ? 'VIP' : 'BAR'}
          realtimeModule={isVipModule ? 'vip' : 'bar'}
        />
      )}

      {activeTab === 'paf' && <PafSection />}

      {activeTab === 'stock' && (
        <StockManager
          module={isVipModule ? 'vip' : 'bar'}
          categories={['Spiritueux', 'Vins', 'BiÃ¨res', 'Soft', 'Sirop', 'Champagne', 'Autre']}
        />
      )}

      {activeTab === 'rapports' && <BarReports commandes={commandes} stock={Object.entries(stockMap).map(([product_id, value]) => ({ id: Number(product_id), product_id: Number(product_id), location_id: 0, quantite: value.quantite, unite: value.unite, product_nom: cocktails.find((cocktail) => cocktail.id === Number(product_id))?.nom || '', product_categorie: cocktails.find((cocktail) => cocktail.id === Number(product_id))?.categorie || '', location_nom: 'Bar' }))} />}

      {activeTab === 'rapport-vente' && (
        <MonthlySalesReport
          moduleName={isVipModule ? 'VIP Â· Bar & Lounge' : 'Bar & Lounge'}
          salesBasis="ventes encaissÃ©es uniquement"
          realtimeModule={isVipModule ? 'vip' : 'bar'}
          loadMonthlySales={barService.getMonthlySalesReport}
          loadProducts={loadBarReportProducts}
        />
      )}

      {activeTab === 'historique' && <BarHistory />}

      {activeTab === 'inventaire' && <BarOrderInventory />}

      {(userIsAdmin || userIsCashier) && activeTab === 'caisse' && (
        <div className="w-full">
          <CaisseManager
            module={isVipModule ? 'vip' : 'bar'}
            categories={isVipModule ? ['Ventes VIP', 'Stock VIP', 'Personnel', 'Ã‰vÃ©nement', 'Autre'] : ['Ventes Bar', 'Stock', 'Personnel', 'Ã‰vÃ©nement', 'Autre']}
            title={isVipModule ? 'Caisse VIP' : 'Caisse Bar & Lounge'}
            gradient="from-accent to-accent-2"
            pendingOrders={commandes.filter((commande) =>
              commande.statut === 'Servie'
              && String(commande.observation || '').trim().toUpperCase() !== 'CHAMBRE'
              && !Number(commande.hotel_reservation_id)
              && !Number(commande.room_id)
            ).map((commande) => ({
              id: commande.id,
              client: getOrderPrintContact(commande).client,
              creator: getOrderCreatorName(commande),
              table: commande.table ? getBarTableLabel(commande.table) : undefined,
              total: commande.total,
              created_at: commande.created_at,
              nombre_personnes: commande.nombre_personnes,
              moyen_paiement: commande.moyen_paiement,
              solde_restant: commande.solde_restant,
              montant_paye: commande.montant_paye,
              payments: commande.payments,
              items: commande.items,
            }))}
            allOrders={commandes.filter((commande) => String(commande.statut || '')
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .trim()
              .toUpperCase() !== 'ANNULEE').map((commande) => ({
              id: commande.id,
              client: getOrderPrintContact(commande).client,
              creator: getOrderCreatorName(commande),
              table: commande.table ? getBarTableLabel(commande.table) : undefined,
              total: commande.total,
              statut: commande.statut,
              observation: commande.observation,
              hotel_reservation_id: commande.hotel_reservation_id,
              room_id: commande.room_id,
              moyen_paiement: commande.moyen_paiement,
              solde_restant: commande.solde_restant,
              montant_paye: commande.montant_paye,
              payments: commande.payments,
              created_at: commande.created_at,
              items: commande.items.map((item) => ({
                nom: item.nom,
                quantite: item.quantite,
                prix: item.prix,
                categorie: cocktails.find((product) => product.id === item.product_id)?.categorie || 'Autre',
              })),
            }))}
            onEncaisserCommande={async (orderId, payments) => {
              if (!Array.isArray(payments)) throw new Error('Un paiement dÃ©taillÃ© est requis pour encaisser cette commande.');
              await handleEncaisserCommande(orderId, payments);
            }}
            onInvoiceOrder={handlePrintBarInvoice}
            onCloseAllOrders={async (orderIds) => {
              await barService.closeAllBarOrders(orderIds);
            }}
            onRefresh={async () => {
              await Promise.all([loadOrders(), fetchData()]);
            }}
          />
        </div>
      )}
    </div>
  );
};
