// components/Hotel/ReservationList.tsx
import React, { useState, useEffect } from 'react';
import { Reservation, ReservationPayment } from '../../types/hotel.types';
import { formatCurrency, formatDate, formatDateTime } from '../../utils/data';
import {
  Calendar,
  Edit,
  X,
  Loader,
  AlertCircle,
  Trash2,
  Phone,
  Mail,
  ChevronDown,
  ChevronUp,
  User,
  UserCheck,
  DoorOpen,
  CreditCard,
  Printer
} from 'lucide-react';
import { printReservationTicket, receiptDataFromReservation } from '../../utils/hotelReceipt';
import { useReservations } from '../../hooks/useReservations';
import { useClients } from '../../hooks/useClients';
import { useRooms } from '../../hooks/useRooms';
import { toast } from 'react-hot-toast';
import AuthService from '../../services/authService';
import { reservationService } from '../../services/reservation.service';
import api from '../../lib/api';
import { madagascarDate } from '../../lib/timezone';
import { Button, Modal } from '../UI';
import { onRealtimeChange } from '../../services/realtime.service';

interface ReservationListProps {
  reservations?: Reservation[];
  onEdit?: (reservation: Reservation) => void;
  onEncaisser?: (reservation: Reservation) => void;
  onCheckIn?: (reservation: Reservation) => void;
  onCancel?: (reservationId: number) => void;
  onDelete?: (reservationId: number) => void;
  refreshTrigger?: number;
  paymentCancelledTrigger?: number;
  view?: 'active' | 'history';
}

