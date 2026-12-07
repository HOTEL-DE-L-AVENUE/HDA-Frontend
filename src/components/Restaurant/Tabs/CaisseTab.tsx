import React from 'react';
import { CaisseManager } from '../../StockManager';
import { useState } from 'react';
import { RestaurantPaymentModal, type RestaurantPaymentAllocation } from '../Modals/RestaurantPaymentModal';

interface CaisseTabProps {
  orders?: any[];
  onPayment?: (orderId: number, payments: RestaurantPaymentAllocation[]) => void | Promise<void>;
  onCloseAllOrders?: (orderIds: number[]) => Promise<void> | void;
  onRefresh?: () => Promise<void> | void;
  onInvoice?: (orderId: number) => void;
}
   



export const CaisseTab: React.FC<CaisseTabProps> = ({ orders = [], onPayment, onCloseAllOrders, onRefresh, onInvoice }) => {
  const [paymentOrderId, setPaymentOrderId] = useState<number | null>(null);
  const paymentOrder = orders.find((order) => Number(order.id) === paymentOrderId) || null;
  const getOrderPersonName = (order: any) => {
    const creatorName = [order.creator_prenom, order.creator_nom].filter(Boolean).join(' ').trim();
    if (creatorName) return creatorName;

    const clientName = [order.client_prenom, order.client_nom].filter(Boolean).join(' ').trim();
    if (clientName) return clientName;
    if (order.client?.prenom || order.client?.nom) {
      return [order.client.prenom, order.client.nom].filter(Boolean).join(' ').trim();
    }
    return order.special_person_name?.trim() || 'Client anonyme';
  };
  const getOrderTotal = (order: any) => {
    const itemTotal = (order.items || []).reduce((sum: number, item: any) => (
      sum + Number(item.prix_unitaire || item.prix || 0) * Number(item.quantite || 0)
    ), 0);
    return itemTotal > 0 ? itemTotal : Number(order.montant_total || order.total || 0);
  };

  const allOrders = orders.filter((order) => order.statut !== 'ANNULEE').map((order) => ({
    id: Number(order.id),
    client: getOrderPersonName(order),
    table: order.table?.numero || order.table_numero || order.table_id,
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
        pendingOrders={orders.filter((order) => order.statut === 'SERVIE').map((order) => ({
          id: Number(order.id),
          client: getOrderPersonName(order),
          table: order.table?.numero || order.table_numero || order.table_id,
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
