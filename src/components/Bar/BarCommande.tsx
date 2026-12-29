import React, { useEffect, useRef, useState } from 'react';
import type { BarCommande, BarTable, BarProduct } from '../../types/bar.type';
import { formatCurrency, formatDate } from '../../utils/data';
import { openPrintWindow, printOrderReceipt, printOrderTicket } from '../../utils/thermalPrint';
import api from '../../lib/api';
import barService from '../../services/bar.service';
import { BAR_COMMANDES_ACTIONS } from '../../data/Bar.data';
import { Badge, Button, Input, Modal, Select } from '../UI';
import { Plus, Printer, XCircle, ChefHat, CheckCircle2, DollarSign, AlertTriangle, Gift, Dices, Hotel, MapPin, Pencil, ArrowLeftRight } from 'lucide-react';
import { clientService, type Client } from '../../services/client.service';
import { reservationService } from '../../services/reservation.service';
import AuthService from '../../services/authService';
import { BarOrderPaymentModal, type BarPaymentAllocation } from './BarOrderPaymentModal';
import { isAdmin, isCashier, isBarman, isHostess, isManager } from '../../utils/permissions';
import { isVipRestaurantTable, normalizeVipTableLabel } from '../../utils/restaurantTables';
import { normalizeBarTables } from '../../utils/barTables';
import { applyAccompanimentPricing, hasOrderedNonAccompaniment, isAccompanimentCategory, isAccompanimentMenuCategory } from '../../utils/accompanimentPricing';
import { getOrderSubtotal } from '../../utils/orderItemDiscount';
import { onRealtimeChange } from '../../services/realtime.service';
import { isFoodBarProduct } from './CocktailMenu';
import './BarCommande.css';


interface Props {
  openNewOrder?: boolean;
  onNewOrderOpened?: () => void;
  commandes: BarCommande[];
  onCreateCommande?: (commande: { client: string; table: number; nombre_personnes: number; moyen_paiement: NonNullable<BarCommande['moyen_paiement']>; observation?: string; items: BarCommande['items']; hotel_reservation_id?: number | null; room_id?: number | null; room_guest_name?: string | null; room_account_paid?: boolean }) => Promise<void> | void;
  onUpdateCommande?: (commande: { id: number; client: string; table?: number; nombre_personnes: number; moyen_paiement: NonNullable<BarCommande['moyen_paiement']>; observation?: string; items: BarCommande['items']; hotel_reservation_id?: number | null; room_id?: number | null; room_guest_name?: string | null; room_account_paid?: boolean }) => Promise<void> | void;
  onDeleteCommande?: (id: number) => Promise<void> | void;
  onDeleteTicketItem?: (orderId: number, itemId: number) => Promise<void>;
  onMergeCommandes?: (sourceOrderId: number, targetOrderId: number) => Promise<void> | void;
  onUpdateStatut?: (id: number, statut: BarCommande['statut'], moyenPaiement?: NonNullable<BarCommande['moyen_paiement']>) => Promise<void> | void;
  onUpdateItemStatus?: (itemId: number, statut: 'PRETE' | 'SERVIE') => Promise<void>;
  onAppendItemsToTable?: (tableId: number, items: BarCommande['items']) => Promise<void> | void;
  onEncaisserCommande?: (id: number, payments: BarPaymentAllocation[], discountPercent?: number) => Promise<void> | void;
  onPrintInvoice?: (id: number) => void;
  cocktails?: BarProduct[];
  stockMap?: Record<number, { quantite: number; unite: string }>;
  visible?: boolean;
  moduleName?: 'BAR' | 'VIP';
  realtimeModule?: 'bar' | 'vip';
}

const statusClasses: Record<string, { label: string; variant: string }> = {
  'En attente': { label: 'En attente', variant: 'warning' },
  'En préparation': { label: 'En cours', variant: 'info' },
  'Prête': { label: 'Prête', variant: 'success' },
  'Servie': { label: 'Servie', variant: 'success' },
  'Encaissée': { label: 'Encaissée', variant: 'accent' },
  'Annulée': { label: 'Annulée', variant: 'danger' },
};

const getProductKey = (sourceModule: string, productId: number) => `${sourceModule}:${productId}`;
const isClosedBarOrder = (status: string) =>
  ['ENCAISSEE', 'CLOTUREE', 'ANNULEE'].includes(
    String(status).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
  );

type OrderLocationOption = {
  kind: 'table' | 'special';
  label: string;
  tableId: number;
};

type BarOrderDraft = {
  client: string;
  table: string;
  nombrePersonnes: string;
  moyenPaiement: NonNullable<BarCommande['moyen_paiement']>;
  remiseGlobalePourcentage: string;
  selectedLocation: OrderLocationOption | null;
  selectedItems: BarCommande['items'];
  specialPersonName: string;
  pokerActivePerson: string;
  pokerPeople: string[];
  pokerOrders: Record<string, BarCommande['items']>;
};

type OccupiedBarTableDetails = {
  tableLabel: string;
  isLoading: boolean;
  creatorName?: string;
  client?: string | null;
  roomGuestName?: string | null;
  roomLabel?: string | null;
  status?: string;
  detailsAvailable?: boolean;
  createdAt?: string;
  total?: number;
  items?: Array<{ product_nom: string; quantite: number; unite_consommation?: string | null; consommation?: string | null }>;
  error?: string;
};

const BAR_ORDER_STATUS_LABELS: Record<string, string> = {
  EN_ATTENTE: 'En attente',
  EN_PREPARATION: 'En préparation',
  PRETE: 'Prête',
  SERVIE: 'Servie',
};

const BAR_ORDER_EDIT_STATUS_LABELS: Record<string, BarCommande['statut']> = {
  EN_ATTENTE: 'En attente',
  EN_PREPARATION: 'En préparation',
  PRETE: 'Prête',
  SERVIE: 'Servie',
};

const BAR_STAFF_ROLE_STYLES: Record<string, { label: string; tile: string }> = {
  hotesse: { label: 'Hôtesse', tile: 'border-emerald-600 bg-emerald-500/40 hover:border-emerald-500 hover:bg-emerald-500/50' },
  caisse: { label: 'Caissier', tile: 'border-red-600 bg-red-500/40 hover:border-red-500 hover:bg-red-500/50' },
  caissier: { label: 'Caissier', tile: 'border-red-600 bg-red-500/40 hover:border-red-500 hover:bg-red-500/50' },
  barman: { label: 'Barman', tile: 'border-violet-600 bg-violet-500/40 hover:border-violet-500 hover:bg-violet-500/50' },
  water: { label: 'Water', tile: 'border-cyan-600 bg-cyan-500/40 hover:border-cyan-500 hover:bg-cyan-500/50' },
  manager: { label: 'Manager', tile: 'border-amber-600 bg-amber-500/40 hover:border-amber-500 hover:bg-amber-500/50' },
  admin: { label: 'Administrateur', tile: 'border-slate-500 bg-slate-400/40 hover:border-slate-400 hover:bg-slate-400/50' },
};
const DEFAULT_BAR_STAFF_STYLE = {
  label: 'Personnel',
  tile: 'border-amber-600 bg-amber-500/40 hover:border-amber-500 hover:bg-amber-500/50',
};

function getBarOrderDraftKey(userId: number | string | undefined, location: OrderLocationOption | null, moduleName: string) {
  if (userId == null || !location) return null;
  const scope = location.kind === 'table'
    ? `table-${location.tableId}`
    : `special-${encodeURIComponent(location.label.trim().toLowerCase())}`;
  return `hda.${moduleName.toLowerCase()}.order-draft.v2:${userId}:${scope}`;
}

function parseBarOrderDraft(serialized: string): BarOrderDraft | null {
  try {
    const value = JSON.parse(serialized);
    const location = value?.selectedLocation;
    if (!value || typeof value !== 'object' || !Array.isArray(value.selectedItems)) return null;
    if (!location || !['table', 'special'].includes(location.kind)
      || typeof location.label !== 'string'
      || !Number.isFinite(Number(location.tableId))) return null;
    if (!value.selectedItems.every((item: any) => (
      typeof item?.nom === 'string'
      && Number.isFinite(Number(item.quantite))
      && Number(item.quantite) > 0
      && Number.isFinite(Number(item.prix))
    ))) return null;
    return {
      client: typeof value.client === 'string' ? value.client : '',
      table: typeof value.table === 'string' ? value.table : '',
      nombrePersonnes: typeof value.nombrePersonnes === 'string' ? value.nombrePersonnes : '1',
      moyenPaiement: value.moyenPaiement || 'ESPECES',
      remiseGlobalePourcentage: String(value.remiseGlobalePourcentage || '0'),
      selectedLocation: location,
      selectedItems: value.selectedItems,
      specialPersonName: typeof value.specialPersonName === 'string' ? value.specialPersonName : '',
      pokerActivePerson: typeof value.pokerActivePerson === 'string' ? value.pokerActivePerson : '',
      pokerPeople: Array.isArray(value.pokerPeople) ? value.pokerPeople : [],
      pokerOrders: value.pokerOrders && typeof value.pokerOrders === 'object' ? value.pokerOrders : {},
    };
  } catch {
    return null;
  }
}