export const ReservationList: React.FC<ReservationListProps> = ({ onEdit, onEncaisser, onCheckIn, refreshTrigger, paymentCancelledTrigger, view = 'active' }) => {
  const {
    reservations,
    loading: reservationsLoading,
    error: reservationsError,
    stats,
    loadReservations,
    cancelReservation,
    deleteReservation
  } = useReservations();

  const { clients, loading: clientsLoading, loadClients } = useClients();
  const { rooms, loading: roomsLoading, loadRooms } = useRooms();
  const [users, setUsers] = useState<any[]>([]);
  const [hiddenReservationIds, setHiddenReservationIds] = useState<number[]>([]);
  const [hideReservationFromHistory, setHideReservationFromHistory] = useState(false);

  const [selectedDateType, setSelectedDateType] = useState<'TOUS' | 'ARRIVAL' | 'DEPARTURE'>('TOUS');
  const [stayDateFilter, setStayDateFilter] = useState<'ALL' | 'TODAY'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterFromDate, setFilterFromDate] = useState('');
  const [filterToDate, setFilterToDate] = useState('');
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [reservationToDelete, setReservationToDelete] = useState<Reservation | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [expandedPayments, setExpandedPayments] = useState<ReservationPayment[]>([]);
  const [expandedRoomOrders, setExpandedRoomOrders] = useState<Array<{
    id: number;
    module: 'BAR' | 'RESTAURANT';
    created_at?: string;
    total: number;
    items: Array<{ name: string; quantity: number; unitPrice: number; total: number }>;
  }>>([]);
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [enrichedReservations, setEnrichedReservations] = useState<Reservation[]>([]);
  const [roomSpendByReservation, setRoomSpendByReservation] = useState<Record<number, { bar: number; restaurant: number }>>({});
  const [historyFromDate, setHistoryFromDate] = useState('');
  const [historyToDate, setHistoryToDate] = useState('');
  const [userSearchTerm, setUserSearchTerm] = useState('');
  const [hotelPaymentMethod, setHotelPaymentMethod] = useState('');
  const [paymentsByReservation, setPaymentsByReservation] = useState<Record<number, ReservationPayment[]>>({});
  const [creditPayment, setCreditPayment] = useState<{
    reservationId: number;
    paymentId: number;
    person: string;
    amount: number;
  } | null>(null);
  const [creditMethod, setCreditMethod] = useState('ESPECES');
  const [payingCredit, setPayingCredit] = useState(false);
  const [creditError, setCreditError] = useState<string | null>(null);
  const isDirection = ['admin', 'manager'].includes(String(AuthService.getCurrentUser()?.role || '').toLowerCase());
  const isAdminUser = String(AuthService.getCurrentUser()?.role || '').toLowerCase() === 'admin';

  useEffect(() => {
    if (expandedId === null) {
      setExpandedPayments([]);
      setExpandedRoomOrders([]);
      return;
    }
    let cancelled = false;
    setPaymentsLoading(true);
    Promise.all([
      reservationService.getReservationPayments(expandedId),
      reservationService.getReservationRoomOrders(expandedId),
    ])
      .then(([payments, roomOrders]) => {
        if (!cancelled) {
          setExpandedPayments(payments);
          setExpandedRoomOrders(roomOrders);
        }
      })
      .catch(() => { if (!cancelled) { setExpandedPayments([]); setExpandedRoomOrders([]); } })
      .finally(() => { if (!cancelled) setPaymentsLoading(false); });
    return () => { cancelled = true; };
  }, [expandedId]);

  // 🟢 État local pour stocker les IDs des réservations déjà encaissées
  const [encaissedIds, setEncaissedIds] = useState<number[]>([]);

  // Charger toutes les données
  useEffect(() => {
    const loadAllData = async () => {
      await Promise.all([loadReservations(), loadClients(), loadRooms()]);
      // Load users for history filtering
      try {
        const response = await api.get('/api/hebergement/users');
        setUsers(response.data.data || []);
      } catch (err) {
        console.warn('Failed to load users:', err);
        setUsers([]);
      }
    };
    loadAllData();
  }, [loadReservations, loadClients, loadRooms]);

  useEffect(() => {
    if (refreshTrigger !== undefined) {
      loadReservations();
    }
  }, [loadReservations, refreshTrigger]);

  useEffect(() => {
    const unsubscribeRealtime = onRealtimeChange(({ module }) => {
      if (['bar', 'restaurant', 'hotel', 'global'].includes(module)) {
        void loadReservations();
      }
    });
    return unsubscribeRealtime;
  }, [loadReservations]);

  useEffect(() => {
    api.get('/api/hebergement/history/exclusions')
      .then((response) => setHiddenReservationIds(response.data?.data?.reservationIds || []))
      .catch((error) => console.error('Erreur chargement des ventes Hôtel masquées:', error));
  }, [refreshTrigger]);

  // Clear encaissedIds when payment is cancelled
  useEffect(() => {
    if (paymentCancelledTrigger !== undefined) {
      setEncaissedIds([]);
    }
  }, [paymentCancelledTrigger]);

  useEffect(() => {
    let isMounted = true;
    void Promise.all(reservations.map(async (reservation) => {
      try {
        const payments = await reservationService.getReservationPayments(reservation.id);
        return [Number(reservation.id), payments] as const;
      } catch {
        return [Number(reservation.id), []] as const;
      }
    })).then((entries) => {
      if (isMounted) setPaymentsByReservation(Object.fromEntries(entries));
    });
    return () => { isMounted = false; };
  }, [reservations, paymentCancelledTrigger]);

  const payHotelCredit = async () => {
    if (!creditPayment || payingCredit) return;
    setPayingCredit(true);
    setCreditError(null);
    try {
      await reservationService.payReservationCredit(
        creditPayment.reservationId,
        creditPayment.paymentId,
        {
          moyen_paiement: creditMethod as 'ESPECES' | 'TPE' | 'MVOLA' | 'ORANGE_MONEY' | 'CARTE' | 'VIREMENT',
          idempotency_key: `hotel-credit-pay-${creditPayment.reservationId}-${creditPayment.paymentId}-${Date.now()}`,
        }
      );
      setCreditPayment(null);
      await Promise.all([loadReservations(), loadRooms()]);
    } catch (error: any) {
      setCreditError(error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || 'Impossible de régler ce crédit.');
    } finally {
      setPayingCredit(false);
    }
  };

  useEffect(() => {
    let isMounted = true;

    const loadRoomServiceSpendByReservation = async () => {
      try {
        const totals: Record<number, { bar: number; restaurant: number }> = {};
        await Promise.all(reservations.map(async (reservation) => {
          try {
            const response = await api.get(`/api/hebergement/reservations/${reservation.id}/room-orders`);
            const orders = Array.isArray(response?.data?.data?.orders)
              ? response.data.data.orders
              : [];
            totals[Number(reservation.id)] = {
              bar: orders.filter((order: any) => order?.module === 'BAR').reduce((sum: number, order: any) => sum + (Number(order?.total) || 0), 0),
              restaurant: orders.filter((order: any) => order?.module === 'RESTAURANT').reduce((sum: number, order: any) => sum + (Number(order?.total) || 0), 0),
            };
          } catch {
            totals[Number(reservation.id)] = { bar: 0, restaurant: 0 };
          }
        }));

        if (isMounted) {
          setRoomSpendByReservation(totals);
        }
      } catch (error) {
        if (isMounted) {
          setRoomSpendByReservation({});
        }
      }
    };

    void loadRoomServiceSpendByReservation();

    return () => {
      isMounted = false;
    };
  }, [reservations]);

  // Enrichir les réservations
  useEffect(() => {
    if (reservations.length > 0 && clients.length > 0 && rooms.length > 0) {
      const enriched = reservations.map(res => ({
        ...res,
        client: clients.find(c => c.id === res.client_id),
        room: rooms.find(r => r.id === res.room_id)
      }));
      setEnrichedReservations(enriched);
    } else {
      setEnrichedReservations(reservations);
    }
  }, [reservations, clients, rooms]);

  // Filtrer
  const today = madagascarDate();
  const hasDateRange = Boolean(filterFromDate || filterToDate);
  const dateRangeIsInvalid = Boolean(filterFromDate && filterToDate && filterFromDate > filterToDate);
  const filteredReservations = enrichedReservations.filter(res => {
    if (view === 'history' && hiddenReservationIds.includes(Number(res.id))) return false;
    const searchLower = searchTerm.toLowerCase();
    const matchesSearch =
      res.client?.nom?.toLowerCase().includes(searchLower) ||
      res.client?.prenom?.toLowerCase().includes(searchLower) ||
      res.room?.numero?.includes(searchTerm);

    // Filter by tab (active vs history)
    const matchesTab = view === 'active'
      ? !['TERMINEE', 'ANNULEE', 'NO_SHOW'].includes(res.statut)
      : ['TERMINEE', 'ANNULEE', 'NO_SHOW'].includes(res.statut);

    const arrivalDate = String(res.date_arrivee || '').slice(0, 10);
    const departureDate = String(res.date_depart || '').slice(0, 10);
    const isWithinDateRange = (date: string) =>
      Boolean(date)
      && (!filterFromDate || date >= filterFromDate)
      && (!filterToDate || date <= filterToDate);
    const matchesSelectedDate = !hasDateRange || (
      !dateRangeIsInvalid && (
        selectedDateType === 'ARRIVAL'
          ? isWithinDateRange(arrivalDate)
          : selectedDateType === 'DEPARTURE'
            ? isWithinDateRange(departureDate)
            : Boolean(arrivalDate && departureDate)
              && (!filterToDate || arrivalDate <= filterToDate)
              && (!filterFromDate || departureDate >= filterFromDate)
      )
    );
    const matchesStayDate = view !== 'active'
      || stayDateFilter === 'ALL'
      || (arrivalDate <= today && departureDate >= today);

    // Filter by date range in history tab (for user search)
    let matchesHistoryDateRange = true;
    if (view === 'history') {
      if (historyFromDate) {
        matchesHistoryDateRange = matchesHistoryDateRange && new Date(res.date_arrivee) >= new Date(historyFromDate);
      }
      if (historyToDate) {
        matchesHistoryDateRange = matchesHistoryDateRange && new Date(res.date_depart) <= new Date(historyToDate);
      }
    }

    // Filter by user name in history tab
    let matchesUser = true;
    if (view === 'history' && userSearchTerm) {
      const userSearchLower = userSearchTerm.toLowerCase();
      const creatorName = `${res.created_by_prenom || ''} ${res.created_by_nom || ''}`.toLowerCase();
      const modifierName = `${res.modified_by_prenom || ''} ${res.modified_by_nom || ''}`.toLowerCase();
      matchesUser = creatorName.includes(userSearchLower) || modifierName.includes(userSearchLower);
    }
    let matchesPaymentMethod = true;
    if (view === 'history' && hotelPaymentMethod) {
      matchesPaymentMethod = (paymentsByReservation[Number(res.id)] || []).some((payment) =>
        (payment.details?.modes_paiement || []).some((mode) =>
          String(mode.moyen_paiement || '').trim().toUpperCase() === hotelPaymentMethod
        )
      );
    }

    return matchesSearch && matchesTab && matchesSelectedDate && matchesStayDate && matchesHistoryDateRange && matchesUser && matchesPaymentMethod;
  });
  const filteredReservationsTotal = filteredReservations.reduce(
    (total, reservation) => total + (Number(reservation.montant_total) || 0),
    0
  );

  const isLoading = reservationsLoading || clientsLoading || roomsLoading;

  // Ticket 80 mm de la réservation (prestations + historique des paiements)
  const handlePrintTicket = async (res: Reservation) => {
    try {
      const [payments, roomOrdersResponse] = await Promise.all([
        reservationService.getReservationPayments(res.id),
        api.get(`/api/hebergement/reservations/${res.id}/room-orders`),
      ]);
      const roomOrders = roomOrdersResponse?.data?.data?.orders;
      if (!Array.isArray(roomOrders)) throw new Error('Les commandes de chambre sont indisponibles.');
      printReservationTicket(receiptDataFromReservation(res, payments, roomOrders));
    } catch (error: any) {
      toast.error(
        error?.response?.data?.message
        || error?.response?.data?.error?.message
        || error?.message
        || "Impossible de préparer le ticket d'impression"
      );
    }
  };

  const handleSortir = async (res: Reservation) => {
    try {
      const stays = await reservationService.getStays({ reservation_id: res.id });
      const activeStay = stays.find((stay) => !stay.checkout_at) || stays[0];
      if (!activeStay) throw new Error('Aucun séjour actif pour cette réservation.');
      await reservationService.checkOut(activeStay.id);
      await Promise.all([loadReservations(), loadRooms()]);
      toast.success('Sortie enregistrée. La chambre est maintenant disponible.');
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || 'Impossible d’enregistrer la sortie.');
    }
  };

  const getStatusBadge = (statut: string) => {
    const colors: Record<string, string> = {
      CONFIRMEE: 'bg-emerald-500/20 text-emerald-400',
      EN_COURS: 'bg-blue-500/20 text-blue-400',
      TERMINEE: 'bg-gray-500/20 text-gray-400',
      ANNULEE: 'bg-red-500/20 text-red-400',
      NO_SHOW: 'bg-orange-500/20 text-orange-400'
    };
    const labels: Record<string, string> = {
      CONFIRMEE: 'Confirmée',
      EN_COURS: 'En cours',
      TERMINEE: 'Terminée',
      ANNULEE: 'Annulée',
      NO_SHOW: 'No Show'
    };
    return (
      <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${colors[statut] || colors.CONFIRMEE}`}>
        {labels[statut] || statut}
      </span>
    );
  };

  // Gestion des actions
  const handleCancel = async (reservation: Reservation) => {
    if (window.confirm(`Annuler la réservation de ${reservation.client?.prenom} ${reservation.client?.nom} ?`)) {
      try {
        setIsProcessing(true);
        await cancelReservation(reservation.id);
        toast.success('Réservation annulée');
        await loadReservations();
      } catch (error: any) {
        toast.error(error.response?.data?.message || 'Erreur');
      } finally {
        setIsProcessing(false);
      }
    }
  };

  const handleNoShow = async (reservation: Reservation) => {
    if (window.confirm(`Marquer comme No Show la réservation de ${reservation.client?.prenom} ${reservation.client?.nom} ?`)) {
      try {
        setIsProcessing(true);
        await reservationService.updateReservationStatus(reservation.id, 'NO_SHOW');
        toast.success('Réservation marquée comme No Show');
        await loadReservations();
      } catch (error: any) {
        toast.error(error.response?.data?.message || 'Erreur');
      } finally {
        setIsProcessing(false);
      }
    }
  };

  const handleDeleteClick = (reservation: Reservation) => {
    setReservationToDelete(reservation);
    setHideReservationFromHistory(view === 'history');
    setIsDeleteModalOpen(true);
  };

  const handleValidateDiscount = async (reservation: Reservation) => {
    try {
      await reservationService.validateDiscount(reservation.id);
      toast.success('Remise validée par la direction');
      await loadReservations();
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Impossible de valider la remise');
    }
  };

  const handleConfirmDelete = async () => {
    if (!reservationToDelete) return;
    try {
      setIsProcessing(true);
      if (hideReservationFromHistory) {
        await api.delete(`/api/hebergement/history/RESERVATION/${reservationToDelete.id}`);
        setHiddenReservationIds((ids) => [...ids, Number(reservationToDelete.id)]);
        toast.success('Vente masquée de l’historique et de la caisse');
      } else {
        await deleteReservation(reservationToDelete.id);
        toast.success('Réservation supprimée');
      }
      setIsDeleteModalOpen(false);
      setReservationToDelete(null);
      setHideReservationFromHistory(false);
      await loadReservations();
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Erreur');
    } finally {
      setIsProcessing(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader size={32} className="animate-spin text-accent" />
        <span className="ml-3 text-gray-400 text-sm">Chargement...</span>
      </div>
    );
  }

  if (reservationsError) {
    return (
      <div className="text-center py-12">
        <AlertCircle size={40} className="mx-auto text-red-400 mb-3" />
        <p className="text-red-400">{reservationsError}</p>
        <button type="button" onClick={() => loadReservations()} className="mt-3 text-accent hover:underline text-sm">
          Réessayer
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Stats compactes */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="bg-gray-900/50 border border-gray-700 rounded-lg p-2.5 sm:p-3 text-center">
            <p className="text-gray-500 text-xs">Total</p>
            <p className="text-white font-bold text-lg">{stats.total || 0}</p>
          </div>
          <div className="bg-emerald-900/20 border border-emerald-800/30 rounded-lg p-2.5 sm:p-3 text-center">
            <p className="text-gray-500 text-xs">Confirmées</p>
            <p className="text-emerald-400 font-bold text-lg">{stats.confirmees || 0}</p>
          </div>
          <div className="bg-blue-900/20 border border-blue-800/30 rounded-lg p-2.5 sm:p-3 text-center">
            <p className="text-gray-500 text-xs">En cours</p>
            <p className="text-blue-400 font-bold text-lg">{stats.en_cours || 0}</p>
          </div>
          <div className="bg-red-900/20 border border-red-800/30 rounded-lg p-2.5 sm:p-3 text-center">
            <p className="text-gray-500 text-xs">Annulées</p>
            <p className="text-red-400 font-bold text-lg">{stats.annulees || 0}</p>
          </div>
        </div>
      )}

      {/* Filtres */}
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex w-full sm:min-w-[200px] sm:flex-1 flex-col gap-1 text-[10px] leading-none text-gray-400">
          <span>Recherche</span>
          <input
            type="text"
            placeholder="Rechercher..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white text-sm placeholder-gray-500 focus:outline-none focus:border-accent"
          />
        </label>
        <label className="flex min-w-0 flex-1 sm:flex-none flex-col gap-1 text-[10px] leading-none text-gray-400">
          <span>Du</span>
          <input
            type="date"
            value={filterFromDate}
            onChange={(e) => setFilterFromDate(e.target.value)}
            max={filterToDate || undefined}
            className="w-full min-w-0 px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white text-sm focus:outline-none focus:border-accent"
          />
        </label>
        <label className="flex min-w-0 flex-1 sm:flex-none flex-col gap-1 text-[10px] leading-none text-gray-400">
          <span>Au</span>
          <input
            type="date"
            value={filterToDate}
            onChange={(e) => setFilterToDate(e.target.value)}
            min={filterFromDate || undefined}
            className="w-full min-w-0 px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white text-sm focus:outline-none focus:border-accent"
          />
        </label>
        <label className="flex w-full sm:w-auto flex-col gap-1 text-[10px] leading-none text-gray-400">
          <span>Date utilisée</span>
          <select
            aria-label="Date utilisée pour le filtre"
            value={selectedDateType}
            onChange={(e) => setSelectedDateType(e.target.value as 'TOUS' | 'ARRIVAL' | 'DEPARTURE')}
            className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white text-sm focus:outline-none focus:border-accent"
          >
            <option value="ARRIVAL">Arrivée</option>
            <option value="DEPARTURE">Départ</option>
            <option value="TOUS">Séjour</option>
          </select>
        </label>
        {view === 'active' && (
          <label className="flex w-full sm:w-auto flex-col gap-1 text-[10px] leading-none text-gray-400">
            <span>Période de séjour</span>
            <select
              aria-label="Période de séjour à afficher"
              title="Filtrer par période de séjour"
              value={stayDateFilter}
              onChange={(e) => setStayDateFilter(e.target.value as 'ALL' | 'TODAY')}
              className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white text-sm focus:outline-none focus:border-accent"
            >
              <option value="ALL">Toutes les dates</option>
              <option value="TODAY">Aujourd’hui</option>
            </select>
          </label>
        )}
        <button
          type="button"
          onClick={() => Promise.all([loadReservations(), loadClients(), loadRooms()])}
          className="px-3 py-2 bg-accent text-black rounded-lg text-sm hover:bg-accent-2 transition"
        >
          🔄
        </button>
      </div>
      {dateRangeIsInvalid && (
        <p role="alert" className="text-sm text-red-400">La date de début doit être antérieure ou égale à la date de fin.</p>
      )}

      {/* History date filters */}
      {view === 'history' && (
        <div className="flex gap-2 flex-wrap">
          <input
            type="text"
            list="users-list"
            placeholder="Rechercher par utilisateur..."
            value={userSearchTerm}
            onChange={(e) => setUserSearchTerm(e.target.value)}
            className="w-full sm:w-auto px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white text-sm focus:outline-none focus:border-accent"
          />
          <datalist id="users-list">
            {users.map(user => (
              <option key={user.id_admin} value={`${user.prenom} ${user.nom}`}>
                {user.prenom} {user.nom} ({user.role})
              </option>
            ))}
          </datalist>
          <input
            type="date"
            value={historyFromDate}
            onChange={(e) => setHistoryFromDate(e.target.value)}
            className="min-w-0 flex-1 sm:flex-none px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white text-sm focus:outline-none focus:border-accent"
            placeholder="Du"
          />
          <input
            type="date"
            value={historyToDate}
            onChange={(e) => setHistoryToDate(e.target.value)}
            className="min-w-0 flex-1 sm:flex-none px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white text-sm focus:outline-none focus:border-accent"
            placeholder="Au"
          />
          <select
            value={hotelPaymentMethod}
            onChange={(event) => setHotelPaymentMethod(event.target.value)}
            className="w-full sm:w-auto px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white text-sm"
            aria-label="Filtrer par mode de paiement"
          >
            <option value="">Tous les modes</option>
            <option value="ESPECES">Espèces</option>
            <option value="CREDIT">Crédit</option>
            <option value="TPE">TPE</option>
            <option value="MVOLA">Mvola</option>
            <option value="ORANGE_MONEY">Orange Money</option>
            <option value="CARTE">Carte bancaire</option>
            <option value="VIREMENT">Virement</option>
            <option value="GRATUIT">Gratuit</option>
          </select>
        </div>
      )}

      {/* Liste */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-700 bg-gray-900/60 px-3 py-2">
          <span className="text-xs text-gray-400">
            {filteredReservations.length} réservation{filteredReservations.length > 1 ? 's' : ''}
          </span>
          {view === 'history' && (
            <span className="text-sm font-semibold text-accent">
              Valeur totale listée : {formatCurrency(filteredReservationsTotal)}
            </span>
          )}
        </div>

        {filteredReservations.length === 0 ? (
          <div className="text-center py-8 text-gray-500 text-sm">
            <Calendar size={32} className="mx-auto text-gray-600 mb-2" />
            Aucune réservation
          </div>
        ) : (
          filteredReservations.map((res) => (
            <div
              key={res.id}
              className={`bg-gray-900 border rounded-lg overflow-hidden transition-all
                ${res.statut === 'ANNULEE' ? 'border-red-800/30' : 'border-gray-700'}`}
            >
              {/* Ligne principale */}
              <div className="p-3">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                  {/* Info client */}
                  <div className="flex items-start gap-2 flex-1 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-accent/20 flex items-center justify-center text-accent font-bold text-xs flex-shrink-0">
                      {res.client?.prenom?.[0] || '?'}{res.client?.nom?.[0] || '?'}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-white font-medium text-sm break-words">
                          {res.client?.prenom} {res.client?.nom || 'Inconnu'}
                        </span>
                        {getStatusBadge(res.statut)}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-400">
                        <span className="flex items-center gap-0.5">
                          <DoorOpen size={12} />
                          {res.room?.numero || 'N/A'}
                        </span>
                        <span>{formatDate(res.date_arrivee)} → {formatDate(res.date_depart)}</span>
                        <span className={res.type_reservation === 'BOOKING' ? 'text-blue-400' : 'text-gray-500'}>
                          {res.type_reservation === 'BOOKING' ? 'Booking' : 'Sur place'}
                        </span>
                        {res.laundry_included && (
                          <span className="text-purple-400">Blanchisserie {formatCurrency(res.laundry_price || 0)}</span>
                        )}
                                        <span className={res.pdj_inclus ? 'text-emerald-400' : 'text-gray-500'}>
                          {res.pdj_inclus ? 'PDJ inclus' : 'PDJ non inclus'}
                        </span>
                        {(() => {
                          const roomSpend = roomSpendByReservation[res.id];
                          return (
                            <>
                              {Number(roomSpend?.bar || 0) > 0 && <span className="text-amber-300">Bar {formatCurrency(roomSpend?.bar)}</span>}
                              {Number(roomSpend?.restaurant || 0) > 0 && <span className="text-orange-300">Restaurant {formatCurrency(roomSpend?.restaurant)}</span>}
                            </>
                          );
                        })()}
                        {res.moyen_paiement && res.statut === 'TERMINEE' && (
                          <span className="text-sky-300">Paiement : {res.moyen_paiement.replace('_', ' ')}</span>
                        )}
                        <span className="text-accent font-medium">{formatCurrency(res.montant_total || 0)}</span>
                        {Number(res.montant_encaisse || 0) > 0 && <span className="text-emerald-300">Encaissé {formatCurrency(res.montant_encaisse || 0)}</span>}
                        {Number(res.montant_gratuit || 0) > 0 && <span className="text-violet-300">Gratuit {formatCurrency(res.montant_gratuit || 0)}</span>}
                        {Number(res.montant_credit || 0) > 0 && <span className="text-orange-300">Crédit {formatCurrency(res.montant_credit || 0)}</span>}
                        {(() => {
                          const paid = Number(res.montant_paye || 0);
                          const due = Number(res.montant_total || 0) - paid;
                          if (paid <= 0 && due <= 0) return null;
                          const statusLabels: Record<string, string> = {
                            IMPAYE: 'Impayé', PARTIELLEMENT_PAYE: 'Partiellement payé', PAYE: 'Payé', CREDIT: 'Crédit', GRATUIT: 'Gratuit',
                          };
                          return <span className={due > 0 ? 'text-orange-300 font-medium' : 'text-emerald-400'}>
                            {statusLabels[res.statut_paiement || ''] || (due > 0 ? 'Solde restant' : 'Payé')} · Couvert {formatCurrency(paid)} · Reste {formatCurrency(Math.max(0, due))}
                          </span>;
                        })()}
                        {Number(res.remise_pourcentage || 0) > 0 && (
                          <span className={res.remise_validee_par ? 'text-emerald-400' : 'text-orange-400'}>
                            Remise {res.remise_pourcentage}% {res.remise_validee_par ? 'validée' : 'à valider'}
                          </span>
                        )}
                        {/* User tracking information */}
                        {view === 'history' && (
                          <>
                            {res.created_by_nom && (
                              <span className="text-green-400">
                                Créé par: {res.created_by_prenom} {res.created_by_nom}
                              </span>
                            )}
                            {res.modified_by_nom && res.modified_by_nom !== res.created_by_nom && (
                              <span className="text-yellow-400">
                                Modifié par: {res.modified_by_prenom} {res.modified_by_nom}
                              </span>
                            )}
                            {res.created_at && (
                              <span className="text-gray-500">
                                {formatDateTime(res.created_at)}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex w-full sm:w-auto flex-wrap items-center gap-1 border-t border-gray-800 pt-2 sm:border-0 sm:pt-0 sm:flex-shrink-0">
                    {isDirection && Number(res.remise_pourcentage || 0) > 0 && !res.remise_validee_par && (
                      <button type="button" onClick={() => handleValidateDiscount(res)} className="px-2 py-1 text-xs rounded bg-orange-500/20 text-orange-300">
                        Valider remise
                      </button>
                    )}
                    {/* Bouton Check-in - Only show for confirmed reservations */}
                    {onCheckIn && res.statut === 'CONFIRMEE' && (
                      <button
                        type="button"
                        onClick={() => onCheckIn(res)}
                        className="flex items-center gap-1.5 px-2.5 py-1 bg-blue-600/20 hover:bg-blue-600/30 text-blue-400 border border-blue-500/30 text-xs rounded-lg transition-colors font-medium mr-1"
                        title="Check-in du client"
                      >
                        <UserCheck size={12} />
                        <span className="hidden sm:inline">Check-in</span>
                      </button>
                    )}
                    {/* Bouton Encaisser dynamique - Only show after check-in */}
                    {(() => {
                      const roomSpend = roomSpendByReservation[res.id];
                      const hasRoomOrders = Number(roomSpend?.bar || 0) > 0 || Number(roomSpend?.restaurant || 0) > 0;
                      const isFreeReservation = res.type_reservation === 'GRATUIT' || Number(res.montant_total || 0) <= 0;
                      if (!hasRoomOrders && isFreeReservation && (res.statut === 'CHECKED_IN' || res.statut === 'EN_COURS')) {
                        return (
                          <button
                            type="button"
                            onClick={() => void handleSortir(res)}
                            className="flex items-center gap-1.5 px-2.5 py-1 bg-sky-600/20 hover:bg-sky-600/30 text-sky-400 border border-sky-500/30 text-xs rounded-lg transition-colors font-medium mr-1"
                            title="Faire sortir le client et libérer la chambre"
                          >
                            <DoorOpen size={12} />
                            <span className="hidden sm:inline">Sortir</span>
                          </button>
                        );
                      }
                      return onEncaisser && (res.statut === 'CHECKED_IN' || res.statut === 'EN_COURS') && !encaissedIds.includes(res.id) ? (
                      <button
                        type="button"
                        onClick={() => onEncaisser(res)}
                        className="flex items-center gap-1.5 px-2.5 py-1 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/30 text-xs rounded-lg transition-colors font-medium mr-1"
                        title="Encaisser cette réservation"
                      >
                        <CreditCard size={12} />
                        <span className="hidden sm:inline">Encaisser</span>
                      </button>
                      ) : null;
                    })()}
                    {/* Réservation déjà payée avec rectification (blanchisserie, transfert...) */}
                    {view === 'active' && onEncaisser && res.statut === 'TERMINEE' && Number(res.montant_paye || 0) > 0 && Number(res.montant_total || 0) - Number(res.montant_paye || 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => onEncaisser(res)}
                        className="flex items-center gap-1.5 px-2.5 py-1 bg-orange-600/20 hover:bg-orange-600/30 text-orange-300 border border-orange-500/30 text-xs rounded-lg transition-colors font-medium mr-1"
                        title="Encaisser la rectification"
                      >
                        <CreditCard size={12} />
                        <span className="hidden sm:inline">Encaisser rectification</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handlePrintTicket(res)}
                      className="p-1.5 hover:bg-gray-800 rounded"
                      title="Imprimer le ticket (80 mm)"
                    >
                      <Printer size={14} className="text-gray-400" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedId(expandedId === res.id ? null : res.id)}
                      className="p-1.5 hover:bg-gray-800 rounded"
                    >
                      {expandedId === res.id ?
                        <ChevronUp size={14} className="text-gray-400" /> :
                        <ChevronDown size={14} className="text-gray-400" />
                      }
                    </button>
                    {onEdit && (
                      <button type="button" onClick={() => onEdit(res)} className="p-1.5 hover:bg-gray-800 rounded">
                        <Edit size={14} className="text-gray-400" />
                      </button>
                    )}
                    {res.statut !== 'ANNULEE' && res.statut !== 'TERMINEE' && (
                      <button type="button" onClick={() => handleCancel(res)} className="p-1.5 hover:bg-red-500/10 rounded">
                        <X size={14} className="text-red-400" />
                      </button>
                    )}
                    {res.statut === 'CONFIRMEE' && (
                      <button type="button" onClick={() => handleNoShow(res)} className="p-1.5 hover:bg-orange-500/10 rounded" title="Marquer comme No Show">
                        <User size={14} className="text-orange-400" />
                      </button>
                    )}
                    {view === 'history' ? (isAdminUser && !hiddenReservationIds.includes(Number(res.id)) && (
                      <button type="button" onClick={() => handleDeleteClick(res)} className="p-1.5 hover:bg-red-500/10 rounded" title="Masquer la vente liée">
                        <Trash2 size={14} className="text-gray-500 hover:text-red-400" />
                      </button>
                    )) : (
                      <button type="button" onClick={() => handleDeleteClick(res)} className="p-1.5 hover:bg-red-500/10 rounded">
                        <Trash2 size={14} className="text-gray-500 hover:text-red-400" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Détails étendus */}
                {expandedId === res.id && (
                  <div className="mt-2 border-t border-gray-800 pt-2 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <p className="text-gray-500">Client</p>
                        <p className="text-gray-300">{res.client?.prenom} {res.client?.nom}</p>
                        {res.client?.telephone && <p className="flex items-center gap-1 text-gray-400"><Phone size={12} /> {res.client.telephone}</p>}
                        {res.client?.email && <p className="flex items-center gap-1 truncate text-gray-400"><Mail size={12} /> {res.client.email}</p>}
                      </div>
                      <div>
                        <p className="text-gray-500">Chambre</p>
                        <p className="text-gray-300">N° {res.room?.numero || 'N/A'}</p>
                        <p className="text-gray-400">{res.room?.room_type?.nom || 'Standard'}</p>
                        <p className="text-gray-400">{res.room?.capacite || 0} pers.</p>
                      </div>
                    </div>
                    <div className="mt-3 border-t border-gray-800 pt-2">
                      {expandedRoomOrders.length > 0 && (
                        <div className="mb-3 space-y-2">
                          <p className="mb-1 font-semibold text-gray-300">Détail Bar & Restaurant</p>
                          {expandedRoomOrders.map((order) => (
                            <details key={`${order.module}-${order.id}`} className="rounded-lg border border-gray-800 bg-gray-900/40 p-2.5">
                              <summary className="cursor-pointer text-gray-300">
                                {order.module === 'BAR' ? 'Bar' : 'Restaurant'} · Commande #{order.id}
                                <strong className="float-right text-amber-300">{formatCurrency(order.total)}</strong>
                              </summary>
                              <div className="mt-2 space-y-1 text-gray-400">
                                {order.items.map((item, index) => (
                                  <div key={`${order.id}-${index}`} className="flex justify-between gap-2">
                                    <span>{item.quantity} × {item.name}</span>
                                    <span>{formatCurrency(item.total)}</span>
                                  </div>
                                ))}
                              </div>
                            </details>
                          ))}
                        </div>
                      )}
                      <p className="mb-2 font-semibold text-gray-300">Historique des encaissements</p>
                      {paymentsLoading ? <p className="text-gray-500">Chargement…</p> : expandedPayments.length === 0 ? (
                        <p className="text-gray-500">Aucun encaissement enregistré.</p>
                      ) : (
                        <div className="space-y-2">
                          {expandedPayments.map((payment, index) => {
                            const modes = payment.details?.modes_paiement;
                            return (
                              <div key={payment.id} className="rounded-lg bg-gray-900/60 p-2.5">
                                <div className="flex flex-wrap justify-between gap-2 text-gray-300">
                                  <strong>Encaissement {index + 1} · {formatDateTime(payment.created_at)}</strong>
                                  <strong>{formatCurrency(payment.montant)}</strong>
                                </div>
                                <div className="mt-1 space-y-0.5 text-gray-400">
                                  {modes?.length ? modes.map((mode, modeIndex) => (
                                    <div key={`${payment.id}-${modeIndex}`} className="flex justify-between">
                                      <span>{mode.moyen_paiement.replace('_', ' ')}</span><span>{formatCurrency(mode.montant)}</span>
                                    </div>
                                  )) : <div>{payment.moyen_paiement || 'Mode historique'} · {formatCurrency(payment.montant)}</div>}
                                  {modes?.some((mode) => String(mode.moyen_paiement).toUpperCase() === 'CREDIT') && (
                                    <div className="mt-1 space-y-1 border-t border-gray-800 pt-1">
                                      {modes.filter((mode) => String(mode.moyen_paiement).toUpperCase() === 'CREDIT').map((mode, creditIndex) => (
                                        <div key={`${payment.id}-credit-${creditIndex}`} className="flex flex-wrap items-center justify-between gap-2">
                                          <span className="text-orange-300">Crédit · {mode.credit_person || 'Personne non renseignée'} · {formatCurrency(mode.montant)}</span>
                                          {view === 'history' && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setCreditError(null);
                                                setCreditMethod('ESPECES');
                                                setCreditPayment({
                                                  reservationId: res.id,
                                                  paymentId: payment.id,
                                                  person: mode.credit_person || '',
                                                  amount: Number(mode.montant) || 0,
                                                });
                                              }}
                                              className="rounded-lg border border-orange-400/40 px-2 py-1 text-[11px] font-semibold text-orange-300 hover:bg-orange-400/10"
                                            >
                                              Payer
                                            </button>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                  <div className="flex flex-wrap justify-between gap-2 border-t border-gray-800 pt-1">
                                    <span>Reçu {formatCurrency(payment.montant_encaisse ?? payment.montant)}</span>
                                    {Number(payment.montant_credit || 0) > 0 && <span>Crédit {formatCurrency(payment.montant_credit || 0)}</span>}
                                    {Number(payment.montant_gratuit || 0) > 0 && <span>Gratuit {formatCurrency(payment.montant_gratuit || 0)}</span>}
                                  </div>
                                  <div>Effectué par {`${payment.created_by_prenom || ''} ${payment.created_by_nom || ''}`.trim() || 'Utilisateur inconnu'}</div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      <Modal
        isOpen={creditPayment !== null}
        onClose={() => { if (!payingCredit) setCreditPayment(null); }}
        title="Régler le crédit Hôtel"
        size="sm"
      >
        {creditPayment && (
          <div className="space-y-4">
            <p className="text-sm text-secondary">
              {creditPayment.person || 'Personne non renseignée'} · <strong className="text-accent">{formatCurrency(creditPayment.amount)}</strong>
            </p>
            <label className="block text-sm text-secondary">
              <span className="mb-1 block font-semibold">Mode de paiement</span>
              <select
                value={creditMethod}
                onChange={(event) => setCreditMethod(event.target.value)}
                className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-primary"
              >
                <option value="ESPECES">Espèces</option>
                <option value="TPE">TPE</option>
                <option value="MVOLA">Mvola</option>
                <option value="ORANGE_MONEY">Orange Money</option>
                <option value="CARTE">Carte bancaire</option>
                <option value="VIREMENT">Virement</option>
              </select>
            </label>
            {creditError && <p className="text-sm text-red-400">{creditError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" disabled={payingCredit} onClick={() => setCreditPayment(null)}>Annuler</Button>
              <Button type="button" disabled={payingCredit} onClick={() => void payHotelCredit()}>
                {payingCredit ? 'Paiement...' : 'Confirmer le paiement'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal de suppression */}
      {isDeleteModalOpen && reservationToDelete && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
          <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 max-w-sm w-full">
            <div className="text-center">
              <AlertCircle size={32} className="mx-auto text-red-400 mb-3" />
              <h3 className="text-white font-bold mb-2">Confirmer la suppression</h3>
              <p className="text-gray-400 text-sm">
                {hideReservationFromHistory ? 'Masquer la vente liée à la réservation de' : 'Supprimer la réservation de'} <br />
                <strong className="text-white">
                  {reservationToDelete.client?.prenom} {reservationToDelete.client?.nom}
                </strong>
              </p>
              <div className="flex gap-3 mt-4">
                <button
                  type="button"
                  onClick={() => setIsDeleteModalOpen(false)}
                  className="flex-1 px-4 py-2 border border-gray-700 rounded-lg text-gray-300 hover:bg-gray-800 transition text-sm"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="flex-1 px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition text-sm flex items-center justify-center gap-2"
                  disabled={isProcessing}
                >
                  {isProcessing ? <Loader size={16} className="animate-spin" /> : hideReservationFromHistory ? 'Masquer' : 'Supprimer'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
