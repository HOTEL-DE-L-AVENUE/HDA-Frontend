import React, { useEffect, useState } from 'react';
import { CaisseManager } from '../../StockManager';
import { RestaurantPaymentModal, type RestaurantPaymentAllocation } from '../Modals/RestaurantPaymentModal';
import { getRestaurantTableLabel, isVipRestaurantTable } from '../../../utils/restaurantTables';
import * as restaurantService from '../../../services/restaurantService';
import AuthService from '../../../services/authService';
import { isAdmin, isManager } from '../../../utils/permissions';

interface CaisseTabProps {
  orders?: any[];
  onPayment?: (orderId: number, payments: RestaurantPaymentAllocation[]) => void | Promise<void>;
  onCloseAllOrders?: (orderIds: number[]) => Promise<void> | void;
  onRefresh?: () => Promise<void> | void;
  onInvoice?: (orderId: number) => void;
}
   



export const CaisseTab: React.FC<CaisseTabProps> = ({ orders = [], onPayment, onCloseAllOrders, onRefresh, onInvoice }) => {
  const [paymentOrderId, setPaymentOrderId] = useState<number | null>(null);
  const [hiddenOrderIds, setHiddenOrderIds] = useState<number[]>([]);
  const currentUser = AuthService.getCurrentUser();
  const canDeleteSales = isAdmin(currentUser) || isManager(currentUser);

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
    created_at: order.created_at,
    moyen_paiement: order.moyen_paiement,
    items: (order.items || []).map((item: any) => ({
      nom: item.product_nom || item.product?.nom || `Article #${item.product_id}`,
      quantite: item.quantite,
      prix: item.prix_unitaire || item.prix || 0,
      categorie: 'Restaurant',
    })),
  }));

  return (
    <div className="w-full">
      <CaisseManager
        module="restaurant"
        categories={['Ventes Restaurant', 'Stock', 'Personnel', 'Autre']}
        title="Caisse Restaurant"
        gradient="from-accent to-accent-2"
        allOrders={allOrders}
        onHideOrder={canDeleteSales ? hideOrder : undefined}
        pendingOrders={orders.filter((order) => order.statut === 'SERVIE').map((order) => ({
          id: Number(order.id),
          client: getOrderClientName(order),
          creator: getOrderCreatorName(order),
          table: getOrderTableLabel(order),
          total: Number(order.solde_restant ?? getOrderTotal(order)),
          created_at: order.created_at,
          nombre_personnes: order.nombre_personnes,
          moyen_paiement: order.moyen_paiement,
          items: order.items,
        }))}
        onEncaisserCommande={onPayment ? async (orderId) => {
          setPaymentOrderId(orderId);
        } : undefined}
        onInvoiceOrder={onInvoice}
        onCloseAllOrders={onCloseAllOrders}
        onRefresh={onRefresh}
      />
      <RestaurantPaymentModal
        isOpen={paymentOrderId !== null}
        order={paymentOrder}
        onClose={() => setPaymentOrderId(null)}
        onConfirm={async (orderId, payments) => { await onPayment?.(orderId, payments); }}
      />
    </div>
  );
};