export const BarCommandeView: React.FC<Props> = ({
  openNewOrder = false,
  onNewOrderOpened,
  commandes,
  onCreateCommande,
  onUpdateCommande,
  onDeleteCommande,
  onDeleteTicketItem,
  onMergeCommandes,
  onUpdateStatut,
  onUpdateItemStatus,
  onAppendItemsToTable,
  onEncaisserCommande,
  onPrintInvoice,
  cocktails = [],
  stockMap = {},
  visible = true,
  moduleName = 'BAR',
  realtimeModule = 'bar',
}) => {
  const currentUser = AuthService.getCurrentUser();
  const userIsAdmin = isAdmin(currentUser);
  const userIsCroupier = currentUser?.role?.toLowerCase() === 'croupier';
  const canPrintTicket = currentUser?.role?.toLowerCase() !== 'hotesse';
  const canPrintInvoice = isAdmin(currentUser) || isCashier(currentUser) || isManager(currentUser) || userIsCroupier;
  const userIsHostess = isHostess(currentUser);
  const canEncaisser = isAdmin(currentUser) || isCashier(currentUser) || isManager(currentUser) || userIsCroupier;
  const userIsCashier = isCashier(currentUser);
  const canMergeOrders = userIsCashier || userIsAdmin || userIsCroupier;
  const userIsReceptionist = currentUser?.role?.toLowerCase() === 'receptioniste';
  const isOrderOwnerRole = userIsHostess;
  const canStartOrder = isAdmin(currentUser) || isManager(currentUser) || userIsReceptionist || userIsCroupier || isBarman(currentUser) || userIsHostess || userIsCashier;
  const handleUpdateItemStatus = async (itemId: number, statut: 'PRETE' | 'SERVIE') => {
    if (!onUpdateItemStatus || updatingItemId !== null) return;
    setUpdatingItemId(itemId);
    try {
      await onUpdateItemStatus(itemId, statut);
      setDetailsOrder((current) => current ? {
        ...current,
        statut: statut === 'PRETE' ? 'Pr\u00eate' : current.statut,
        items: current.items.map((item) => item.id !== itemId ? item : {
          ...item,
          statut_traitement: statut,
          ...(statut === 'PRETE' ? { ready_at: new Date().toISOString(), ready_by_nom: currentUser?.nom, ready_by_prenom: currentUser?.prenom } : { served_at: new Date().toISOString(), served_by_nom: currentUser?.nom, served_by_prenom: currentUser?.prenom }),
        }),
      } : current);
      setItemStatusError(null);
    } catch (error: any) {
      const message = error?.response?.data?.message || error?.response?.data?.error?.message || error?.message || 'Unable to update this item status.';
      setItemStatusError(message);
      setFeedback({ type: 'error', message });
    } finally {
      setUpdatingItemId(null);
    }
  };
  const canUpdateItemStatus = isAdmin(currentUser) || isCashier(currentUser) || isBarman(currentUser) || userIsCroupier;
  const canCreateCommande = isAdmin(currentUser) || isBarman(currentUser) || userIsHostess || isManager(currentUser) || userIsCashier || userIsReceptionist || userIsCroupier;
  const canModifyCommande = canCreateCommande;
  const canDeleteCommande = isAdmin(currentUser);
  const canCancelOrder = (commande: BarCommande) => {
    const role = currentUser?.role?.toLowerCase();
    const hasActivePayments = Number(commande.montant_paye || 0) > 0
      || (commande.payments || []).some((payment) => Number(payment.montant) > 0 && !payment.is_reversed && !payment.reversal_of_payment_id);
    if (hasActivePayments || ['Encaissée', 'Annulée'].includes(commande.statut)) return false;
    if (role === 'admin' || role === 'manager' || role === 'croupier') return true;
    return false;
  };
  const canDeleteOrder = (commande: BarCommande) =>
    canDeleteCommande
    && commande.statut !== 'Encaissée'
    && Number(commande.montant_paye || 0) <= 0
    && !(commande.payments?.length);
  const canDeleteTicketItem = isAdmin(currentUser) || isManager(currentUser);
  const canAdjustTicketQuantity = isAdmin(currentUser) || isManager(currentUser);
  const canIncreaseTicketQuantity = canModifyCommande;
  const currentUserId = currentUser?.id_admin ?? currentUser?.id;
  const currentUserRole = currentUser?.role?.toLowerCase() || '';
  const ownsOrder = (order: Pick<BarCommande, 'created_by'>) => {
    const userId = Number(currentUserId);
    return Number.isSafeInteger(userId) && userId > 0 && Number(order.created_by) === userId;
  };
  const canAccessActiveOrder = (order: Pick<BarCommande, 'created_by'>) => (
    isOrderOwnerRole
      ? ownsOrder(order)
      : ['admin', 'manager', 'caisse', 'caissier', 'croupier', 'barman', 'water'].includes(currentUserRole)
  );
  const [localCommandes, setLocalCommandes] = useState<BarCommande[]>(commandes);

  useEffect(() => {
    setLocalCommandes(commandes);
    void loadTables();
  }, [commandes]);

  const [client, setClient] = useState('');
  const [clients, setClients] = useState<Client[]>([]);
  const [chamberReservationOptions, setChamberReservationOptions] = useState<Array<{ value: string; label: string; reservationId: number; clientId: number | null; roomId: number | null; roomLabel: string }>>([]);
  const [chamberReservationSearch, setChamberReservationSearch] = useState('');
  const [selectedChamberRoomLabel, setSelectedChamberRoomLabel] = useState<string>('');
  const [showChamberSuggestions, setShowChamberSuggestions] = useState(false);
  const [isLoadingClients, setIsLoadingClients] = useState(false);
  const [table, setTable] = useState('');
  const [nombrePersonnes, setNombrePersonnes] = useState('1');
  const [moyenPaiement, setMoyenPaiement] = useState<NonNullable<BarCommande['moyen_paiement']>>('ESPECES');
  const [remiseGlobalePourcentage, setRemiseGlobalePourcentage] = useState('0');
  const [tables, setTables] = useState<BarTable[]>([]);
  const [occupiedTableOwners, setOccupiedTableOwners] = useState<Record<number, { name: string; role: string; createdBy: number | null }>>({});
  const [showCreateTableForm, setShowCreateTableForm] = useState(false);
  const [newTableNumber, setNewTableNumber] = useState('T17');
  const [newTableCapacity, setNewTableCapacity] = useState('4');
  const [isCreatingTable, setIsCreatingTable] = useState(false);
  const [createTableError, setCreateTableError] = useState('');
  const [isRefreshingTables, setIsRefreshingTables] = useState(false);
  const [tableRefreshFailed, setTableRefreshFailed] = useState(false);
  const [tableRefreshError, setTableRefreshError] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isLocationSelectionOpen, setIsLocationSelectionOpen] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState<OrderLocationOption | null>(null);
  const draftKey = getBarOrderDraftKey(currentUserId, selectedLocation, moduleName);
  const [occupiedTableDetails, setOccupiedTableDetails] = useState<OccupiedBarTableDetails | null>(null);
  const [paymentOrder, setPaymentOrder] = useState<BarCommande | null>(null);
  const [detailsOrder, setDetailsOrder] = useState<BarCommande | null>(null);
  const [updatingItemId, setUpdatingItemId] = useState<number | null>(null);
  const [itemStatusError, setItemStatusError] = useState<string | null>(null);
  const [isAppendingToActiveOrder, setIsAppendingToActiveOrder] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [draftStorageError, setDraftStorageError] = useState<string | null>(null);
  const [isEditingOrder, setIsEditingOrder] = useState(false);
  const [isChangingOrderLocation, setIsChangingOrderLocation] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState<number | null>(null);
  const [selectedItems, setSelectedItems] = useState<BarCommande['items']>([]);
  const [originalEditQuantities, setOriginalEditQuantities] = useState<Record<string, number>>({});
  const [searchTerm, setSearchTerm] = useState('');
  const [menuCategory, setMenuCategory] = useState('Toutes');
  const [menuSubcategory, setMenuSubcategory] = useState('Toutes');
  const [commandeSearchTerm, setCommandeSearchTerm] = useState('');
  const [specialPersonName, setSpecialPersonName] = useState('');
  const [pokerActivePerson, setPokerActivePerson] = useState('');
  const [pokerPeople, setPokerPeople] = useState<string[]>([]);
  const [pokerOrders, setPokerOrders] = useState<Record<string, BarCommande['items']>>({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [pendingDeleteOrder, setPendingDeleteOrder] = useState<BarCommande | null>(null);
  const [mergeSelectionIds, setMergeSelectionIds] = useState<number[]>([]);
  const [mergeDialogOpen, setMergeDialogOpen] = useState(false);
  const [mergeTargetOrderId, setMergeTargetOrderId] = useState<number | null>(null);
  const [mergingOrders, setMergingOrders] = useState(false);
  const [mergeError, setMergeError] = useState('');
  const [mergeSuccess, setMergeSuccess] = useState('');
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const draftClearPendingRef = useRef(false);
  const [draftClearRevision, setDraftClearRevision] = useState(0);

  const hasDraftContent = selectedItems.length > 0
    || Boolean(client.trim() || specialPersonName.trim() || pokerActivePerson)
    || pokerPeople.length > 0
    || Object.keys(pokerOrders).length > 0
    || nombrePersonnes !== '1'
    || moyenPaiement !== 'ESPECES'
    || Number(remiseGlobalePourcentage) > 0;

  const makeDraft = (): BarOrderDraft => ({
    client,
    table,
    nombrePersonnes,
    moyenPaiement,
    remiseGlobalePourcentage,
    selectedLocation,
    selectedItems,
    specialPersonName,
    pokerActivePerson,
    pokerPeople,
    pokerOrders,
  });

  const persistDraft = (key: string | null, draft: BarOrderDraft) => {
    if (!key) return false;
    try {
      if (draft.selectedItems.length > 0
        || Boolean(draft.client.trim() || draft.specialPersonName.trim() || draft.pokerActivePerson)
        || draft.pokerPeople.length > 0
        || Object.keys(draft.pokerOrders).length > 0
        || draft.nombrePersonnes !== '1'
        || draft.moyenPaiement !== 'ESPECES'
        || Number(draft.remiseGlobalePourcentage) > 0) {
        localStorage.setItem(key, JSON.stringify(draft));
      } else {
        localStorage.removeItem(key);
      }
      setDraftStorageError(null);
      return true;
    } catch {
      setDraftStorageError('Impossible de sauvegarder le brouillon Bar sur cet appareil.');
      return false;
    }
  };

  useEffect(() => {
    if (isEditingOrder) {
      setDraftRestored(true);
      return;
    }
    if (!draftKey || !selectedLocation) {
      setDraftRestored(true);
      return;
    }

    try {
      let serialized = localStorage.getItem(draftKey);
      if (!serialized && currentUserId != null && moduleName === 'BAR') {
        const legacyKey = `hda.bar.order-draft.v1:${currentUserId}`;
        const legacySerialized = localStorage.getItem(legacyKey);
        const legacyDraft = legacySerialized ? parseBarOrderDraft(legacySerialized) : null;
        const legacyMatchesLocation = legacyDraft
          && Number(legacyDraft.selectedLocation?.tableId) === Number(selectedLocation.tableId)
          && legacyDraft.selectedLocation?.kind === selectedLocation.kind
          && legacyDraft.selectedLocation?.label === selectedLocation.label
          && legacyDraft.table === String(selectedLocation.tableId);
        if (legacySerialized && legacyMatchesLocation) {
          localStorage.setItem(draftKey, legacySerialized);
          localStorage.removeItem(legacyKey);
          serialized = legacySerialized;
        }
      }
      if (serialized) {
        const draft = parseBarOrderDraft(serialized);
        const matchesLocation = draft
          && Number(draft.selectedLocation?.tableId) === Number(selectedLocation.tableId)
          && draft.selectedLocation?.kind === selectedLocation.kind
          && draft.selectedLocation?.label === selectedLocation.label
          && draft.table === String(selectedLocation.tableId);
        if (!matchesLocation) {
          localStorage.removeItem(draftKey);
        } else {
          setClient(draft.client);
          setTable(draft.table);
          setNombrePersonnes(draft.nombrePersonnes);
          setMoyenPaiement(draft.moyenPaiement);
          setRemiseGlobalePourcentage(draft.remiseGlobalePourcentage || '0');
          setSelectedItems(draft.selectedItems);
          setSpecialPersonName(draft.specialPersonName);
          setPokerActivePerson(draft.pokerActivePerson);
          setPokerPeople(draft.pokerPeople);
          setPokerOrders(draft.pokerOrders);
          setDraftNotice('Le brouillon de commande Bar a été restauré pour cet emplacement.');
        }
      }
      setDraftStorageError(null);
    } catch {
      setDraftStorageError('La sauvegarde locale du brouillon Bar est inaccessible sur cet appareil.');
    } finally {
      setDraftRestored(true);
    }
  }, [currentUserId, draftKey, isEditingOrder, selectedLocation]);

  useEffect(() => {
    if (!draftRestored || !draftKey || isEditingOrder) return;
    if (draftClearPendingRef.current) {
      draftClearPendingRef.current = false;
      return;
    }
    if (!persistDraft(draftKey, makeDraft())) {
      setDraftStorageError('Impossible de sauvegarder automatiquement le brouillon Bar sur cet appareil.');
    }
  }, [
    draftRestored, draftKey, isEditingOrder, client, table, nombrePersonnes, moyenPaiement,
    remiseGlobalePourcentage, selectedLocation, selectedItems, specialPersonName, pokerActivePerson, pokerPeople, pokerOrders,
    draftClearRevision,
  ]);

  const getSelectedProductQuantity = (sourceModule: string, productId: number) =>
    selectedItems
      .filter((item) => (item.source_module || 'BAR') === sourceModule && Number(item.product_id) === productId)
      .reduce((total, item) => total + Number(item.quantite || 0), 0);

  const resolveReservationClientLabel = (reservation: any) => {
    const firstName = String(reservation?.client?.prenom ?? reservation?.client_prenom ?? reservation?.prenom ?? '').trim();
    const lastName = String(reservation?.client?.nom ?? reservation?.client_nom ?? reservation?.nom ?? '').trim();

    if (firstName || lastName) {
      return [firstName, lastName].filter(Boolean).join(' ');
    }

    const reservationId = Number(reservation?.id ?? reservation?.client_id ?? 0);
    if (reservationId > 0) {
      return `Client #${reservationId}`;
    }

    return 'Client chambre';
  };

  const loadTables = async () => {
    try {
      const data = await barService.getBarTables();
      const tablesList = Array.isArray(data) ? data : (data as { data?: BarTable[] }).data ?? [];
      const normalizedTables = normalizeBarTables(tablesList);
      setTables(normalizedTables);
      setTableRefreshFailed(false);
      setTableRefreshError('');
      return normalizedTables;
    } catch (error) {
      console.error('Erreur chargement tables bar:', error);
      setTableRefreshFailed(true);
      const requestError = error as {
        message?: string;
        response?: { data?: { error?: { message?: string }; message?: string } };
      };
      setTableRefreshError(
        requestError.response?.data?.error?.message
        || requestError.response?.data?.message
        || requestError.message
        || ''
      );
      return null;
    }
  };

  const handleCreateBarTable = async (event: React.FormEvent) => {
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
      await barService.createBarTable({ numero, capacite });
      await loadTables();
      setShowCreateTableForm(false);
    } catch (error) {
      setCreateTableError(error instanceof Error ? error.message : 'Impossible de créer cette table.');
    } finally {
      setIsCreatingTable(false);
    }
  };

  useEffect(() => {
    void loadTables();
    const refreshTimer = window.setInterval(() => void loadTables(), 30_000);
    const unsubscribeRealtime = onRealtimeChange(({ module }) => {
      if ([realtimeModule, 'restaurant', 'global'].includes(module)) void loadTables();
    });
    return () => {
      window.clearInterval(refreshTimer);
      unsubscribeRealtime();
    };
  }, []);

  useEffect(() => {
    if (!isLocationSelectionOpen) return;
    const occupiedTables = tables.filter((tableItem) => ['OCCUPEE', 'EN_COURS'].includes(String(tableItem.statut).toUpperCase()));
    if (!occupiedTables.length) {
      setOccupiedTableOwners({});
      return;
    }
    let cancelled = false;
    void Promise.all(occupiedTables.map(async (tableItem) => {
      try {
        const order = await barService.getBarActiveOrderByTable(tableItem.id);
        const name = [order?.creator_prenom, order?.creator_nom].filter(Boolean).join(' ').trim();
        return [tableItem.id, name ? { name, role: order?.creator_role || '', createdBy: Number(order?.created_by) || null } : null] as const;
      } catch {
        return [tableItem.id, null] as const;
      }
    })).then((owners) => {
      if (cancelled) return;
      const nextOwners: Record<number, { name: string; role: string; createdBy: number | null }> = {};
      owners.forEach(([tableId, owner]) => { if (owner) nextOwners[tableId] = owner; });
      setOccupiedTableOwners(nextOwners);
    });
    return () => { cancelled = true; };
  }, [isLocationSelectionOpen, tables]);

  const resetModal = () => {
    setClient('');
    setTable('');
    setNombrePersonnes('1');
    setMoyenPaiement('ESPECES');
    setRemiseGlobalePourcentage('0');
    setSelectedItems([]);
    setOriginalEditQuantities({});
    setSearchTerm('');
    setSpecialPersonName('');
    setPokerActivePerson('');
    setPokerPeople([]);
    setPokerOrders({});
    setFeedback(null);
    setIsEditingOrder(false);
    setIsAppendingToActiveOrder(false);
    setIsChangingOrderLocation(false);
    setEditingOrderId(null);
    setSelectedLocation(null);
    setChamberReservationSearch('');
    setSelectedChamberRoomLabel('');
    setShowChamberSuggestions(false);
    setChamberReservationOptions([]);
    setIsLocationSelectionOpen(false);
    setOccupiedTableDetails(null);
    setDraftNotice(null);
    setIsModalOpen(false);
  };

  const handleClearDraft = () => {
    draftClearPendingRef.current = true;
    setDraftClearRevision((revision) => revision + 1);
    setClient('');
    setNombrePersonnes('1');
    setMoyenPaiement('ESPECES');
    setRemiseGlobalePourcentage('0');
    setSelectedItems([]);
    setSpecialPersonName('');
    setPokerActivePerson('');
    setPokerPeople([]);
    setPokerOrders({});
    setDraftNotice(null);
    try {
      if (draftKey) localStorage.removeItem(draftKey);
      setDraftStorageError(null);
    } catch {
      setDraftStorageError('Le ticket a été vidé, mais le brouillon n’a pas pu être effacé de cet appareil.');
    }
  };

  const loadChamberReservationOptions = async () => {
    try {
      const [inProgressReservations, checkedInReservations, reservationGuestsResponse] = await Promise.all([
        reservationService.getReservations({ statut: 'EN_COURS', page: 1, limit: 100 }),
        reservationService.getReservations({ statut: 'CHECKED_IN', page: 1, limit: 100 }),
        api.get('/api/hebergement/reservation-guests', { params: { page: 1, limit: 100 } }),
      ]);
      const reservations = [...inProgressReservations, ...checkedInReservations];

      const guestsPayload = reservationGuestsResponse?.data?.data ?? reservationGuestsResponse?.data ?? [];
      const guestsByReservation = new Map<number, string[]>();

      for (const guest of Array.isArray(guestsPayload) ? guestsPayload : []) {
        const reservationId = Number(guest?.reservation_id ?? 0);
        if (!reservationId) continue;
        const fullName = [guest?.prenom, guest?.nom].filter(Boolean).join(' ').trim();
        if (!fullName) continue;
        const existing = guestsByReservation.get(reservationId) ?? [];
        if (!existing.includes(fullName)) existing.push(fullName);
        guestsByReservation.set(reservationId, existing);
      }

      const activeStatuses = ['CHECKED_IN', 'EN_COURS'];
      const options = reservations
        .filter((reservation) => reservation && reservation.statut && activeStatuses.includes(reservation.statut))
        .flatMap((reservation) => {
          const roomNumber = reservation.room?.numero ?? reservation.room_numero;
          const roomLabel = roomNumber ? `Chambre ${roomNumber}` : (reservation.room_id ? `Chambre ${reservation.room_id}` : 'Chambre');
          const primaryClientName = resolveReservationClientLabel(reservation);
          const names = new Set<string>();
          if (primaryClientName && primaryClientName !== 'Client chambre') names.add(primaryClientName);
          for (const guestName of guestsByReservation.get(reservation.id) ?? []) names.add(guestName);

          if (!names.size) {
            const fallbackName = `Client #${reservation.client_id ?? reservation.id}`;
            names.add(fallbackName);
          }

          return Array.from(names).map((name) => ({
            value: name,
            label: `${name} — ${roomLabel}`,
            reservationId: reservation.id,
            clientId: reservation.client_id ?? null,
            roomId: reservation.room_id ? Number(reservation.room_id) : null,
            roomLabel,
          }));
        })
        .filter((option, index, array) => array.findIndex((item) => item.value === option.value && item.roomLabel === option.roomLabel) === index)
        .sort((first, second) => first.label.localeCompare(second.label, 'fr'));

      setChamberReservationOptions(options);
    } catch (error) {
      console.error('Erreur chargement réservations hôtel pour chambre:', error);
      setChamberReservationOptions([]);
      setFeedback({ type: 'error', message: 'La liste des clients de réservation n’a pas pu être chargée.' });
    }
  };

  const handleOpenModal = () => {
    resetModal();
    setTableRefreshFailed(false);
    setIsRefreshingTables(true);
    setIsLocationSelectionOpen(true);
    void loadTables().finally(() => setIsRefreshingTables(false));
    void loadClients();
  };

  const handledNewOrderRequestRef = useRef(false);
  useEffect(() => {
    if (!openNewOrder) {
      handledNewOrderRequestRef.current = false;
      return;
    }
    if (handledNewOrderRequestRef.current || !canCreateCommande) return;
    handledNewOrderRequestRef.current = true;
    handleOpenModal();
    onNewOrderOpened?.();
  }, [openNewOrder]);

  const handleSelectLocation = (location: OrderLocationOption, forceNewOrder = false) => {
    if (!isEditingOrder && draftKey && !persistDraft(draftKey, makeDraft())) return;
    setSelectedLocation(location);
    setTable(String(location.tableId));
    if (!isEditingOrder) {
      setDraftRestored(false);
      setClient('');
      setNombrePersonnes('1');
      setMoyenPaiement(location.label === 'Chambre'
        ? 'CREDIT'
        : location.label === 'Gratuit' || location.label === 'Pocker gratuit'
          ? 'GRATUIT'
          : 'ESPECES');
      setRemiseGlobalePourcentage('0');
      setSelectedItems([]);
      setSpecialPersonName('');
      setPokerActivePerson('');
      setPokerPeople([]);
      setPokerOrders({});
      setDraftNotice(null);
    }
    setIsChangingOrderLocation(isEditingOrder);
    const tableStatus = tables.find((tableItem) => Number(tableItem.id) === Number(location.tableId))?.statut;
    const hasAccessibleActiveOrder = localCommandes.some((commande) => (
      Number(commande.table) === Number(location.tableId)
      && canAccessActiveOrder(commande)
      && !isClosedBarOrder(commande.statut)
    ));
    setIsAppendingToActiveOrder(!forceNewOrder && !isEditingOrder && location.kind === 'table'
      && (['OCCUPEE', 'EN_COURS'].includes(String(tableStatus || '').toUpperCase()) || hasAccessibleActiveOrder));
    setIsLocationSelectionOpen(false);
    setIsModalOpen(true);
    if (location.label === 'Chambre') {
      void loadChamberReservationOptions();
      setMoyenPaiement('CREDIT');
    } else if (location.label === 'Gratuit' || location.label === 'Pocker gratuit') {
      setMoyenPaiement('GRATUIT');
      setChamberReservationOptions([]);
      setChamberReservationSearch('');
    } else if (!isEditingOrder && !hasDraftContent) {
      setMoyenPaiement('ESPECES');
      setChamberReservationOptions([]);
      setChamberReservationSearch('');
    }
  };

  const handleShowOccupiedTable = async (location: OrderLocationOption) => {
    setOccupiedTableDetails({ tableLabel: location.label, isLoading: true });
    try {
      const order = await barService.getBarActiveOrderByTable(location.tableId);
      if (!order) {
        const refreshedTables = await loadTables();
        const refreshedTable = refreshedTables?.find((tableItem) => Number(tableItem.id) === Number(location.tableId));
        if (refreshedTable && !['OCCUPEE', 'EN_COURS'].includes(String(refreshedTable.statut).toUpperCase())) {
          setOccupiedTableDetails(null);
          handleSelectLocation(location, true);
          return;
        }
        setOccupiedTableDetails({
          tableLabel: location.label,
          isLoading: false,
          error: 'Aucune commande active n’est associée à cette table. Actualisez son état puis réessayez.',
        });
        return;
      }
      if (Number(order.table_id) !== Number(location.tableId)) {
        throw new Error('La commande active renvoyée ne correspond pas à cette table.');
      }
      if (order.can_add) {
        setOccupiedTableDetails(null);
        const editableOrder: BarCommande = {
          id: order.id,
          client: order.client || 'Client anonyme',
          table: Number(order.table_id),
          nombre_personnes: order.nombre_personnes || 1,
          moyen_paiement: order.moyen_paiement || 'ESPECES',
          observation: order.observation || '',
          statut: BAR_ORDER_EDIT_STATUS_LABELS[order.statut] || 'En attente',
          total: Number(order.montant_total) || 0,
          remise_globale_pourcentage: Number(order.remise_globale_pourcentage) || 0,
          montant_paye: order.montant_paye,
          solde_restant: order.solde_restant,
          payments: order.payments || [],
          hotel_reservation_id: order.hotel_reservation_id ?? null,
          room_id: order.room_id ?? null,
          room_guest_name: order.room_guest_name ?? null,
          room_account_paid: Boolean(order.room_account_paid),
          created_by: order.created_by,
          creator_nom: order.creator_nom,
          creator_prenom: order.creator_prenom,
          created_at: order.created_at,
          items: (order.items || []).map((item) => ({
            product_id: item.product_id,
            source_module: item.source_module || 'BAR',
            nom: item.nom || item.product_nom,
            quantite: Number(item.quantite) || 1,
            unite_consommation: item.unite_consommation || null,
            prix: Number(item.prix_catalogue ?? item.prix) || 0,
            prix_catalogue: Number(item.prix_catalogue ?? item.prix) || 0,
            remise_pourcentage: 0,
            categorie: item.categorie || cocktails.find((product) => Number(product.restaurant_product_id ?? product.id) === Number(item.product_id))?.categorie,
            offert: Number(item.prix) === 0 && isAccompanimentCategory(item.categorie || cocktails.find((product) => Number(product.restaurant_product_id ?? product.id) === Number(item.product_id))?.categorie),
            tarif_accompagnement_manuel: isAccompanimentCategory(item.categorie || cocktails.find((product) => Number(product.restaurant_product_id ?? product.id) === Number(item.product_id))?.categorie),
          })),
        };
        handleOpenEditModal(editableOrder);
        return;
      }
      const creatorName = [order.creator_prenom, order.creator_nom].filter(Boolean).join(' ').trim();
      setOccupiedTableDetails({
        tableLabel: location.label,
        isLoading: false,
        creatorName: creatorName || 'Non renseigné',
        client: order.client,
        roomGuestName: order.room_guest_name,
        roomLabel: order.room_numero
          ? `Chambre ${order.room_numero}`
          : order.room_id ? `Chambre ${order.room_id}` : null,
        status: order.statut,
        detailsAvailable: order.details_available,
        createdAt: order.created_at,
        total: order.montant_total,
        items: order.items,
      });
    } catch (error) {
      setOccupiedTableDetails({
        tableLabel: location.label,
        isLoading: false,
        error: error instanceof Error ? error.message : 'Impossible de vérifier la commande active de cette table.',
      });
    }
  };

  const handleOpenEditModal = (commande: BarCommande) => {
    const specialMode = commande.observation?.trim().toUpperCase();
    const isPoker = specialMode === 'POCKER' || specialMode === 'POKER' || specialMode === 'POCKER GRATUIT' || specialMode === 'POKER GRATUIT';
    const isChambre = specialMode === 'CHAMBRE' || Boolean(commande.hotel_reservation_id) || Boolean(commande.room_id) || (commande.table === 0 && commande.moyen_paiement === 'CREDIT');
    const isGratuit = specialMode === 'GRATUIT' || (commande.table === 0 && commande.moyen_paiement === 'GRATUIT');

    const location: OrderLocationOption = isPoker
      ? { kind: 'special' as const, label: 'Pocker gratuit', tableId: 0 }
      : isChambre
        ? { kind: 'special' as const, label: 'Chambre', tableId: 0 }
        : isGratuit
          ? { kind: 'special' as const, label: 'Gratuit', tableId: 0 }
          : { kind: 'table' as const, label: normalizeVipTableLabel(tables.find((tableItem) => Number(tableItem.id) === Number(commande.table))?.numero || `T${commande.table}`), tableId: commande.table };
    const chamberGuest = location.label === 'Chambre' ? String(commande.client || '') : '';
    const chamberParts = chamberGuest ? chamberGuest.split(/\s*—\s*/) : ['', ''];
    const chamberName = chamberParts[0]?.trim() || chamberGuest;
    const chamberRoom = chamberParts[1]?.trim() || extractChamberRoomLabel(chamberGuest) || '';
    setClient(commande.client?.trim().toLocaleLowerCase('fr-FR') === 'client anonyme' ? '' : commande.client);
    setTable(String(commande.table));
    setNombrePersonnes(String(commande.nombre_personnes || 1));
    setMoyenPaiement(commande.moyen_paiement || (isGratuit || isPoker ? 'GRATUIT' : isChambre ? 'CREDIT' : 'ESPECES'));
    setRemiseGlobalePourcentage(String(commande.remise_globale_pourcentage || 0));
    const editableItems = commande.items.map((item) => ({
      ...item,
      prix: Number(item.prix_catalogue ?? item.prix) || 0,
      prix_catalogue: Number(item.prix_catalogue ?? item.prix) || 0,
      remise_pourcentage: 0,
    }));
    setSelectedItems(editableItems);
    setOriginalEditQuantities(commande.items.reduce<Record<string, number>>((quantities, item) => {
      const key = getProductKey(item.source_module || 'BAR', Number(item.product_id ?? 0));
      quantities[key] = (quantities[key] || 0) + Number(item.quantite || 0);
      return quantities;
    }, {}));
    setSearchTerm('');
    setSelectedLocation(location);
    setSpecialPersonName(location.kind === 'special' ? chamberName : '');
    setSelectedChamberRoomLabel(location.label === 'Chambre' ? chamberRoom : '');
    setChamberReservationSearch(location.label === 'Chambre' ? chamberName : '');
    setPokerActivePerson(location.label === 'Pocker gratuit' ? commande.client : '');
    setPokerPeople(location.label === 'Pocker gratuit' ? [commande.client] : []);
    setPokerOrders(location.label === 'Pocker gratuit' ? { [commande.client]: editableItems } : {});
    setFeedback(null);
    setIsEditingOrder(true);
    setIsAppendingToActiveOrder(false);
    setIsChangingOrderLocation(false);
    setEditingOrderId(commande.id);
    setIsLocationSelectionOpen(false);
    setIsModalOpen(true);
    void loadClients();
  };

  const handleOpenLocationModal = (commande: BarCommande) => {
    handleOpenEditModal(commande);
    setIsModalOpen(false);
    setIsLocationSelectionOpen(true);
  };

  const handleCloseModal = () => {
    if (!isEditingOrder && draftKey) {
      try {
        localStorage.removeItem(draftKey);
      } catch {
        setDraftStorageError('Impossible de supprimer le brouillon Bar sur cet appareil.');
        return;
      }
    }
    resetModal();
  };

  const handleBackdropCloseModal = () => {
    if (!isEditingOrder && draftKey && !persistDraft(draftKey, makeDraft())) return;
    setIsModalOpen(false);
    setFeedback(null);
  };

  const handleCancelLocationSelection = () => {
    setIsLocationSelectionOpen(false);
    if (selectedLocation || isEditingOrder || selectedItems.length > 0) {
      setIsModalOpen(true);
    } else {
      resetModal();
    }
  };

  const handleAddItem = (cocktail: BarProduct) => {
    const sourceModule = cocktail.source_module || 'BAR';
    const productId = cocktail.restaurant_product_id ?? cocktail.id;
    setSelectedItems((prev) => {
      const isAccompaniment = isAccompanimentCategory(cocktail.categorie);
      const offert = isAccompaniment && hasOrderedNonAccompaniment(prev);
      const existing = prev.find((item) => item.nom === cocktail.nom
        && (item.source_module || 'BAR') === sourceModule
        && Number(item.product_id) === productId
        && (!isAccompaniment || Boolean((item as typeof item & { offert?: boolean }).offert) === offert));
      if (existing) {
        return applyAccompanimentPricing(prev.map((item) =>
          item === existing ? { ...item, quantite: item.quantite + 1 } : item
        ));
      }
      const price = Number(cocktail.prix) || 0;
      return applyAccompanimentPricing([...prev, { product_id: productId, source_module: sourceModule, nom: cocktail.nom, quantite: 1, unite_consommation: cocktail.unite_consommation || cocktail.unite || stockMap[productId]?.unite || null, prix: isAccompaniment && offert ? 0 : price, prix_catalogue: price, remise_pourcentage: 0, categorie: cocktail.categorie, offert, tarif_accompagnement_manuel: false }]);
    });
  };

  const handleToggleAccompanimentPricing = (index: number) => setSelectedItems((prev) => applyAccompanimentPricing(prev.map((item, itemIndex) => itemIndex === index
    ? { ...item, offert: !item.offert, remise_pourcentage: 0, tarif_accompagnement_manuel: true }
    : item)));
  const subtotal = getOrderSubtotal(selectedItems);
  const selectedArticleCount = selectedItems.reduce((sum, item) => sum + item.quantite, 0);

  const handleUpdateItemQuantity = (index: number, delta: number) => {
    setSelectedItems((prev) => applyAccompanimentPricing(
      prev.flatMap((item, itemIndex) => {
        if (itemIndex !== index) return [item];
        const nextQuantity = item.quantite + delta;
        return nextQuantity > 0 ? [{ ...item, quantite: nextQuantity }] : [];
      })
    ));
  };

  const handleSetItemQuantity = (index: number, value: number) => {
    setSelectedItems((prev) => applyAccompanimentPricing(
      prev.flatMap((item, itemIndex) => {
        if (itemIndex !== index) return [item];
        const nextQuantity = Number.isFinite(value) ? Math.max(1, Math.floor(value)) : 1;
        return [{ ...item, quantite: nextQuantity }];
      })
    ));
  };

  const handleRemoveItem = async (index: number) => {
    const item = selectedItems[index];
    if (!item) return;
    if (isEditingOrder && editingOrderId !== null && item.id && onDeleteTicketItem) {
      try {
        setIsSubmittingOrder(true);
        await onDeleteTicketItem(editingOrderId, item.id);
        setSelectedItems((prev) => applyAccompanimentPricing(prev.filter((_, itemIndex) => itemIndex !== index)));
        setFeedback({ type: 'success', message: `${item.nom} a été retiré du ticket.` });
      } catch (error: any) {
        const message = error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || 'Impossible de retirer cet article du ticket.';
        setFeedback({ type: 'error', message });
      } finally {
        setIsSubmittingOrder(false);
      }
      return;
    }
    setSelectedItems((prev) => applyAccompanimentPricing(prev.filter((_, itemIndex) => itemIndex !== index)));
  };

  const isPokerLocation = selectedLocation?.label === 'Pocker gratuit' || selectedLocation?.label?.toUpperCase().includes('POKER') || selectedLocation?.label?.toUpperCase().includes('POCKER');
  const isNamedLocation = selectedLocation?.kind === 'special';
  const requiresPersonName = isNamedLocation && !isPokerLocation;
  const isGratuitLocation = selectedLocation?.label === 'Gratuit' || (selectedLocation?.kind === 'special' && selectedLocation?.label?.toUpperCase().includes('GRATUIT') && !isPokerLocation);
  const isChambreLocation = selectedLocation?.label === 'Chambre' || (selectedLocation?.kind === 'special' && selectedLocation?.label?.toUpperCase().includes('CHAMBRE'));

  const getSelectedLocationInfo = () => {
    const rawLabel = selectedLocation?.label?.trim() || '';
    const upperLabel = rawLabel.toUpperCase();

    const isChambre = isChambreLocation || upperLabel === 'CHAMBRE' || (selectedLocation?.kind === 'special' && upperLabel.includes('CHAMBRE'));
    const isPoker = isPokerLocation || upperLabel === 'POCKER GRATUIT' || upperLabel === 'POKER GRATUIT' || upperLabel === 'POKER' || upperLabel === 'POCKER';
    const isGratuit = isGratuitLocation || upperLabel === 'GRATUIT' || (selectedLocation?.kind === 'special' && upperLabel.includes('GRATUIT') && !isPoker);

    if (isGratuit) {
      return {
        type: 'GRATUIT' as const,
        badgeLabel: 'GRATUIT',
        title: 'GRATUIT',
        subtitle: 'Consommation offerte · Mode Gratuit au Bar (aucun encaissement)',
        badgeBg: 'bg-emerald-500 text-black shadow-[0_0_15px_rgba(16,185,129,0.35)]',
        badgeBorder: 'border-emerald-400',
        cardBorder: 'border-emerald-500/40 bg-emerald-500/10',
        textColor: 'text-emerald-400',
        icon: Gift,
      };
    }

    if (isPoker) {
      return {
        type: 'POKER' as const,
        badgeLabel: 'POKER GRATUIT',
        title: 'POKER GRATUIT',
        subtitle: 'Table Poker · Boissons et consommations offertes aux joueurs',
        badgeBg: 'bg-purple-500 text-white shadow-[0_0_15px_rgba(168,85,247,0.35)]',
        badgeBorder: 'border-purple-400',
        cardBorder: 'border-purple-500/40 bg-purple-500/10',
        textColor: 'text-purple-300',
        icon: Dices,
      };
    }

    if (isChambre) {
      const roomSuffix = selectedChamberRoomLabel ? ` — ${selectedChamberRoomLabel}` : '';
      return {
        type: 'CHAMBRE' as const,
        badgeLabel: selectedChamberRoomLabel ? selectedChamberRoomLabel.toUpperCase() : 'CHAMBRE',
        title: `CHAMBRE${roomSuffix}`,
        subtitle: selectedChamberRoomLabel
          ? `Facturation portée au compte de la ${selectedChamberRoomLabel}`
          : 'Commande rattachée à un client hôtel · Ajout sur note de chambre',
        badgeBg: 'bg-sky-500 text-black shadow-[0_0_15px_rgba(14,165,233,0.35)]',
        badgeBorder: 'border-sky-400',
        cardBorder: 'border-sky-500/40 bg-sky-500/10',
        textColor: 'text-sky-300',
        icon: Hotel,
      };
    }

    const tableNumero = selectedLocation?.kind === 'table' ? selectedLocation.label : (table ? `T${table}` : 'T?');
    return {
      type: 'TABLE' as const,
      badgeLabel: tableNumero,
      title: `Emplacement : Table ${tableNumero}`,
      subtitle: 'Commande standard bar servie en salle',
      badgeBg: 'bg-accent text-black shadow-[0_0_15px_rgba(234,179,8,0.3)]',
      badgeBorder: 'border-accent/40',
      cardBorder: 'border-accent/30 bg-accent/5',
      textColor: 'text-accent',
      icon: MapPin,
    };
  };

  const isChambreOrder = (commande: BarCommande) =>
    commande.observation?.trim().toUpperCase() === 'CHAMBRE'
    || Number(commande.hotel_reservation_id) > 0
    || Number(commande.room_id) > 0;
  const filteredChamberReservationOptions = chamberReservationOptions.filter((option) => {
    const searchValue = chamberReservationSearch.trim().toLowerCase();
    if (!searchValue) return true;
    return option.label.toLowerCase().includes(searchValue);
  });

  const visibleChamberSuggestions = showChamberSuggestions ? filteredChamberReservationOptions.slice(0, 6) : [];

  const handleChamberPersonSelect = (option: (typeof chamberReservationOptions)[number]) => {
    setSpecialPersonName(option.value);
    setChamberReservationSearch(option.value);
    setSelectedChamberRoomLabel(option.roomLabel);
    setShowChamberSuggestions(false);
  };

  const handleSelectPokerPerson = (name: string) => {
    const currentName = pokerActivePerson.trim();
    if (currentName && currentName !== name) {
      setPokerOrders((prev) => ({ ...prev, [currentName]: selectedItems }));
    }
    setSpecialPersonName(name);
    setPokerActivePerson(name);
    setSelectedItems(pokerOrders[name] || []);
    setFeedback(null);
  };

  const handleAddPokerPerson = () => {
    const name = specialPersonName.trim();
    if (!name) {
      setFeedback({ type: 'error', message: 'Saisissez le nom de la personne.' });
      return;
    }

    const currentName = pokerActivePerson.trim();
    setPokerOrders((prev) => ({
      ...prev,
      ...(currentName && currentName !== name ? { [currentName]: selectedItems } : {}),
      [name]: prev[name] || [],
    }));
    setPokerPeople((prev) => (prev.includes(name) ? prev : [...prev, name]));
    setSpecialPersonName(name);
    setPokerActivePerson(name);
    setSelectedItems(pokerOrders[name] || []);
    setFeedback(null);
  };

  const handleAjouterCommande = async (event: React.FormEvent) => {
    event.preventDefault();
    // Empêche une double soumission (double clic) de créer deux commandes.
    if (isSubmittingOrder) return;
    setFeedback(null);
    const rawPersonName = isPokerLocation ? 'Poker gratuit' : isNamedLocation ? specialPersonName.trim() : client.trim() || 'Client anonyme';
    const clientNom = selectedLocation?.label === 'Chambre' && rawPersonName
      ? (selectedChamberRoomLabel ? `${rawPersonName} — ${selectedChamberRoomLabel}` : rawPersonName)
      : rawPersonName;
    const linkedReservation = selectedLocation?.label === 'Chambre' && selectedChamberRoomLabel
      ? chamberReservationOptions.find((option) => option.value === rawPersonName && option.roomLabel === selectedChamberRoomLabel) ?? null
      : null;
    const tableNumber = Number(table);
    const guestCount = Number(nombrePersonnes);
    const effectivePaymentMethod = selectedLocation?.label === 'Chambre' ? 'CREDIT' : moyenPaiement;

    const invalidTable = !table || Number.isNaN(tableNumber) || (selectedLocation?.kind !== 'special' && tableNumber <= 0);
    if (invalidTable || !Number.isInteger(guestCount) || guestCount < 1 || selectedItems.length === 0 || (requiresPersonName && !clientNom)) {
      if (requiresPersonName && !clientNom) {
        setFeedback({ type: 'error', message: 'Saisissez le nom de la personne avant de créer la commande.' });
      }
      return;
    }

    const stockIssue = selectedItems.map((item) => {
      if (item.source_module === 'RESTAURANT') return null;
      const productId = Number(item.product_id ?? 0);
      const stock = productId > 0 ? stockMap[productId] : undefined;
      const available = stock ? Number(stock.quantite) : 0;
      if (!productId || !stock) {
        return `${item.nom} n'a pas de stock configuré. Ajoutez ce produit au stock du bar.`;
      }
      const key = getProductKey(item.source_module || 'BAR', productId);
      const addedQuantity = Math.max(0, Number(item.quantite) - (originalEditQuantities[key] || 0));
      if (!Number.isFinite(available) || addedQuantity > available) {
        return `Stock insuffisant pour ${item.nom}. Disponible : ${Number.isFinite(available) ? available : 0}.`;
      }
      return null;
    }).find(Boolean);
    if (stockIssue) {
      const rejectedItem = selectedItems.find((item) => stockIssue.toLocaleLowerCase('fr-FR').includes(item.nom.toLocaleLowerCase('fr-FR')));
      if (rejectedItem) {
        const rejectedKey = getProductKey(rejectedItem.source_module || 'BAR', Number(rejectedItem.product_id || 0));
        setSelectedItems((items) => items.filter((item) => getProductKey(item.source_module || 'BAR', Number(item.product_id || 0)) !== rejectedKey));
      }
      if (!isEditingOrder && !isAppendingToActiveOrder) {
        if (draftKey) {
          try { localStorage.removeItem(draftKey); } catch { /* Le ticket refusé reste vide en mémoire. */ }
        }
      }
      setFeedback({ type: 'error', message: `${stockIssue} Article retiré du ticket ; les autres articles sont conservés.` });
      return;
    }

    const submittedItems = selectedItems.map((item) => ({ ...item, remise_pourcentage: 0 }));
    try {
      setIsSubmittingOrder(true);
      if (isEditingOrder && editingOrderId !== null) {
        await onUpdateCommande?.({
          id: editingOrderId,
          client: clientNom,
          table: isChangingOrderLocation ? tableNumber : undefined,
          nombre_personnes: guestCount,
          moyen_paiement: effectivePaymentMethod,
          items: submittedItems,
          observation: selectedLocation?.kind === 'special' ? selectedLocation.label === 'Pocker gratuit' ? 'POCKER' : selectedLocation.label.toUpperCase() : undefined,
          hotel_reservation_id: linkedReservation?.reservationId ?? null,
          room_id: linkedReservation?.roomId ?? null,
          room_guest_name: selectedLocation?.label === 'Chambre' ? rawPersonName : null,
          room_account_paid: false,
        });
      } else if (isAppendingToActiveOrder) {
        if (!onAppendItemsToTable) throw new Error('L’ajout au ticket actif n’est pas disponible.');
        await onAppendItemsToTable(tableNumber, submittedItems);
      } else {
        await onCreateCommande?.({
          client: clientNom,
          table: tableNumber,
          nombre_personnes: guestCount,
          moyen_paiement: effectivePaymentMethod,
          items: submittedItems,
          observation: selectedLocation?.kind === 'special' ? selectedLocation.label === 'Pocker gratuit' ? 'POCKER' : selectedLocation.label.toUpperCase() : undefined,
          hotel_reservation_id: linkedReservation?.reservationId ?? null,
          room_id: linkedReservation?.roomId ?? null,
          room_guest_name: selectedLocation?.label === 'Chambre' ? rawPersonName : null,
          room_account_paid: false,
        });
      }
      if (!isEditingOrder && draftKey) {
        try {
          localStorage.removeItem(draftKey);
          setDraftStorageError(null);
        } catch {
          setDraftStorageError('La commande est enregistrée, mais le brouillon Bar n’a pas pu être supprimé.');
        }
      }
      await loadTables();
      resetModal();
    } catch (error) {
      console.error('Erreur commande bar:', error);
      const apiError = error as { response?: { data?: { error?: { message?: string } } }; message?: string };
      const errorMessage = apiError.response?.data?.error?.message || apiError.message || '';
      const stockRejected = /stock(?:\s+cuisine)?\s+(insuffisant|introuvable)/i.test(errorMessage);
      const unavailableId = errorMessage.match(/(?:produit|boisson)\s+#(\d+)/i)?.[1];
      const unavailableName = errorMessage.match(/stock\s+insuffisant\s+pour\s+(.+?)(?:\.\s*Disponible|\s*:\s*\d|\.$|$)/i)?.[1]?.trim().replace(/[«»"']/g, '');
      const rejectedItem = selectedItems.find((item) => (
        (unavailableId && [item.product_id, item.source_product_id].some((id) => String(id) === unavailableId))
        || (unavailableName && item.nom.toLocaleLowerCase('fr-FR').includes(unavailableName.toLocaleLowerCase('fr-FR')))
      ));
      if (stockRejected && rejectedItem) {
        if (!isEditingOrder && !isAppendingToActiveOrder && draftKey) {
          try { localStorage.removeItem(draftKey); } catch { /* Le ticket refusé reste vide en mémoire. */ }
        }
        const rejectedKey = getProductKey(rejectedItem.source_module || 'BAR', Number(rejectedItem.product_id || rejectedItem.source_product_id || 0));
        setSelectedItems((items) => items.filter((item) => getProductKey(item.source_module || 'BAR', Number(item.product_id || item.source_product_id || 0)) !== rejectedKey));
        setFeedback({ type: 'error', message: `${errorMessage} Article retiré du ticket ; les autres articles sont conservés.` });
        return;
      }
      const fallbackMessage = isEditingOrder
        ? "La commande n'a pas pu être modifiée. Vérifiez les données puis réessayez."
        : isAppendingToActiveOrder
          ? "Les articles n'ont pas pu être ajoutés au ticket actif. Vérifiez la commande puis réessayez."
        : "La commande n'a pas pu être créée. Vérifiez les données puis réessayez.";
      setFeedback({ type: 'error', message: errorMessage || fallbackMessage });
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const loadClients = async () => {
    try {
      setIsLoadingClients(true);
      const data = await clientService.getClients();
      setClients(data.sort((firstClient, secondClient) => {
        const firstName = `${firstClient.nom} ${firstClient.prenom || ''}`.trim();
        const secondName = `${secondClient.nom} ${secondClient.prenom || ''}`.trim();
        return firstName.localeCompare(secondName, 'fr');
      }));
    } catch (error) {
      console.error('Erreur chargement clients:', error);
      setFeedback({ type: 'error', message: 'La liste des clients n’a pas pu être chargée.' });
    } finally {
      setIsLoadingClients(false);
    }
  };

  const handleDeleteCommande = async (commande: BarCommande) => {
    try {
      setDeletingId(commande.id);
      setPendingDeleteOrder(null);
      await onDeleteCommande?.(commande.id);
      await loadTables();
      setFeedback({ type: 'success', message: 'Commande supprimée avec succès.' });
    } catch (error: any) {
      console.error('Erreur suppression commande bar:', error);
      const responseError = error?.response?.data?.error;
      const errorMessage = error?.response?.data?.message
        || (typeof responseError === 'string' ? responseError : responseError?.message)
        || error?.message
        || "La commande n'a pas pu être supprimée.";
      setFeedback({ type: 'error', message: errorMessage });
    } finally {
      setDeletingId(null);
    }
  };

  const handleRequestDeleteCommande = (commande: BarCommande) => {
    setPendingDeleteOrder(commande);
  };

  const handleStatusChange = async (commandeId: number, nouveauStatut: BarCommande['statut']) => {
    try {
      setUpdatingId(commandeId);

      if (onUpdateStatut) {
        await onUpdateStatut(commandeId, nouveauStatut);
      } else {
        const statuses: Record<BarCommande['statut'], 'EN_ATTENTE' | 'EN_PREPARATION' | 'PRETE' | 'SERVIE' | 'ENCAISSEE' | 'ANNULEE'> = {
          'En attente': 'EN_ATTENTE',
          'En préparation': 'EN_PREPARATION',
          'Prête': 'PRETE',
          'Servie': 'SERVIE',
          'Encaissée': 'ENCAISSEE',
          'Annulée': 'ANNULEE',
        };
        await barService.updateBarOrderStatus(commandeId, statuses[nouveauStatut]);
      }

      setLocalCommandes((prev) =>
        prev.map((cmd) => (cmd.id === commandeId ? { ...cmd, statut: nouveauStatut } : cmd))
      );
      await loadTables();

      setFeedback({ type: 'success', message: 'Statut de la commande mis à jour avec succès.' });
    } catch (error: any) {
      console.error('Erreur mise à jour statut commande bar:', error);
      const responseError = error?.response?.data?.error;
      const errorMsg = error?.response?.data?.message
        || (typeof responseError === 'string' ? responseError : responseError?.message)
        || error?.message
        || "Le statut n'a pas pu être mis à jour.";
      setFeedback({ type: 'error', message: errorMsg });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleOpenPaymentModal = (commande: BarCommande) => {
    if (isChambreOrder(commande)) return;
    setPaymentOrder(commande);
  };

  const handleConfirmPayment = async (orderId: number, payments: BarPaymentAllocation[], discountPercent?: number) => {
    if (!paymentOrder || paymentOrder.id !== orderId || isChambreOrder(paymentOrder)) return;

    const printWindow = openPrintWindow();
    let paymentRecorded = false;
    try {
      setUpdatingId(paymentOrder.id);
      if (onEncaisserCommande) {
        await onEncaisserCommande(paymentOrder.id, payments, discountPercent);
      } else {
        await barService.recordBarOrderPayments(paymentOrder.id, payments, discountPercent);
      }
      paymentRecorded = true;

      const cashier = [currentUser?.prenom, currentUser?.nom].filter(Boolean).join(' ') || currentUser?.email || 'Utilisateur connecté';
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
        module: moduleName,
        orderId: paymentOrder.id,
        ...getOrderPrintContact(paymentOrder),
        table: tables.find((tableItem) => Number(tableItem.id) === Number(paymentOrder.table))?.numero || `Table ${paymentOrder.table}`,
        date: new Date(),
        cashier,
        terminal: `${moduleName}-CAISSE`,
        paymentMethod: paymentSummary,
        items: paymentOrder.items.map((item) => ({
          name: item.nom,
          quantity: Number(item.quantite) || 0,
          unitPrice: Number(item.prix) || 0,
        })),
        total: payments.reduce((sum, payment) => sum + Number(payment.montant || 0), 0),
        discountPercent: Number(discountPercent ?? paymentOrder.remise_globale_pourcentage ?? 0),
      }, printWindow);
      await loadTables();
    } catch (error) {
      if (!paymentRecorded) printWindow?.close();
      throw error;
    } finally {
      setUpdatingId(null);
    }
  };

  const handlePrintCommande = (commande: BarCommande) => {
    const tableNumber = tables.find((tableItem) => Number(tableItem.id) === Number(commande.table))?.numero || `Table ${commande.table}`;
    const tableName = normalizeVipTableLabel(tableNumber);
    const printContact = getOrderPrintContact(commande);
    const printed = printOrderTicket({
      module: moduleName,
      orderId: commande.id,
      status: commande.statut,
      ...printContact,
      table: tableName,
      date: commande.created_at,
      notes: commande.observation,
      items: commande.items.map((item) => ({
        name: item.nom,
        quantity: item.quantite,
        unitPrice: item.prix,
      })),
      total: commande.total,
      discountPercent: Number(commande.remise_globale_pourcentage || 0),
    });
    if (!printed) setFeedback({ type: 'error', message: 'Autorisez les fenetres pop-up pour imprimer la commande.' });
  };

  const formatCommandeDate = (value?: string) => {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('fr-FR', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  };

  const getOrderPrintContact = (commande: BarCommande) => {
    const clientName = String(commande.client || '').trim();
    if (clientName && clientName.toLocaleLowerCase('fr-FR') !== 'client anonyme') {
      return { client: clientName, clientLabel: 'Client' };
    }
    const creatorName = [commande.creator_prenom, commande.creator_nom].filter(Boolean).join(' ').trim();
    return creatorName
      ? { client: creatorName, clientLabel: 'Saisie par' }
      : { client: 'Client anonyme', clientLabel: 'Client' };
  };

  const getOrderSpecialType = (commande: BarCommande) => {
    const observation = String(commande.observation || '').trim().toUpperCase();
    if (observation.startsWith('CASINO')) {
      return observation.replace(/^CASINO\s*-?\s*/i, 'Casino · ').replace(/\bTABLE\b/i, 'Table');
    }
    const specialLabels: Record<string, string> = {
      POCKER: 'Pocker',
      'POCKER GRATUIT': 'Pocker',
      GRATUIT: 'Gratuit',
      CHAMBRE: 'Chambre',
    };
    const specialLabel = specialLabels[commande.observation?.trim().toUpperCase() || ''];
    return specialLabel || (commande.table === 0 && commande.moyen_paiement === 'GRATUIT' ? 'Gratuit' : undefined);
  };

  const extractChamberRoomLabel = (value: string) => {
    const match = value.match(/\s*—\s*(Chambre\s*[^—]+)$/i);
    return match ? match[1].trim() : '';
  };

  const getOrderLocationLabel = (commande: BarCommande) => {
    if (getOrderSpecialType(commande) === 'Chambre') {
      const roomLabel = extractChamberRoomLabel(String(commande.client || ''));
      return roomLabel || 'Chambre';
    }
    if (getOrderSpecialType(commande)) return getOrderSpecialType(commande);
    if (commande.table === 0) return 'Gratuit';
    const tableNumber = tables.find((tableItem) => Number(tableItem.id) === Number(commande.table))?.numero || `Table ${commande.table}`;
    const label = normalizeVipTableLabel(tableNumber);
    return isVipRestaurantTable(tableNumber) ? `${label} · VIP` : label;
  };

  const canMergeThisOrder = (commande: BarCommande) => (
    ['En attente', 'En préparation', 'Prête', 'Servie'].includes(commande.statut)
    && Number(commande.table) > 0
    && Number(commande.montant_paye || 0) <= 0
    && !(commande.payments || []).length
  );
  const selectedMergeOrders = mergeSelectionIds
    .map(id => localCommandes.find(commande => commande.id === id))
    .filter((commande): commande is BarCommande => Boolean(commande));
  const mergeTableLabel = (order: BarCommande) => (
    tables.find(tableItem => Number(tableItem.id) === Number(order.table))?.numero || `Table ${order.table}`
  );
  const toggleMergeOrder = (order: BarCommande) => {
    if (!canMergeThisOrder(order)) return;
    setMergeSuccess('');
    setMergeError('');
    if (mergeSelectionIds.includes(order.id)) {
      setMergeSelectionIds(current => current.filter(id => id !== order.id));
      return;
    }
    if (mergeSelectionIds.length >= 2) return;
    const alreadySelected = localCommandes.find(candidate => candidate.id === mergeSelectionIds[0]);
    if (alreadySelected && Number(alreadySelected.table) === Number(order.table)) {
      setMergeError('Choisissez deux factures de tables différentes.');
      return;
    }
    setMergeSelectionIds(current => [...current, order.id]);
  };
  const openMergeDialog = () => {
    if (selectedMergeOrders.length !== 2) return;
    setMergeTargetOrderId(selectedMergeOrders[0].id);
    setMergeError('');
    setMergeDialogOpen(true);
  };
  const confirmMergeOrders = async () => {
    if (selectedMergeOrders.length !== 2 || mergeTargetOrderId == null || !onMergeCommandes || mergingOrders) return;
    const sourceOrderId = selectedMergeOrders.find(order => order.id !== mergeTargetOrderId)?.id;
    if (!sourceOrderId) return;
    setMergingOrders(true);
    setMergeError('');
    try {
      await onMergeCommandes(sourceOrderId, mergeTargetOrderId);
      setMergeSelectionIds([]);
      setMergeDialogOpen(false);
      setMergeSuccess('Les deux factures ont été fusionnées. La table source est libérée.');
    } catch (error: any) {
      setMergeError(error?.message || 'La fusion des factures a échoué.');
    } finally {
      setMergingOrders(false);
    }
  };

  const columns = [
    {
      key: 'table',
      label: 'Table',
      render: (commande: BarCommande) => {
        const specialType = getOrderSpecialType(commande);
        const locationLabel = getOrderLocationLabel(commande);
        return (
          <div className="flex items-center gap-3">
            {canMergeOrders && <input
              type="checkbox"
              checked={mergeSelectionIds.includes(commande.id)}
              disabled={mergingOrders || (!canMergeThisOrder(commande) && !mergeSelectionIds.includes(commande.id)) || (mergeSelectionIds.length >= 2 && !mergeSelectionIds.includes(commande.id))}
              onChange={() => toggleMergeOrder(commande)}
              aria-label={`Sélectionner la facture de ${mergeTableLabel(commande)} pour fusion`}
              title={canMergeThisOrder(commande) ? 'Sélectionner pour fusionner deux factures' : 'Fusion réservée aux factures de table impayées'}
              className="h-4 w-4 accent-accent"
            />}
            <div className={`flex min-h-10 items-center justify-center rounded-xl px-2 text-center text-xs font-bold shadow-[0_0_20px_rgba(234,179,8,0.25)] ${specialType ? 'min-w-[88px] bg-accent text-black' : 'min-w-10 bg-accent text-black'}`}>
              <span className="leading-tight">{locationLabel}</span>
            </div>
            <div>
              <p className="font-semibold text-primary">{getOrderPrintContact(commande).client}</p>
              <p className="text-xs text-slate-500">{commande.nombre_personnes || 1} pers.</p>
              <p className="text-[11px] text-accent">{commande.moyen_paiement === 'TPE' ? 'TPE' : commande.moyen_paiement === 'CREDIT' ? 'Crédit' : commande.moyen_paiement === 'ORANGE_MONEY' ? 'Orange Money' : commande.moyen_paiement === 'MVOLA' ? 'MVola' : commande.moyen_paiement === 'GRATUIT' ? 'Gratuit' : 'Espèces'}</p>
            </div>
          </div>
        );
      },
    },
    {
      key: 'items',
      label: 'Articles',
      render: (commande: BarCommande) => (
        <button type="button" onClick={() => setDetailsOrder(commande)} aria-label={`Afficher les articles de la commande ${commande.id}`} className="block w-full cursor-pointer rounded-md text-left hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          {commande.items.length === 0 ? (
            <span className="text-sm text-slate-500">—</span>
          ) : (
            <>
              {commande.items.some((item) => item.is_addition && item.statut_traitement !== 'PRETE' && item.statut_traitement !== 'SERVIE') && <span className="mb-1 inline-block rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-400">AJOUT</span>}
              {commande.items.slice(0, 2).map((item, index) => (
                <p key={`${commande.id}-${index}`} className={`rounded px-1 text-sm ${item.statut_traitement === 'PRETE' || item.statut_traitement === 'SERVIE' ? 'bg-emerald-500/15 font-medium text-emerald-700 dark:text-emerald-300' : 'text-slate-300'}`}>
                  {item.nom} ×{item.quantite}{item.unite_consommation ? ` ${item.unite_consommation}` : ''}
                  {item.is_addition && item.statut_traitement !== 'PRETE' && item.statut_traitement !== 'SERVIE' && <span className="ml-2 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-400">AJOUT</span>}
                </p>
              ))}
              {commande.items.length > 2 && <p className="text-xs text-slate-500">+{commande.items.length - 2} autres</p>}
            </>
          )}
        </button>
      ),
    },
    {
      key: 'date',
      label: 'Date',
      render: (commande: BarCommande) => <span className="text-sm text-slate-300">{formatCommandeDate(commande.created_at)}</span>,
    },
    {
      key: 'creator',
      label: 'Pris par',
      render: (commande: BarCommande) => (
        <span className="text-sm text-slate-300">
          {[commande.creator_prenom, commande.creator_nom].filter(Boolean).join(' ') || 'Non renseigné'}
        </span>
      ),
    },
    {
      key: 'montant',
      label: 'Montant',
      render: (commande: BarCommande) => <span className="font-semibold text-accent">{formatCurrency(commande.total)}</span>,
    },
    {
      key: 'statut',
      label: 'Statut',
      render: (commande: BarCommande) => {
        const status = statusClasses[commande.statut] || statusClasses['En attente'];
        return <Badge variant={status.variant as any}>{status.label}</Badge>;
      },
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (commande: BarCommande) => {
        const isUpdating = updatingId === commande.id;
        const isOnOccupiedTable = Number(commande.table) > 0 && !['Encaissée', 'Annulée'].includes(commande.statut);
        const canManageOccupiedTable = userIsAdmin || userIsCashier || userIsCroupier || !isOnOccupiedTable || ownsOrder(commande);
        return (
          <>
            {canManageOccupiedTable && canModifyCommande && ['En attente', 'En préparation', 'Prête', 'Servie'].includes(commande.statut) && (
              <Button
                size="sm"
                variant="secondary"
                icon={<Pencil size={14} />}
                onClick={() => handleOpenEditModal(commande)}
                disabled={isUpdating}
                title="Modifier la commande"
                aria-label={`Modifier la commande ${commande.id}`}
              />
            )}
            {canManageOccupiedTable && canModifyCommande && !userIsCashier && ['En attente', 'En préparation', 'Prête'].includes(commande.statut) && (
              <Button
                size="sm"
                variant="secondary"
                icon={<MapPin size={14} />}
                onClick={() => handleOpenLocationModal(commande)}
                disabled={isUpdating}
                title="Changer d'emplacement"
                aria-label={`Changer l'emplacement de la commande ${commande.id}`}
              />
            )}
            {canStartOrder && (userIsAdmin || userIsCashier || isManager(currentUser) || userIsHostess || userIsCroupier || ownsOrder(commande)) && commande.statut === 'En attente' && (
              <Button
                size="sm"
                variant="secondary"
                icon={<ChefHat size={14} />}
                onClick={() => void handleStatusChange(commande.id, 'En préparation')}
                disabled={isUpdating}
              >
                {isUpdating ? '...' : 'Démarrer'}
              </Button>
            )}
            {canCancelOrder(commande) && (
              <Button
                size="sm"
                variant="danger"
                icon={<XCircle size={14} />}
                onClick={() => {
                  if (window.confirm('Annuler cette commande ?')) {
                    void handleStatusChange(commande.id, 'Annulée');
                  }
                }}
                disabled={isUpdating}
                title="Annuler la commande"
                aria-label={`Annuler la commande ${commande.id}`}
              />
            )}
            {canEncaisser && commande.statut === 'Servie' && !isChambreOrder(commande) && (
              <Button
                type="button"
                size="sm"
                variant="primary"
                icon={<DollarSign size={14} />}
                onClick={() => handleOpenPaymentModal(commande)}
                disabled={isUpdating}
              >
                {isUpdating ? '...' : 'Encaisser'}
              </Button>
            )}
            {canPrintTicket && <Button size="sm" variant="secondary" icon={<Printer size={14} />} onClick={() => handlePrintCommande(commande)} title="Imprimer le ticket de commande">Ticket</Button>}
            {canPrintInvoice && onPrintInvoice && (
              <Button size="sm" variant="secondary" icon={<Printer size={14} />} onClick={() => onPrintInvoice(commande.id)} title="Imprimer la facture">Facture</Button>
            )}
            {canDeleteOrder(commande) && (
              <Button size="sm" variant="danger" icon={<XCircle size={14} />} onClick={() => handleRequestDeleteCommande(commande)} disabled={deletingId === commande.id} title="Supprimer la commande">
                {deletingId === commande.id ? '...' : 'Supprimer'}
              </Button>
            )}
          </>
        );
      },
    },
  ];

  const displayedCommandes = localCommandes.filter((commande) => !['Encaissée', 'Annulée'].includes(commande.statut));
  const activeCommandes = displayedCommandes;
  const filteredCommandes = displayedCommandes.filter((commande) => {
    const query = commandeSearchTerm.trim().toLocaleLowerCase('fr-FR');
    if (!query) return true;

    const searchableValue = [
      commande.client,
      tables.find((tableItem) => Number(tableItem.id) === Number(commande.table))?.numero || String(commande.table),
      formatCommandeDate(commande.created_at),
      ...commande.items.map((item) => item.nom),
    ].join(' ').toLocaleLowerCase('fr-FR');

    return searchableValue.includes(query);
  });

  const data = filteredCommandes;
  const detailSubtotal = detailsOrder?.items.reduce(
    (sum, item) => sum + Number(item.prix || 0) * Number(item.quantite || 0),
    0
  ) || 0;
  const detailDiscountAmount = Math.max(0, detailSubtotal - Number(detailsOrder?.total || 0));
  const detailCollectedAmount = Number(detailsOrder?.montant_paye
    ?? detailsOrder?.payments?.reduce((sum, payment) => sum + Number(payment.montant || 0), 0)
    ?? 0);
  const detailBalance = Number(detailsOrder?.solde_restant
    ?? Math.max(0, Number(detailsOrder?.total || 0) - detailCollectedAmount));

  const totalCommandes = activeCommandes.reduce((sum, commande) => sum + commande.total, 0);
  const commandesEnAttente = activeCommandes.filter((commande) => commande.statut === 'En attente').length;
  const filteredCocktails = cocktails.filter((cocktail) => {
    const value = searchTerm.trim().toLowerCase();
    if (!value) return true;
    return `${cocktail.nom} ${cocktail.categorie}`.toLowerCase().includes(value);
  });
  const menuParts = (cocktail: BarProduct) => {
    const [category, subcategory] = (cocktail.categorie || 'Autres').split(/\s*(?:>|\/|\|)\s*/).map((part) => part.trim());
    return { category: category || 'Autres', subcategory: subcategory || '' };
  };
  const menuCategories = ['Toutes', ...Array.from(new Set([...cocktails.map((cocktail) => menuParts(cocktail).category).filter((category) => !isAccompanimentMenuCategory(category)), 'Accompagnements']))];
  const menuSubcategories = ['Toutes', ...Array.from(new Set(cocktails.filter((cocktail) => menuCategory === 'Toutes' || (menuCategory === 'Accompagnements' ? isAccompanimentMenuCategory(menuParts(cocktail).category) : menuParts(cocktail).category === menuCategory)).map((cocktail) => menuParts(cocktail).subcategory).filter(Boolean)))];
  const menuItems = filteredCocktails.filter((cocktail) => {
    const parts = menuParts(cocktail);
    return (menuCategory === 'Toutes' || (menuCategory === 'Accompagnements' ? isAccompanimentMenuCategory(parts.category) : parts.category === menuCategory)) && (menuSubcategory === 'Toutes' || parts.subcategory === menuSubcategory);
  });
  const editingOrderTableId = isEditingOrder
    ? commandes.find((commande) => commande.id === editingOrderId)?.table
    : undefined;

  const orderLocationOptions: OrderLocationOption[] = [
    ...[...tables]
      .sort((first, second) => first.numero.localeCompare(second.numero, 'fr', { numeric: true }))
      .map((tableItem) => ({
        kind: 'table' as const,
        label: `${normalizeVipTableLabel(tableItem.numero)}${isVipRestaurantTable(tableItem.numero) ? ' · VIP' : ''}`,
        tableId: tableItem.id,
      })),
    { kind: 'special', label: 'Gratuit', tableId: 0 },
    { kind: 'special', label: 'Pocker gratuit', tableId: 0 },
    { kind: 'special', label: 'Chambre', tableId: 0 },
  ];

  const selectedLocationInfo = getSelectedLocationInfo();

  return (
    <div className={`bar-commands-view ${visible ? 'space-y-4' : 'hidden'}`}>
      <div className="rounded-2xl border border-base bg-surface p-4 shadow-sm md:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h3 className="text-primary font-semibold">Commandes Bar</h3>
            <p className="text-sm text-slate-500">Créez une commande avec un client et une table issue de la base</p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-3 lg:w-auto">
            <div className="rounded-full border border-accent/20 bg-accent/10 px-3 py-2 text-sm text-accent">
              {activeCommandes.length} commande{activeCommandes.length > 1 ? 's' : ''} active{activeCommandes.length > 1 ? 's' : ''}
            </div>
            {canCreateCommande && (
              <Button className="min-h-12 flex-1 px-5 text-base sm:flex-none" icon={<Plus size={18} />} onClick={handleOpenModal}>
                {BAR_COMMANDES_ACTIONS.newOrderLabel}
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-base bg-surface p-4">
          <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Commandes actives</p>
          <p className="mt-2 text-2xl font-semibold text-primary">{activeCommandes.length}</p>
        </div>
        <div className="rounded-2xl border border-base bg-surface p-4">
          <p className="text-xs uppercase tracking-[0.2em] text-slate-500">En attente</p>
          <p className="mt-2 text-2xl font-semibold text-amber-400">{commandesEnAttente}</p>
        </div>
        <div className="rounded-2xl border border-base bg-surface p-4">
          <p className="text-xs uppercase tracking-[0.2em] text-slate-500">CA en cours</p>
          <p className="mt-2 text-2xl font-semibold text-accent">{formatCurrency(totalCommandes)}</p>
        </div>
      </div>

      <Modal isOpen={mergeDialogOpen} onClose={() => !mergingOrders && setMergeDialogOpen(false)} title="Fusionner deux factures" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-secondary">Les articles et montants seront regroupés sur la table conservée. L’autre table sera libérée. Seules les factures impayées peuvent être fusionnées.</p>
          <div className="space-y-2 rounded-xl border border-base bg-surface-2 p-3 text-sm">
            {selectedMergeOrders.map(order => <div key={order.id} className="flex justify-between gap-3"><span>{mergeTableLabel(order)} · Facture #{order.id}</span><strong>{formatCurrency(order.total)}</strong></div>)}
            <div className="border-t border-base pt-2 text-right font-semibold text-primary">Total regroupé : {formatCurrency(selectedMergeOrders.reduce((sum, order) => sum + Number(order.total || 0), 0))}</div>
          </div>
          <label className="block text-sm text-secondary">Table à conserver
            <select value={mergeTargetOrderId ?? ''} onChange={event => setMergeTargetOrderId(Number(event.target.value))} className="mt-1 w-full rounded-lg border border-base bg-surface px-3 py-2 text-primary">
              {selectedMergeOrders.map(order => <option key={order.id} value={order.id}>{mergeTableLabel(order)} · Facture #{order.id}</option>)}
            </select>
          </label>
          {mergeError && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-500">{mergeError}</p>}
          <div className="flex justify-end gap-2 border-t border-base pt-3">
            <Button variant="secondary" type="button" onClick={() => setMergeDialogOpen(false)} disabled={mergingOrders}>Annuler</Button>
            <Button type="button" onClick={() => void confirmMergeOrders()} disabled={mergingOrders || selectedMergeOrders.length !== 2 || mergeTargetOrderId == null}>
              <ArrowLeftRight size={15} /> {mergingOrders ? 'Fusion...' : 'Confirmer la fusion'}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={isLocationSelectionOpen} onClose={handleCancelLocationSelection} title="Choisir l'emplacement de la commande" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-secondary">Sélectionnez une table ou un type de réservation.</p>
          {isRefreshingTables && <p role="status" className="text-sm text-secondary">Actualisation des statuts des tables…</p>}
          {tableRefreshFailed && (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-red-400">
                Impossible d’actualiser les statuts des tables. Réessayez avant de choisir un emplacement.
                {tableRefreshError && <span className="block mt-1">{tableRefreshError}</span>}
              </p>
              <Button
                type="button"
                variant="secondary"
                disabled={isRefreshingTables}
                onClick={() => {
                  setIsRefreshingTables(true);
                  void loadTables().finally(() => setIsRefreshingTables(false));
                }}
              >
                Réessayer
              </Button>
            </div>
          )}
          <div className="grid grid-cols-4 gap-2">
            {orderLocationOptions.map((location) => {
              const status = location.kind === 'table'
                ? String(tables.find((tableItem) => Number(tableItem.id) === Number(location.tableId))?.statut || '').toUpperCase()
                : '';
              const activeTableOrder = location.kind === 'table'
                ? localCommandes.find((commande) => (
                  Number(commande.table) === Number(location.tableId)
                  && !isClosedBarOrder(commande.statut)
                ))
                : undefined;
              const isOwnedActiveOrder = activeTableOrder !== undefined
                && !userIsAdmin
                && canCreateCommande
                && ownsOrder(activeTableOrder);
              const isOccupied = location.kind === 'table'
                && (['OCCUPEE', 'EN_COURS'].includes(status) || Boolean(activeTableOrder));
              const tableOwner = location.kind === 'table' ? occupiedTableOwners[location.tableId] : undefined;
              const ownsOccupiedOrder = Boolean((activeTableOrder && ownsOrder(activeTableOrder)) || (tableOwner?.createdBy && Number(tableOwner.createdBy) === Number(currentUserId)));
              const canAccessOccupiedTable = userIsAdmin || ownsOccupiedOrder;
              const creatorRole = String(activeTableOrder?.creator_role || tableOwner?.role || '').toLowerCase();
              const creatorStyle = BAR_STAFF_ROLE_STYLES[creatorRole] || DEFAULT_BAR_STAFF_STYLE;
              const creatorName = [activeTableOrder?.creator_prenom, activeTableOrder?.creator_nom].filter(Boolean).join(' ').trim() || tableOwner?.name || '';
              const isCurrentOrderTable = location.kind === 'table' && Number(location.tableId) === Number(editingOrderTableId);
              const isUnavailable = status === 'HORS_SERVICE'
                || (isOccupied && !canAccessOccupiedTable)
                || (isOccupied && !isCurrentOrderTable && isEditingOrder);
              const statusLabel = isOwnedActiveOrder && !isEditingOrder
                ? 'Ajouter au ticket'
                : isCurrentOrderTable
                  ? `Actuelle · ${isOccupied ? 'Occupée' : 'Disponible'}`
                  : isOccupied
                    ? 'Occupée'
                  : status === 'RESERVEE'
                    ? 'Réservée'
                    : status === 'HORS_SERVICE'
                      ? 'Hors service'
                      : 'Disponible';
              return (
                <button
                  key={location.kind === 'table' ? location.tableId : location.label}
                  type="button"
                  disabled={isRefreshingTables || tableRefreshFailed || isUnavailable}
                  title={isOccupied && !canAccessOccupiedTable ? 'Table occupée : accès réservé au responsable ou à l’administrateur' : undefined}
                  onClick={() => {
                    if (isOccupied && location.kind === 'table' && !isEditingOrder) {
                      void handleShowOccupiedTable(location);
                      return;
                    }
                    handleSelectLocation(location);
                  }}
                  aria-label={location.kind === 'table' ? `${location.label}, ${statusLabel}${isOccupied && creatorName ? `, occupée par ${creatorName}${creatorRole ? `, ${creatorStyle.label}` : ''}` : ''}` : location.label}
                  className={`flex min-h-16 flex-col items-center justify-center rounded-lg border px-2 py-2 text-center text-xs font-semibold text-primary transition ${isOccupied ? creatorStyle.tile : isUnavailable ? 'border-red-500/30 bg-red-500/10' : status === 'RESERVEE' ? 'border-violet-500/40 bg-violet-500/10 hover:border-violet-400' : location.kind === 'table' ? 'border-base bg-surface-2 hover:border-accent hover:bg-accent/10' : 'border-amber-500/40 bg-amber-500/10'} ${isUnavailable ? 'cursor-not-allowed opacity-60' : ''}`}
                >
                  <span>{location.label}</span>
                  {location.kind === 'table' && <span className="mt-1 block text-[10px]">{statusLabel}</span>}
                  {isOccupied && <span className="mt-1 max-w-full truncate text-[9px] font-medium text-primary">{creatorName || 'Responsable non identifié'}{creatorRole ? ` · ${creatorStyle.label}` : ''}</span>}
                </button>
              );
            })}
            {userIsAdmin && <button type="button" onClick={() => {
              const nextNumber = Math.max(16, ...tables.map((tableItem) => Number(String(tableItem.numero).replace(/^TB?/i, '')) || 0)) + 1;
              setNewTableNumber(`T${nextNumber}`);
              setNewTableCapacity('4');
              setCreateTableError('');
              setShowCreateTableForm((visible) => !visible);
            }} className="flex min-h-16 flex-col items-center justify-center rounded-lg border border-dashed border-accent/50 bg-accent/5 px-2 py-2 text-center text-xs font-semibold text-accent transition hover:bg-accent/10">
              <Plus size={18} /><span className="mt-1">Créer une table</span>
            </button>}
          </div>
          {!userIsAdmin && (
            <p className="text-xs text-muted">Une table occupée est accessible à son responsable et à l’administrateur.</p>
          )}
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted" aria-label="Légende des couleurs du personnel">
            {[
              ['Hôtesse', 'bg-emerald-400'], ['Caissier', 'bg-red-400'],
              ['Barman', 'bg-violet-400'], ['Water', 'bg-cyan-400'], ['Manager', 'bg-amber-400'],
              ['Admin', 'bg-slate-400'],
            ].map(([label, colorClass]) => (
              <span key={label} className="inline-flex items-center gap-1"><span className={`h-2 w-2 rounded-full ${colorClass}`} />{label}</span>
            ))}
          </div>
          {showCreateTableForm && userIsAdmin && <form onSubmit={(event) => void handleCreateBarTable(event)} className="grid grid-cols-1 gap-3 rounded-lg border border-accent/30 bg-surface-2 p-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
            <label className="block text-xs text-secondary">Numéro de table<input autoFocus value={newTableNumber} onChange={(event) => setNewTableNumber(event.target.value)} maxLength={30} className="mt-1 w-full rounded-lg border border-base bg-surface px-3 py-2 text-sm text-primary" placeholder="T17" /></label>
            <label className="block text-xs text-secondary">Nombre de places<input type="number" min="1" step="1" value={newTableCapacity} onChange={(event) => setNewTableCapacity(event.target.value)} className="mt-1 w-full rounded-lg border border-base bg-surface px-3 py-2 text-sm text-primary" /></label>
            <Button type="submit" size="sm" disabled={isCreatingTable}>{isCreatingTable ? 'Création…' : 'Enregistrer'}</Button>
            <Button type="button" variant="secondary" size="sm" disabled={isCreatingTable} onClick={() => setShowCreateTableForm(false)}>Annuler</Button>
            {createTableError && <p role="alert" className="text-xs text-red-400 sm:col-span-4">{createTableError}</p>}
          </form>}
          <Button variant="danger" size="sm" type="button" onClick={handleCancelLocationSelection} className="w-auto self-end rounded-md px-3 py-1.5">
            Annuler
          </Button>
        </div>
      </Modal>

      <Modal
        isOpen={occupiedTableDetails !== null}
        onClose={() => setOccupiedTableDetails(null)}
        title={`Table ${occupiedTableDetails?.tableLabel || ''} occupée`}
        size="sm"
      >
        {occupiedTableDetails && (
          <div className="space-y-4">
            {occupiedTableDetails.isLoading && <p role="status" className="text-sm text-secondary">Vérification de la commande active…</p>}
            {occupiedTableDetails.error && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">{occupiedTableDetails.error}</p>}
            {occupiedTableDetails.creatorName && (
              <>
                <div className="rounded-lg border border-base bg-surface-2 p-3">
                  <p className="text-xs text-muted">Responsable</p>
                  <p className="mt-1 font-semibold text-primary">{occupiedTableDetails.creatorName}</p>
                </div>
                {occupiedTableDetails.status && (
                  <div className="rounded-lg border border-base bg-surface-2 p-3">
                    <p className="text-xs text-muted">Statut de la commande</p>
                    <p className="mt-1 font-semibold text-primary">
                      {BAR_ORDER_STATUS_LABELS[occupiedTableDetails.status] || occupiedTableDetails.status}
                    </p>
                  </div>
                )}
                {(occupiedTableDetails.client || occupiedTableDetails.roomGuestName || occupiedTableDetails.roomLabel) && (
                  <div className="rounded-lg border border-base bg-surface-2 p-3">
                    <p className="text-xs text-muted">Client / chambre</p>
                    <p className="mt-1 font-semibold text-primary">
                      {occupiedTableDetails.roomGuestName || occupiedTableDetails.client || 'Client'}
                      {occupiedTableDetails.roomLabel ? ` — ${occupiedTableDetails.roomLabel}` : ''}
                    </p>
                  </div>
                )}
                {occupiedTableDetails.createdAt && (
                  <p className="text-sm text-secondary">Créée le {formatDate(occupiedTableDetails.createdAt)}</p>
                )}
                {occupiedTableDetails.detailsAvailable ? (
                  <div>
                    <h4 className="mb-2 font-semibold text-primary">Articles commandés</h4>
                    {occupiedTableDetails.items?.length ? (
                      <ul className="divide-y divide-border rounded-lg border border-base">
                        {occupiedTableDetails.items.map((item, index) => (
                          <li key={`${item.product_nom}-${index}`} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                            <span className="text-primary">{item.product_nom}</span>
                            <span className="shrink-0 font-semibold text-secondary">×{item.quantite}{item.unite_consommation ? ` ${item.unite_consommation}` : ''}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="rounded-lg border border-base p-3 text-sm text-secondary">Aucun article dans cette commande.</p>
                    )}
                    {occupiedTableDetails.total !== undefined && (
                      <p className="mt-3 flex justify-between border-t border-border pt-3 font-semibold text-primary">
                        <span>Total</span>
                        <span>{formatCurrency(occupiedTableDetails.total)}</span>
                      </p>
                    )}
                  </div>
                ) : (
                  <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-300">
                    Le détail des articles est disponible pour les commandes en préparation ou prêtes.
                  </p>
                )}
              </>
            )}
            <div className="flex justify-end">
              <Button type="button" variant="secondary" onClick={() => setOccupiedTableDetails(null)}>Fermer</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={isModalOpen}
        onClose={handleCloseModal}
        onBackdropClick={handleBackdropCloseModal}
        title={`${isEditingOrder ? 'Modifier la commande · Bar' : 'Nouvelle commande · Bar'} — ${selectedLocationInfo.badgeLabel}`}
        size="full"
        panelClassName="bar-order-modal"
        headerClassName="bar-order-header"
        bodyClassName="bar-order-body"
      >
        <form onSubmit={handleAjouterCommande} className="bar-order-form">

          <div className="bar-order-location">
            <div className="bar-order-location-label">
              <MapPin size={16} aria-hidden="true" />
              <span>
                {selectedLocationInfo.type === 'TABLE'
                  ? selectedLocationInfo.title.replace(/^Emplacement\s*:\s*/, '')
                  : selectedLocationInfo.title}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setTableRefreshFailed(false);
                setIsRefreshingTables(true);
                setIsModalOpen(false);
                setIsLocationSelectionOpen(true);
                void loadTables().finally(() => setIsRefreshingTables(false));
              }}
            >
              Changer
            </button>
          </div>

          {feedback && (
            <div role="alert" className={`bar-order-feedback rounded-xl p-3 text-sm flex items-center justify-between border ${feedback.type === 'error' ? 'bg-red-500/10 border-red-500/20 text-red-400' : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'}`}>
              <span>{feedback.message}</span>
              <button type="button" onClick={() => setFeedback(null)} className="text-xs opacity-80 hover:opacity-100">✕</button>
            </div>
          )}
          {draftStorageError && <p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">{draftStorageError}</p>}
          {draftNotice && !isEditingOrder && (
            <div role="status" className="flex items-center justify-between gap-3 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-sm text-sky-200">
              <span>{draftNotice}</span>
              <button type="button" className="shrink-0 underline" onClick={handleClearDraft}>Effacer</button>
            </div>
          )}
          {isAppendingToActiveOrder && (
            <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
              Les articles seront ajoutés au ticket actif. S’il était déjà servi, il repassera en préparation.
            </p>
          )}

          {requiresPersonName && (
            <div className="bar-order-named rounded-xl border border-accent/20 bg-accent/5 p-3">
              {selectedLocation?.label === 'Chambre' ? (
                <div className="relative grid gap-2">
                  <Input
                    label="Nom de la personne (Client hôtel)"
                    value={chamberReservationSearch}
                    onChange={(event) => {
                      const nextValue = event.target.value;
                      setChamberReservationSearch(nextValue);
                      setSpecialPersonName(nextValue);
                      setSelectedChamberRoomLabel('');
                      setShowChamberSuggestions(true);
                    }}
                    onFocus={() => setShowChamberSuggestions(true)}
                    placeholder="Nom, prénom ou chambre"
                  />
                  {selectedChamberRoomLabel && (
                    <div className="flex items-center justify-between rounded-lg border border-accent/30 bg-accent/10 px-3 py-2 text-sm text-secondary">
                      <span>Client associé à <strong className="font-semibold text-accent">{selectedChamberRoomLabel}</strong></span>
                      <button
                        type="button"
                        onClick={() => setSelectedChamberRoomLabel('')}
                        className="rounded-md p-1 text-muted transition hover:bg-surface-2 hover:text-primary"
                        title="Détacher la chambre"
                      >
                        ✕
                      </button>
                    </div>
                  )}
                  {showChamberSuggestions && (
                    <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-20 max-h-56 overflow-y-auto rounded-xl border border-base bg-surface shadow-xl">
                      {visibleChamberSuggestions.map((option) => (
                        <button
                          key={`${option.reservationId}-${option.value}`}
                          type="button"
                          onClick={() => handleChamberPersonSelect(option)}
                          className="flex w-full items-center justify-between gap-3 border-b border-base px-3 py-2.5 text-left text-sm text-primary transition last:border-b-0 hover:bg-surface-2"
                        >
                          <span className="min-w-0 truncate font-medium">{option.value}</span>
                          <span className="shrink-0 rounded-full bg-accent/10 px-2 py-1 text-xs font-medium text-accent">{option.roomLabel}</span>
                        </button>
                      ))}
                      {visibleChamberSuggestions.length === 0 && (
                        <p className="px-3 py-3 text-sm text-secondary">Aucun client ou chambre trouvé.</p>
                      )}
                    </div>
                  )}
                </div>
              ) : isPokerLocation ? (
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                  <Input
                    label="Nom de la personne (Joueur Poker)"
                    value={specialPersonName}
                    onChange={(event) => setSpecialPersonName(event.target.value)}
                    placeholder="Ex. Théophile"
                  />
                  <Button type="button" onClick={handleAddPokerPerson} className="w-full sm:w-auto">
                    Ajouter
                  </Button>
                  {pokerPeople.length > 0 && (
                    <Select
                      label="Personne active"
                      value={specialPersonName}
                      onChange={(event) => handleSelectPokerPerson(event.target.value)}
                      options={pokerPeople.map((name) => ({ value: name, label: name }))}
                      className="sm:col-span-2"
                    />
                  )}
                </div>
              ) : (
                <Input
                  label="Nom du bénéficiaire (Consommation offerte)"
                  value={specialPersonName}
                  onChange={(event) => setSpecialPersonName(event.target.value)}
                  placeholder="Ex. Théophile / Nom de l'invité"
                />
              )}
            </div>
          )}

          {!isNamedLocation && (
            <>
              <Input
                label="Client (facultatif)"
                value={client}
                onChange={(event) => setClient(event.target.value)}
                list="bar-order-client-suggestions"
                placeholder="Choisir ou saisir un nom ; laisser vide si anonyme"
              />
              <datalist id="bar-order-client-suggestions">
                {clients.map((clientItem) => {
                  const clientName = `${clientItem.nom}${clientItem.prenom ? ` ${clientItem.prenom}` : ''}`.trim();
                  return <option key={clientItem.id} value={clientName} label={clientItem.code_client ? `${clientName} (${clientItem.code_client})` : clientName} />;
                })}
              </datalist>
            </>
          )}

          <div className="bar-order-fields grid grid-cols-1 gap-2 rounded-xl border border-accent/20 bg-accent/5 p-3 sm:grid-cols-2">
            <Input label="Personnes" type="number" min="1" value={nombrePersonnes} onChange={(event) => setNombrePersonnes(event.target.value)} />
            <Select
              label="Paiement prévu"
              value={moyenPaiement}
              onChange={(event) => setMoyenPaiement(event.target.value as NonNullable<BarCommande['moyen_paiement']>)}
              options={[
                { value: 'ESPECES', label: 'Espèces' },
                { value: 'CREDIT', label: 'Crédit' },
                { value: 'TPE', label: 'TPE' },
                { value: 'ORANGE_MONEY', label: 'Orange Money' },
                { value: 'MVOLA', label: 'MVola' },
                { value: 'GRATUIT', label: 'Gratuit' },
              ]}
            />
          </div>

          <section className="bar-order-ticket rounded-xl border border-base bg-[#171b1c] p-3 shadow-inner">
            <div className="mb-3 flex items-center justify-between border-b border-base pb-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">Ticket</p>
                {isEditingOrder && <p className="mt-1 text-lg font-semibold text-primary">{client || specialPersonName || 'Client anonyme'}</p>}
              </div>
              <span className="text-xs text-muted">{selectedArticleCount} article{selectedArticleCount > 1 ? 's' : ''}</span>
            </div>
            {selectedItems.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted">Sélectionnez un article</p>
            ) : (
              <div className="bar-order-ticket-items space-y-2">
                {selectedItems.map((item, index) => (
                  <div key={`${item.nom}-${index}`} className="flex flex-col gap-2 rounded-lg border border-base bg-surface-2 px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <span className="block truncate text-secondary">{item.nom}{isAccompanimentCategory(item.categorie) ? <span className="ml-1 text-emerald-400">({item.offert ? 'offert avec le plat' : 'payant seul'})</span> : null}</span>
                      </div>
                      <div className="flex items-center gap-2">
                      {canAdjustTicketQuantity ? (
                        <div className="flex items-center gap-1 rounded-lg border border-base bg-surface px-2 py-1">
                          <button type="button" onClick={() => handleUpdateItemQuantity(index, -1)} className="px-1 text-slate-400 transition hover:text-white" aria-label={`Diminuer la quantité de ${item.nom}`}>−</button>
                          <input type="number" min="1" step="1" value={item.quantite} onChange={(event) => handleSetItemQuantity(index, Number(event.target.value))} className="w-10 border-0 bg-transparent px-0 text-center text-primary outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" aria-label={`Quantité de ${item.nom}`} />
                          <button type="button" onClick={() => handleUpdateItemQuantity(index, 1)} className="px-1 text-slate-400 transition hover:text-white" aria-label={`Augmenter la quantité de ${item.nom}`}>+</button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1 rounded-lg border border-base bg-surface px-2 py-1">
                          <span className="min-w-5 text-center text-primary">×{item.quantite}</span>
                          {canIncreaseTicketQuantity && (
                            <button type="button" onClick={() => handleUpdateItemQuantity(index, 1)} className="px-1 text-slate-400 transition hover:text-white" aria-label={`Augmenter la quantité de ${item.nom}`}>+</button>
                          )}
                        </div>
                      )}
                      <span className="shrink-0 text-accent">{formatCurrency((item.offert ? 0 : Number(item.prix_catalogue ?? item.prix)) * item.quantite)}</span>
                      {isAccompanimentCategory(item.categorie) && Number(item.prix_catalogue ?? item.prix) > 0 && <button type="button" onClick={() => handleToggleAccompanimentPricing(index)} className="rounded-md border border-base bg-surface px-2 py-1 text-[11px] font-semibold text-secondary hover:text-primary" aria-label={item.offert ? `Facturer ${item.nom}` : `Offrir ${item.nom}`}>{item.offert ? 'Facturer' : 'Offrir'}</button>}
                      {canDeleteTicketItem && <button type="button" onClick={() => void handleRemoveItem(index)} disabled={isSubmittingOrder} className="text-red-400 transition hover:text-red-300 disabled:opacity-50" aria-label={`Supprimer ${item.nom}`}><XCircle size={14} /></button>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-3 flex items-center justify-between border-t border-base pt-3 text-sm font-bold">
              <span>Sous-total</span>
              <span className="text-primary">{formatCurrency(subtotal)}</span>
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-base pt-3 text-sm font-bold">
              <span>Total</span>
              <span className="text-accent">{formatCurrency(subtotal)}</span>
            </div>
          </section>

          <div className="bar-order-menu overflow-hidden rounded-2xl border-2 border-accent/40 shadow-[0_0_28px_rgba(245,158,11,0.12)]">
            <div className="bar-order-menu-toolbar flex items-center justify-between border-b border-accent/25 bg-accent/5 px-4 py-3">
              <p className="text-sm font-bold uppercase tracking-[0.18em] text-accent">Bar &amp; Restaurant</p>
              <div className="bar-order-search">
                <Input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Rechercher" aria-label="Rechercher un article" />
              </div>
            </div>
            <div className="bar-order-menu-grid">
              <nav className="bar-order-categories touch-pan-x overscroll-contain" aria-label="Catégories du bar">
                {menuCategories.map((category) => (
                  <button
                    key={category}
                    type="button"
                    onClick={() => {
                      setMenuCategory(category);
                      setMenuSubcategory('Toutes');
                      setSearchTerm('');
                    }}
                    aria-pressed={menuCategory === category}
                    className={`bar-order-category ${menuCategory === category ? 'is-active' : ''}`}
                  >
                    {category}
                  </button>
                ))}
              </nav>
              <div className="bar-order-menu-content">
                {menuSubcategories.length > 1 && (
                  <div className="bar-order-subcategories mb-3 flex shrink-0 gap-2 overflow-x-auto border-b border-base pb-3">
                    {menuSubcategories.map((subcategory) => <button key={subcategory} type="button" onClick={() => setMenuSubcategory(subcategory)} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold ${menuSubcategory === subcategory ? 'bg-sky-500 text-white' : 'bg-surface-2 text-muted'}`}>{subcategory}</button>)}
                  </div>
                )}
                <div className="bar-order-products touch-pan-y">
                  {menuItems.map((cocktail) => {
                    // Comme dans l'onglet Bar & Cocktails, les plats servis au bar
                    // ne dépendent pas du stock des boissons du bar.
                    const isRestaurantProduct = cocktail.source_module === 'RESTAURANT';
                    const isRestaurantMenuItem = isRestaurantProduct || isFoodBarProduct(cocktail);
                    const isSpecialBillardItem = cocktail.id <= 0 && !isRestaurantMenuItem;
                    const productId = Number(cocktail.restaurant_product_id ?? cocktail.id);
                    const sourceModule = cocktail.source_module || 'BAR';
                    const stock = stockMap[productId] ?? (cocktail.quantite != null
                      ? { quantite: Number(cocktail.quantite), unite: cocktail.unite || 'unités' }
                      : undefined);
                    const selectedQuantity = getSelectedProductQuantity(sourceModule, productId);
                    const originalQuantity = originalEditQuantities[getProductKey(sourceModule, productId)] || 0;
                    const addedQuantity = Math.max(0, selectedQuantity - originalQuantity);
                    const availableQuantity = stock ? Number(stock.quantite) : 0;
                    const remainingQuantity = availableQuantity - addedQuantity;
                    const unavailableRestaurantFinishedStock = isRestaurantProduct
                      && Number(cocktail.quantite ?? -1) >= 0
                      && Number(cocktail.quantite ?? 0) <= 0
                      && (!cocktail.stock_suivi_recette);
                    const unavailable = unavailableRestaurantFinishedStock
                      || (!isRestaurantMenuItem
                        && !isSpecialBillardItem
                        && (!stock || !Number.isFinite(availableQuantity) || remainingQuantity <= 0));
                    return <button key={cocktail.id} type="button" disabled={unavailable} onClick={() => handleAddItem(cocktail)} className={`bar-order-product ${unavailable ? 'is-unavailable' : ''}`}>
                      <span className="bar-order-product-info">
                        <span className="bar-order-product-name">{cocktail.nom}</span>
                        {isAccompanimentCategory(cocktail.categorie) && <span className="bar-order-product-stock">Accompagnement · offert avec un plat, payant seul</span>}
                        {isRestaurantProduct
                          ? <span className="bar-order-product-stock">{unavailableRestaurantFinishedStock ? 'Stock épuisé' : cocktail.quantite != null ? `Stock : ${cocktail.quantite} unités` : 'Stock géré par la recette'}</span>
                          : !isRestaurantMenuItem && !isSpecialBillardItem
                            ? <span className="bar-order-product-stock">{unavailable ? 'Stock insuffisant' : `Stock : ${remainingQuantity} ${stock?.unite || 'unités'}`}</span>
                            : null}
                        <span className="bar-order-product-price">{formatCurrency(cocktail.prix)}</span>
                      </span>
                      <span className="bar-order-product-add" aria-hidden="true"><Plus size={19} /></span>
                    </button>;
                  })}
                  {menuItems.length === 0 && <p className="bar-order-empty-menu">Aucun article disponible.</p>}
                </div>
              </div>
            </div>
          </div>

          <div className="bar-order-actions flex gap-3 pt-2">
            <Button variant="secondary" type="button" onClick={handleCloseModal} className="flex-1">
              Annuler
            </Button>
            <Button type="submit" className="flex-1" disabled={selectedItems.length === 0 || isSubmittingOrder}>
              <Plus size={16} />
              {isSubmittingOrder ? 'Enregistrement...' : isEditingOrder ? 'Enregistrer les modifications' : isAppendingToActiveOrder ? 'Ajouter au ticket actif' : 'Créer la commande'}
            </Button>
          </div>
        </form>
      </Modal>

      <BarOrderPaymentModal
        isOpen={paymentOrder !== null}
        order={paymentOrder ? {
          id: paymentOrder.id,
          total: paymentOrder.total,
          solde_restant: paymentOrder.solde_restant,
          moyen_paiement: paymentOrder.moyen_paiement,
          montant_paye: paymentOrder.montant_paye,
          remise_globale_pourcentage: paymentOrder.remise_globale_pourcentage,
          subtotal: paymentOrder.items.reduce((sum, item) => sum + Number(item.prix || 0) * Number(item.quantite || 0), 0),
        } : null}
        onClose={() => setPaymentOrder(null)}
        onConfirm={handleConfirmPayment}
      />

      <Modal isOpen={detailsOrder !== null} onClose={() => setDetailsOrder(null)} title={`Commande #${detailsOrder?.id ?? ''} · Détail des articles`} size="md">
        <div className="space-y-3">
          {itemStatusError && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-500">{itemStatusError}</p>}
          {detailsOrder?.created_at && <p className="text-xs text-muted">Commande créée : {formatDate(detailsOrder.created_at)}</p>}
          {detailsOrder?.items?.length ? detailsOrder.items.map((item, index) => (
            <div key={`${detailsOrder.id}-${index}`} className={`flex items-start justify-between gap-3 rounded-lg border px-3 py-2 ${item.statut_traitement === 'PRETE' || item.statut_traitement === 'SERVIE' ? 'border-emerald-500/40 bg-emerald-500/15' : 'border-base bg-surface-2'}`}>
              <div className="min-w-0">
                <p className="font-medium text-primary">{item.nom}</p>
                {item.is_addition && item.statut_traitement !== 'PRETE' && item.statut_traitement !== 'SERVIE' && <span className="mt-1 inline-block rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-400">AJOUT</span>}
                <p className={`mt-1 text-xs ${item.statut_traitement === 'PRETE' || item.statut_traitement === 'SERVIE' ? 'font-semibold text-emerald-700 dark:text-emerald-300' : 'text-secondary'}`}>{item.statut_traitement === 'SERVIE' ? 'Servie' : item.statut_traitement === 'PRETE' ? 'Pr\u00eate' : 'En attente'}</p>
                {item.ready_at && <p className="mt-1 text-[11px] text-muted">Prête : {formatDate(item.ready_at)} · {[item.ready_by_prenom, item.ready_by_nom].filter(Boolean).join(' ') || 'Utilisateur'}</p>}
                {item.served_at && <p className="mt-1 text-[11px] text-muted">Servie : {formatDate(item.served_at)} · {[item.served_by_prenom, item.served_by_nom].filter(Boolean).join(' ') || 'Utilisateur'}</p>}
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm text-secondary">× {item.quantite}{item.unite_consommation ? ` ${item.unite_consommation}` : ''}</p>
                <p className="font-semibold text-primary">{formatCurrency(Number(item.prix) * Number(item.quantite))}</p>
                {Number(item.remise_pourcentage) > 0 && <p className="text-[11px] text-emerald-500">Remise {item.remise_pourcentage}%</p>}
                {canUpdateItemStatus && detailsOrder && ['EN PREPARATION', 'PRETE'].includes(detailsOrder.statut.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()) && item.statut_traitement !== 'SERVIE' && item.id && (
                  <div className="mt-2 flex flex-wrap justify-end gap-1">
                    {item.statut_traitement !== 'PRETE'
                      ? (!item.requires_preparation || isAdmin(currentUser) || isCashier(currentUser) || isBarman(currentUser) || userIsCroupier) && <Button size="sm" icon={<CheckCircle2 size={14} />} onClick={() => void handleUpdateItemStatus(item.id!, 'PRETE')} disabled={updatingItemId !== null}>Marquer comme prête</Button>
                      : <Button size="sm" variant="secondary" icon={<CheckCircle2 size={14} />} onClick={() => void handleUpdateItemStatus(item.id!, 'SERVIE')} disabled={updatingItemId !== null}>Servir</Button>}
                  </div>
                )}
              </div>
            </div>
          )) : <p className="text-sm text-secondary">Aucun article dans cette commande.</p>}
          {detailsOrder?.started_at && <p className="text-xs text-muted">Démarrée : {formatDate(detailsOrder.started_at)} · {[detailsOrder.started_by_prenom, detailsOrder.started_by_nom].filter(Boolean).join(' ') || 'Utilisateur'}</p>}
          {detailsOrder?.paid_at && <p className="text-xs text-muted">Dernier encaissement : {formatDate(detailsOrder.paid_at)} · {[detailsOrder.paid_by_prenom, detailsOrder.paid_by_nom].filter(Boolean).join(' ') || 'Utilisateur'}</p>}
          {detailsOrder && (
            <div className="space-y-1 rounded-lg border border-base bg-surface-2 p-3 text-sm">
              <div className="flex justify-between gap-3 text-secondary"><span>Sous-total avant remise</span><span>{formatCurrency(detailSubtotal)}</span></div>
              {Number(detailsOrder.remise_globale_pourcentage) > 0 && (
                <div className="flex justify-between gap-3 text-emerald-500">
                  <span>Remise globale ({detailsOrder.remise_globale_pourcentage} %)</span>
                  <span>− {formatCurrency(detailDiscountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between gap-3 border-t border-base pt-2 font-semibold text-primary"><span>Total net de la vente</span><span>{formatCurrency(detailsOrder.total)}</span></div>
              <div className="flex justify-between gap-3 text-secondary"><span>Montant encaissé (CA)</span><span>{formatCurrency(detailCollectedAmount)}</span></div>
              {detailBalance > 0 && <div className="flex justify-between gap-3 text-secondary"><span>Reste à encaisser</span><span>{formatCurrency(detailBalance)}</span></div>}
            </div>
          )}
        </div>
      </Modal>

      <Modal isOpen={pendingDeleteOrder !== null} onClose={() => setPendingDeleteOrder(null)} title="Confirmer la suppression" size="sm">
        <div className="space-y-5">
          <div className="flex gap-3 rounded-xl border border-red-500/20 bg-red-500/10 p-4">
            <AlertTriangle className="mt-0.5 shrink-0 text-red-400" size={20} />
            <div>
              <p className="font-semibold text-primary">Supprimer cette commande ?</p>
              <p className="mt-1 text-sm leading-relaxed text-secondary">
                Cette action supprimera définitivement la commande de {pendingDeleteOrder?.client || 'ce client'} et ses articles.
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setPendingDeleteOrder(null)} className="rounded-lg px-4">
              Annuler
            </Button>
            <Button variant="danger" type="button" onClick={() => { if (pendingDeleteOrder) void handleDeleteCommande(pendingDeleteOrder); }} disabled={pendingDeleteOrder !== null && deletingId === pendingDeleteOrder.id} className="rounded-lg px-4">
              {pendingDeleteOrder !== null && deletingId === pendingDeleteOrder.id ? 'Suppression...' : 'Supprimer'}
            </Button>
          </div>
        </div>
      </Modal>

      <div className="rounded-2xl overflow-hidden border border-base bg-surface">
        <div className="flex flex-col items-start justify-between gap-3 border-b border-base px-4 py-4 md:px-6 xl:flex-row xl:items-center">
          <h3 className="text-primary font-semibold text-base sm:text-lg">Liste des commandes</h3>
          <div className="flex w-full flex-col gap-2 lg:max-w-xl xl:w-auto xl:flex-row xl:items-center">
            {canMergeOrders && <Button type="button" variant="secondary" className="min-h-12 w-full justify-center px-4 text-base xl:w-auto" icon={<ArrowLeftRight size={18} />} onClick={openMergeDialog} disabled={mergeSelectionIds.length !== 2 || mergingOrders}>
              Fusionner ({mergeSelectionIds.length}/2)
            </Button>}
            <Input
              value={commandeSearchTerm}
              onChange={(event) => setCommandeSearchTerm(event.target.value)}
              placeholder="Rechercher client, table..."
              className="min-h-12 w-full text-base xl:max-w-xs"
            />
          </div>
        </div>

        {mergeSuccess && <p role="status" className="mx-3 mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm text-emerald-600 sm:mx-6">{mergeSuccess}</p>}
        {itemStatusError && <p role="alert" className="mx-3 mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-400 sm:mx-6">{itemStatusError}</p>}

        {data.length === 0 ? (
          <div className="p-6 sm:p-8 text-center text-slate-500 text-sm">
            {activeCommandes.length === 0
              ? `${BAR_COMMANDES_ACTIONS.emptyTitle}. ${BAR_COMMANDES_ACTIONS.emptyDescription}`
              : 'Aucune commande ne correspond à votre recherche.'}
          </div>
        ) : (
          <>
            <div className="bar-command-cards block space-y-3 p-3 md:space-y-4 md:p-4 xl:hidden">
              {data.map((commande) => (
                <div key={commande.id} className="bar-command-card space-y-3 rounded-xl border border-base bg-surface-2 p-4 text-sm md:p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 flex-1 min-w-0">
                      {columns[0].render(commande)}
                    </div>
                    <span className="flex-shrink-0">{columns[3].render(commande)}</span>
                  </div>
                  <div className="text-slate-400">{columns[1].render(commande)}</div>
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-base pt-3 text-sm">
                    <div className="text-slate-500">{columns[2].render(commande)}</div>
                    <div className="text-slate-500">Pris par : {columns[3].render(commande)}</div>
                    <div className="flex flex-col items-end gap-1">
                      {columns[4].render(commande)}
                      {columns[5].render(commande)}
                    </div>
                  </div>
                  <div className="bar-command-card-actions flex flex-wrap gap-2 border-t border-base pt-3">{columns[6].render(commande)}</div>
                </div>
              ))}
            </div>

            <div className="hidden overflow-x-auto xl:block">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-surface-2 text-slate-400 text-xs">
                  <tr>
                    <th className="px-3 py-3 font-medium">Table</th>
                    <th className="px-3 py-3 font-medium">Articles</th>
                    <th className="px-3 py-3 font-medium">Date</th>
                    <th className="px-3 py-3 font-medium">Pris par</th>
                    <th className="px-3 py-3 font-medium">Montant</th>
                    <th className="px-3 py-3 font-medium">Statut</th>
                    <th className="px-3 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((commande) => (
                    <tr key={commande.id} className={`border-t border-base transition ${commande.statut === 'Encaissée' ? 'bg-emerald-500/10 hover:bg-emerald-500/15' : 'hover:bg-surface-2/50'}`}>
                      <td className="px-3 py-3">{columns[0].render(commande)}</td>
                      <td className="px-3 py-3">{columns[1].render(commande)}</td>
                      <td className="px-3 py-3">{columns[2].render(commande)}</td>
                      <td className="px-3 py-3">{columns[3].render(commande)}</td>
                      <td className="px-3 py-3">{columns[4].render(commande)}</td>
                      <td className="px-3 py-3">{columns[5].render(commande)}</td>
                      <td className="px-3 py-3 text-right">
                        <div className="flex gap-1 justify-end">{columns[6].render(commande)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
