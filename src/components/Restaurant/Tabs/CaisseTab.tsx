import React, { useEffect, useState } from 'react';
import { CaisseManager } from '../../StockManager';
import { RestaurantPaymentModal, type RestaurantPaymentAllocation } from '../Modals/RestaurantPaymentModal';
import { Button, Modal, Select } from '../../UI';
import { formatCurrency } from '../../../utils/data';
import { getRestaurantTableLabel, isVipRestaurantTable } from '../../../utils/restaurantTables';
import * as restaurantService from '../../../services/restaurantService';
import AuthService from '../../../services/authService';
import { isAdmin, isCashier, isManager } from '../../../utils/permissions';
import type { RestaurantHistoryPayment } from '../../../types/restaurant';

interface CaisseTabProps {
  orders?: any[];
  onPayment?: (orderId: number, payments: RestaurantPaymentAllocation[], discountPercent?: number) => void | Promise<void>;
  onUpdateOrderStatus?: (orderId: number, status: 'EN_COURS') => Promise<void> | void;
  onCloseAllOrders?: (orderIds: number[]) => Promise<void> | void;
  onRefresh?: () => Promise<void> | void;
  onInvoice?: (orderId: number) => void;
}
   



export const CaisseTab: React.FC<CaisseTabProps> = ({ orders = [], onPayment, onUpdateOrderStatus, onCloseAllOrders, onRefresh, onInvoice }) => {
  const [paymentOrderId, setPaymentOrderId] = useState<number | null>(null);
  const [correctionOrderId, setCorrectionOrderId] = useState<number | null>(null);
  const [orderPayments, setOrderPayments] = useState<RestaurantHistoryPayment[]>([]);
  const [selectedPaymentId, setSelectedPaymentId] = useState<number | null>(null);
  const [correctionMethod, setCorrectionMethod] = useState('ESPECES');
  const [correctionCreditPerson, setCorrectionCreditPerson] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [isLoadingPayments, setIsLoadingPayments] = useState(false);
  const [isCorrecting, setIsCorrecting] = useState(false);
  const [hiddenOrderIds, setHiddenOrderIds] = useState<number[]>([]);
  const currentUser = AuthService.getCurrentUser();
  const canDeleteSales = isAdmin(currentUser) || isManager(currentUser);
  const canCorrectPayments = isAdmin(currentUser) || isCashier(currentUser);

  const openPaymentCorrection = async (orderId: number) => {
    setIsLoadingPayments(true);
    setCorrectionError(null);
    setOrderPayments([]);
    setSelectedPaymentId(null);
    try {
      const order = orders.find((item) => Number(item.id) === orderId);
      const start = order?.created_at ? new Date(order.created_at) : new Date();
      const dateFrom = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
      const now = new Date();
      const dateTo = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const response = await restaurantService.getHistoryTotal(dateFrom, dateTo);
      if (!response.success) throw new Error(response.message || 'Impossible de charger les paiements.');
      const editable = (response.data?.paid_orders || []).filter((payment) => Number(payment.order_id) === orderId && payment.can_correct);
      if (!editable.length) throw new Error('Aucun paiement actif ne peut être modifié pour cette commande.');
      setOrderPayments(editable);
      setSelectedPaymentId(editable[0].payment_id);
      setCorrectionMethod(editable[0].moyen_paiement || 'ESPECES');
      setCorrectionCreditPerson('');
      setCorrectionReason('');
      setCorrectionOrderId(orderId);
    } catch (loadError) {
      setCorrectionError(loadError instanceof Error ? loadError.message : 'Impossible de charger les paiements.');
      setCorrectionOrderId(orderId);
    } finally {
      setIsLoadingPayments(false);
    }
  };

  const selectedPayment = orderPayments.find((payment) => payment.payment_id === selectedPaymentId) || null;
  const submitPaymentCorrection = async () => {
    if (!selectedPayment || !correctionReason.trim()) return;
    setIsCorrecting(true);
    setCorrectionError(null);
    try {
      const response = await restaurantService.correctPayment(selectedPayment.payment_id, {
        moyen_paiement: correctionMethod,
        motif: correctionReason,
        credit_person: correctionCreditPerson,
      });
      if (!response.success) throw new Error(response.message || 'La correction n’a pas été confirmée.');
      setCorrectionOrderId(null);
      await onRefresh?.();
    } catch (error: any) {
      setCorrectionError(error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || 'La correction n’a pas pu être enregistrée.');
    } finally {
      setIsCorrecting(false);
    }
  };

  useEffect(() => {
    void restaurantService.getHiddenRestaurantOrderIds().then(setHiddenOrderIds).catch((error) => {
      console.error('Erreur chargement des suppressions de caisse Restaurant:', error);
    });
  }, [orders]);

  const hideOrder = async (orderId: number) => {
    await restaurantService.hideRestaurantOrder(orderId);
    setHiddenOrderIds((current) => current.includes(orderId) ? current : [...current, orderId]);
  };
  const paymentOrder = orders.find((order) => Number(order.id) === paymentOrderId) || null;
  const getOrderClientName = (order: any) => {
    if (['POKER GRATUIT', 'POCKER GRATUIT', 'GRATUIT POCKER', 'POKER', 'POCKER'].includes(String(order.location_type || '').trim().toUpperCase())) {
      return 'Poker gratuit';
    }
    const clientName = [order.client_prenom, order.client_nom].filter(Boolean).join(' ').trim();
    const nestedClientName = order.client?.prenom || order.client?.nom
      ? [order.client.prenom, order.client.nom].filter(Boolean).join(' ').trim()
      : '';
    const creatorName = [order.creator_prenom, order.creator_nom].filter(Boolean).join(' ').trim();
    const names = [clientName, nestedClientName, order.special_person_name?.trim(), creatorName];
    return names.find((name) =>
      name && name.toLocaleLowerCase('fr-FR') !== 'client anonyme'
    ) || 'Client anonyme';
  };
  const getOrderCreatorName = (order: any) => {
    const creatorName = [order.creator_prenom, order.creator_nom].filter(Boolean).join(' ').trim();
    return creatorName || 'Non renseigné';
  };
  const getOrderTableLabel = (order: any) => {
    const tableNumber = order.table?.numero || order.table_numero;
    if (tableNumber) {
      const label = getRestaurantTableLabel(tableNumber);
      return isVipRestaurantTable(tableNumber) ? `${label} · VIP` : label;
    }
    return order.location_type || order.table_id || '—';
  };
  const getOrderTotal = (order: any) => {
    const itemTotal = (order.items || []).reduce((sum: number, item: any) => (
      sum + Number(item.prix_unitaire || item.prix || 0) * Number(item.quantite || 0)
    ), 0);
    return itemTotal > 0 ? itemTotal : Number(order.montant_total || order.total || 0);
  };

  const allOrders = orders.filter((order) => order.statut !== 'ANNULEE' && !hiddenOrderIds.includes(Number(order.id))).map((order) => ({
    id: Number(order.id),
    client: getOrderClientName(order),
    creator: getOrderCreatorName(order),
    table: getOrderTableLabel(order),
    total: getOrderTotal(order),
    statut: order.statut,
    observation: order.location_type,
    location_type: order.location_type,
    hotel_reservation_id: order.hotel_reservation_id,
    room_id: order.room_id,
    created_by: order.created_by,
    created_at: order.paid_at || order.created_at,
    moyen_paiement: order.moyen_paiement,
    payments: order.payments,
    items: (order.items || []).map((item: any) => ({
      nom: item.product_nom || item.product?.nom || `Article #${item.product_id}`,
      quantite: item.quantite,
      prix: item.prix_unitaire || item.prix || 0,
      categorie: 'Restaurant',
      cuisson: item.cuisson,
    })),
  }));

  const hiddenPaidOrderIds = orders
    .filter((order) =>
      hiddenOrderIds.includes(Number(order.id))
      && ['PAYE', 'PAYEE'].includes(String(order.statut || '').trim().toUpperCase())
    )
    .map((order) => Number(order.id));

  return (
    <div className="w-full">
      <CaisseManager
        module="restaurant"
        categories={['Ventes Restaurant', 'Stock', 'Personnel', 'Autre']}
        title="Caisse Restaurant"
        gradient="from-accent to-accent-2"
        allOrders={allOrders}
        onHideOrder={canDeleteSales ? hideOrder : undefined}
        onCorrectOrderPayment={canCorrectPayments ? openPaymentCorrection : undefined}
        pendingOrders={orders.filter((order) =>
          ['EN_ATTENTE', 'EN_COURS', 'PRETE', 'SERVIE'].includes(String(order.statut || '').toUpperCase())
          && !hiddenOrderIds.includes(Number(order.id))
          && String(order.location_type || '').trim().toUpperCase() !== 'CHAMBRE'
          && !Number(order.hotel_reservation_id)
          && !Number(order.room_id)
        ).map((order) => ({
          id: Number(order.id),
          statut: order.statut,
          client: getOrderClientName(order),
          creator: getOrderCreatorName(order),
          table: getOrderTableLabel(order),
          total: Number(order.solde_restant ?? getOrderTotal(order)),
          created_at: order.created_at,
          location_type: order.location_type,
          special_person_name: order.special_person_name,
          hotel_reservation_id: order.hotel_reservation_id,
          room_id: order.room_id,
          nombre_personnes: order.nombre_personnes,
          moyen_paiement: order.moyen_paiement,
          items: (order.items || []).map((item: any) => ({
            id: Number(item.id),
            nom: item.product_nom || item.product?.nom || `Article #${item.product_id}`,
            quantite: Number(item.quantite),
            prix_unitaire: Number(item.prix_unitaire || 0),
            cuisson: item.cuisson,
            envoyer_en_cuisine: item.envoyer_en_cuisine,
            statut_cuisine: item.statut_cuisine,
            statut_service: item.statut_service,
          })),
        }))}
        onEncaisserCommande={onPayment ? async (orderId) => {
          setPaymentOrderId(orderId);
        } : undefined}
        onUpdateOrderStatus={onUpdateOrderStatus}
        onUpdateOrderItemStatus={async (itemId, status, requiresPreparation) => {
          const response = status === 'PRETE' && Boolean(Number(requiresPreparation))
            ? await restaurantService.markKitchenOrderItemReady(itemId, 'RESTAURANT')
            : await restaurantService.updateOrderItemStatus(itemId, status);
          if (!response.success) throw new Error(response.message || 'Le statut de l’article n’a pas pu être mis à jour.');
          await onRefresh?.();
        }}
        onInvoiceOrder={onInvoice}
        onCloseAllOrders={onCloseAllOrders}
        additionalPaidOrderIds={hiddenPaidOrderIds}
        onRefresh={onRefresh}
      />
      <RestaurantPaymentModal
        isOpen={paymentOrderId !== null}
        order={paymentOrder}
        onClose={() => setPaymentOrderId(null)}
        onConfirm={async (orderId, payments, discountPercent) => { await onPayment?.(orderId, payments, discountPercent); }}
      />
      <Modal isOpen={correctionOrderId !== null} onClose={() => { if (!isCorrecting && !isLoadingPayments) setCorrectionOrderId(null); }} title={`Modifier le mode de paiement — commande #${correctionOrderId ?? ''}`} size="sm">
        <div className="space-y-4">
          {isLoadingPayments ? <p className="text-sm text-secondary">Chargement des paiements...</p> : orderPayments.length > 1 && (
            <Select label="Paiement à corriger" value={String(selectedPaymentId ?? '')} onChange={(event) => {
              const payment = orderPayments.find((item) => item.payment_id === Number(event.target.value));
              setSelectedPaymentId(payment?.payment_id ?? null);
              setCorrectionMethod(payment?.moyen_paiement || 'ESPECES');
              setCorrectionCreditPerson('');
            }} options={orderPayments.map((payment) => ({ value: String(payment.payment_id), label: `#${payment.payment_id} · ${formatCurrency(payment.montant)} · ${payment.moyen_paiement || 'Mode inconnu'}` }))} />
          )}
          {selectedPayment && <p className="text-sm text-secondary">Montant conservé : {formatCurrency(selectedPayment.montant)}.</p>}
          {selectedPayment && <Select label="Mode de paiement correct" value={correctionMethod} onChange={(event) => setCorrectionMethod(event.target.value)} options={[
            { value: 'ESPECES', label: 'Espèces' }, { value: 'TPE', label: 'TPE' }, { value: 'MVOLA', label: 'MVola' },
            { value: 'ORANGE_MONEY', label: 'Orange Money' }, { value: 'CREDIT', label: 'Crédit' }, { value: 'GRATUIT', label: 'Gratuit' },
          ]} />}
          {selectedPayment && correctionMethod === 'CREDIT' && <label className="block text-xs text-secondary"><span className="mb-1 block font-medium">Nom de la personne à crédit *</span><input type="text" maxLength={255} value={correctionCreditPerson} onChange={(event) => setCorrectionCreditPerson(event.target.value)} className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent" /></label>}
          {selectedPayment && <label className="block text-xs text-secondary"><span className="mb-1 block font-medium">Motif obligatoire</span><textarea value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} maxLength={500} rows={3} className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent" /></label>}
          {correctionError && <p role="alert" className="rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">{correctionError}</p>}
          {!isLoadingPayments && <div className="flex gap-3"><Button type="button" variant="secondary" disabled={isCorrecting} onClick={() => setCorrectionOrderId(null)} className="flex-1">Annuler</Button><Button type="button" disabled={isCorrecting || !selectedPayment || !correctionReason.trim() || correctionMethod === selectedPayment.moyen_paiement || (correctionMethod === 'CREDIT' && !correctionCreditPerson.trim())} onClick={() => void submitPaymentCorrection()} className="flex-1">{isCorrecting ? 'Enregistrement...' : 'Confirmer'}</Button></div>}
        </div>
      </Modal>
    </div>
  );
};
