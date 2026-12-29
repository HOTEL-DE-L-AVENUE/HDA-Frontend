import React, { useState } from 'react';
import { Badge, Button, DataTable, Modal, Select } from '../../UI';
import { formatCurrency, formatDate } from '../../../utils/data';
import { Plus, Trash2, XCircle, Pencil, CheckCircle2, MapPin, Printer, ChefHat, DollarSign, GitMerge } from 'lucide-react';
import type { Order } from '../types';
import type { TableRestaurant } from '../../../types/restaurant';
import AuthService from '../../../services/authService';
import { canStartRestaurantOrder, isAdmin, isCashier, isManager } from '../../../utils/permissions';
import { printOrderTicket } from '../../../utils/thermalPrint';
import { getRestaurantTableLabel, isVipRestaurantTable } from '../../../utils/restaurantTables';
import { RestaurantPaymentModal, type RestaurantPaymentAllocation } from '../Modals/RestaurantPaymentModal';

const STATUTS_ORDER: Record<string, { label: string; variant: string }> = {
  EN_ATTENTE: { label: 'En attente', variant: 'warning' },
  EN_COURS: { label: 'En cours de traitement', variant: 'info' },
  PRETE: { label: 'Prête', variant: 'success' },
  SERVIE: { label: 'Servie', variant: 'success' },
  PAYE: { label: 'Payée', variant: 'success' },
  PAYEE: { label: 'Payée', variant: 'success' },
  ANNULEE: { label: 'Annulée', variant: 'danger' },
};

interface CommandesTabProps {
  orders: Order[];
  tables: TableRestaurant[];
  products: any[];
  onUpdateStatus: (orderId: number, status: Order['statut']) => void;
  onUpdateItemStatus: (itemId: number, status: 'PRETE' | 'SERVIE') => Promise<void>;
  onPayment: (orderId: number, payments: RestaurantPaymentAllocation[], discountPercent?: number) => void | Promise<void>;
  onPrintInvoice: (orderId: number) => void;
  onCancel: (orderId: number) => void;
  onDelete: (orderId: number) => void;
  onNewOrder: () => void;
  onEditOrder: (order: Order) => void;
  onMoveOrder: (order: Order, tableId: number, locationType?: string) => void | Promise<void>;
  onMergeOrders: (sourceOrderId: number, targetOrderId: number) => Promise<void>;
}

export const CommandesTab: React.FC<CommandesTabProps> = ({
  orders,
  tables,
  products,
  onUpdateStatus,
  onUpdateItemStatus,
  onPayment,
  onPrintInvoice,
  onCancel,
  onDelete,
  onNewOrder,
  onEditOrder,
  onMoveOrder,
  onMergeOrders
}) => {
  const [paymentOrder, setPaymentOrder] = useState<Order | null>(null);
  const [detailsOrder, setDetailsOrder] = useState<Order | null>(null);
  const [updatingItemId, setUpdatingItemId] = useState<number | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [tableFilter, setTableFilter] = useState('');
  const [movingOrder, setMovingOrder] = useState<Order | null>(null);
  const [mergeOrderIds, setMergeOrderIds] = useState<number[]>([]);
  const [mergeTargetOrderId, setMergeTargetOrderId] = useState('');
  const [isMergeModalOpen, setIsMergeModalOpen] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const currentUser = AuthService.getCurrentUser();
  const role = currentUser?.role?.toLowerCase();
  const canEncaisser = isAdmin(currentUser) || isCashier(currentUser) || role === 'croupier';
  const canMergeOrders = canEncaisser;
  const selectedMergeOrders = orders.filter((order) => mergeOrderIds.includes(Number(order.id)));
  const selectedTargetId = Number(mergeTargetOrderId);
  const selectedSourceOrder = selectedMergeOrders.find((order) => Number(order.id) !== selectedTargetId);
  const handleToggleMergeOrder = (orderId: number) => {
    const next = mergeOrderIds.includes(orderId)
      ? mergeOrderIds.filter((id) => id !== orderId)
      : mergeOrderIds.length < 2 ? [...mergeOrderIds, orderId] : mergeOrderIds;
    setMergeOrderIds(next);
    if (next.length === 2) setMergeTargetOrderId(String(next[1]));
    setMergeError(null);
  };
  const handleConfirmMerge = async () => {
    if (!selectedSourceOrder || !selectedTargetId || isMerging) return;
    setIsMerging(true);
    setMergeError(null);
    try {
      await onMergeOrders(Number(selectedSourceOrder.id), selectedTargetId);
      setIsMergeModalOpen(false);
      setMergeOrderIds([]);
      setMergeTargetOrderId('');
    } catch (error) {
      setMergeError(error instanceof Error ? error.message : 'La fusion des commandes a échoué.');
    } finally {
      setIsMerging(false);
    }
  };
  const isChambreOrder = (order: Order) =>
    String(order.location_type || '').trim().toUpperCase() === 'CHAMBRE'
    || Number(order.hotel_reservation_id) > 0
    || Number(order.room_id) > 0;
  const canStartOrder = canStartRestaurantOrder(currentUser);
  const currentUserId = Number(currentUser?.id_admin ?? currentUser?.id);
  const canStartThisOrder = (order: Order) =>
    canStartOrder && (
      role === 'hotesse'
      || role === 'serveur'
      || role === 'croupier'
      || (currentUserId > 0 && Number(order.created_by) === currentUserId)
    );
  const handleUpdateItemStatus = async (itemId: number, status: 'PRETE' | 'SERVIE') => {
    if (updatingItemId !== null) return;
    setUpdatingItemId(itemId);
    try {
      setStatusError(null);
      await onUpdateItemStatus(itemId, status);
      setDetailsOrder((current) => current ? {
        ...current,
        items: (current.items || []).map((item) => item.id !== itemId ? item : {
          ...item,
          ...(status === 'PRETE' ? { statut_cuisine: 'PRETE' as const, ready_at: new Date().toISOString(), ready_by_nom: currentUser?.nom, ready_by_prenom: currentUser?.prenom } : { statut_service: 'SERVIE' as const, served_at: new Date().toISOString(), served_by_nom: currentUser?.nom, served_by_prenom: currentUser?.prenom }),
        }),
      } : current);
    } catch (error: any) {
      setStatusError(error?.response?.data?.message || error?.message || 'Unable to update this item status.');
    } finally {
      setUpdatingItemId(null);
    }
  };
  const canUpdateItemStatus = isAdmin(currentUser) || isCashier(currentUser) || role === 'croupier';
  const canDeleteCommande = isAdmin(currentUser);
  const canPrintOrderTicket = role !== 'hotesse';
  const canPrintInvoice = isAdmin(currentUser) || isManager(currentUser) || canEncaisser;
  const canCancelOrder = (order: Order) => {
    if (['PAYE', 'PAYEE', 'ANNULEE'].includes(order.statut)) return false;
    if (isAdmin(currentUser) || isManager(currentUser) || role === 'croupier') return true;
    return false;
  };
  const handleChangeOrderStatus = async (orderId: number, status: Order['statut']) => {
    try {
      setStatusError(null);
      await onUpdateStatus(orderId, status);
      setDetailsOrder((current) => current?.id === orderId ? { ...current, statut: status } : current);
    } catch (error: any) {
      setStatusError(error?.response?.data?.message || error?.message || 'Le statut de la commande n’a pas pu être mis à jour.');
    }
  };
  const getLocationLabel = (order: Order) => {
    const normalized = order.location_type?.trim().toUpperCase();
    if (normalized?.startsWith('CASINO')) {
      return order.location_type || 'Casino';
    }
    if (normalized === 'POKER' || normalized === 'POKER GRATUIT' || normalized === 'POCKER' || normalized === 'POCKER GRATUIT' || normalized === 'GRATUIT POCKER') return 'Poker gratuit';
    if (normalized === 'GRATUIT') return 'Gratuit';
    if (normalized === 'CHAMBRE') return 'Chambre';
    const tableNumber = order.table?.numero || order.table_numero;
    return tableNumber
      ? `${getRestaurantTableLabel(tableNumber)}${isVipRestaurantTable(tableNumber) ? ' · VIP' : ''}`
      : order.table_id || 'N/A';
  };
  const handlePrintOrder = (order: Order) => {
    const clientName = `${order.client_prenom || ''} ${order.client_nom || ''}`.trim();
    const creatorName = `${order.creator_prenom || ''} ${order.creator_nom || ''}`.trim();
    const specialPersonName = order.special_person_name?.trim();
    const isPokerOrder = ['POKER', 'POKER GRATUIT', 'POCKER', 'POCKER GRATUIT', 'GRATUIT POCKER']
      .includes(String(order.location_type || '').trim().toUpperCase());
    const hasNamedClient = clientName && clientName.toLocaleLowerCase('fr-FR') !== 'client anonyme';
    const printContact = isPokerOrder
      ? { client: 'Poker gratuit', clientLabel: 'Activité' }
      : hasNamedClient
        ? { client: clientName, clientLabel: 'Client' }
        : specialPersonName
          ? { client: specialPersonName, clientLabel: 'Bénéficiaire' }
          : creatorName
            ? { client: creatorName, clientLabel: 'Saisie par' }
            : { client: 'Client anonyme', clientLabel: 'Client' };
    printOrderTicket({
      module: 'RESTAURANT',
      orderId: order.id,
      status: order.statut,
      ...printContact,
      table: getLocationLabel(order),
      date: order.created_at,
      notes: order.notes,
      items: (order.items || []).map((item) => ({
        name: `${item.product_nom || item.product?.nom || products.find((product) => product.id === item.product_id)?.nom || `Article #${item.product_id}`}${item.cuisson ? ` (${item.cuisson})` : ''}`,
        quantity: Number(item.quantite) || 0,
        unitPrice: Number(item.prix_unitaire) || 0,
      })),
      total: Number(order.montant_total) || 0,
      discountPercent: Number(order.remise_globale_pourcentage || 0),
    });
  };
  const columns = [
    { key: 'merge', label: '', render: (order: Order) => (
      canMergeOrders && Number(order.table_id) > 0 && ['EN_ATTENTE', 'EN_COURS', 'PRETE', 'SERVIE'].includes(order.statut)
        ? <input type="checkbox" checked={mergeOrderIds.includes(Number(order.id))} onChange={() => handleToggleMergeOrder(Number(order.id))} aria-label={`Sélectionner la commande ${order.id} pour fusion`} />
        : null
    )},
    { key: 'table', label: 'Table', render: (order: Order) => {
      const locationLabel = getLocationLabel(order);
      const isSpecialLocation = ['Gratuit', 'Poker gratuit', 'Chambre'].includes(String(locationLabel));
      return (
        <div className={`flex min-h-10 items-center justify-center rounded-xl px-3 py-2 text-center ${isSpecialLocation ? 'min-w-[92px]' : 'min-w-10'}`} style={{ background: 'var(--color-accent)', boxShadow: 'var(--shadow-accent)' }}>
          <span className="text-black text-sm font-bold leading-tight">
            {locationLabel}
          </span>
        </div>
      );
    }},
    { key: 'items', label: 'Articles', render: (order: Order) => (
      <button type="button" onClick={() => setDetailsOrder(order)} aria-label={`Afficher les articles de la commande ${order.id}`} className="block w-full cursor-pointer text-left rounded-md hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        {!order.items || order.items.length === 0 ? (
          <span className="text-muted text-sm">—</span>
        ) : (
          <>
            {order.items.some((item) => Boolean(item.is_addition) && item.statut_cuisine !== 'PRETE' && item.statut_service !== 'SERVIE') && <span className="mb-1 inline-block rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-bold text-red-600">AJOUT</span>}
            {order.items.slice(0, 2).map((item, i) => (
              <p key={i} className={`rounded px-1 text-sm ${item.statut_cuisine === 'PRETE' || item.statut_service === 'SERVIE' ? 'bg-emerald-500/15 font-medium text-emerald-700 dark:text-emerald-300' : 'text-secondary'}`}>
                {item.product_nom || item.product?.nom || products.find(p => p.id === item.product_id)?.nom || `Article #${item.product_id}`} x{item.quantite}{item.unite_consommation || item.product_unite || item.product?.unite ? ` ${item.unite_consommation || item.product_unite || item.product?.unite}` : ''}
                {Boolean(item.is_addition) && item.statut_cuisine !== 'PRETE' && item.statut_service !== 'SERVIE' && <span className="ml-1 rounded bg-red-500/15 px-1 text-[10px] font-bold text-red-600">AJOUT</span>}
                {item.cuisson && <span className="mt-1 block rounded bg-accent/10 px-2 py-1 text-xs font-medium text-accent">{item.cuisson.startsWith('Pâtes:') ? 'Choix Duo del Pasta' : 'Cuisson'} : {item.cuisson}</span>}
              </p>
            ))}
            {order.items.length > 2 && <p className="text-subtle text-xs">+{order.items.length - 2} autres</p>}
          </>
        )}
        {order.notes && (
          <p className="text-subtle text-xs mt-1 italic truncate max-w-[200px]" title={order.notes}>
            📝 {order.notes}
          </p>
        )}
      </button>
    )},
    { key: 'montant', label: 'Montant', render: (order: Order) => (
      <span className="text-accent font-bold">{formatCurrency(order.montant_total)}</span>
    )},
    { key: 'creator', label: 'Pris par', render: (order: Order) => (
      <span className="text-secondary text-sm">
        {[order.creator_prenom, order.creator_nom].filter(Boolean).join(' ') || 'Non renseigné'}
      </span>
    )},
    { key: 'statut', label: 'Statut', render: (order: Order) => {
      const status = STATUTS_ORDER[order.statut] || STATUTS_ORDER.EN_ATTENTE;
      return <Badge variant={status.variant as any}>{status.label}</Badge>;
    }},
    { key: 'date', label: 'Heure', render: (order: Order) => (
      <span className="text-subtle text-xs">{formatDate(order.created_at)}</span>
    )},
    { key: 'actions', label: 'Actions', render: (order: Order) => (
      <div className="flex flex-wrap items-center justify-end gap-1">
        {canStartThisOrder(order) && order.statut === 'EN_ATTENTE' && (
          <Button size="sm" variant="primary" icon={<ChefHat size={14} />} onClick={() => void handleChangeOrderStatus(order.id, 'EN_COURS')}>Démarrer</Button>
        )}
        {['EN_ATTENTE', 'EN_COURS', 'PRETE', 'SERVIE'].includes(order.statut) && (
          <Button size="sm" variant="secondary" icon={<Pencil size={14} />} onClick={() => onEditOrder(order)} title="Modifier" aria-label="Modifier la commande" />
        )}
        {['EN_ATTENTE', 'EN_COURS', 'PRETE'].includes(order.statut) && (
          <Button size="sm" variant="secondary" icon={<MapPin size={14} />} onClick={() => setMovingOrder(order)} title="Changer d'emplacement" aria-label="Changer d'emplacement" />
        )}

        {canCancelOrder(order) && (
          <Button size="sm" variant="danger" icon={<XCircle size={14} />} onClick={() => onCancel(order.id)} title="Annuler la commande" aria-label="Annuler la commande" />
        )}
        {canEncaisser && order.statut === 'SERVIE' && !isChambreOrder(order) && (
          <Button
            type="button"
            size="sm"
            icon={<DollarSign size={14} />}
            onClick={() => setPaymentOrder({ ...order, id: Number(order.id) })}
          >
            Encaisser
          </Button>
        )}
        {canPrintOrderTicket && (
          <Button size="sm" variant="secondary" icon={<Printer size={14} />} onClick={() => handlePrintOrder(order)} title="Imprimer le ticket de commande">
            Ticket
          </Button>
        )}
        {canPrintInvoice && (
          <Button size="sm" variant="secondary" icon={<Printer size={14} />} onClick={() => onPrintInvoice(order.id)} title="Imprimer la facture">
            Facture
          </Button>
        )}
        {canDeleteCommande && <Button
          size="sm"
          variant="danger"
          title="Supprimer la commande"
          aria-label={`Supprimer la commande ${order.id}`}
          onClick={() => onDelete(order.id)}
        >
          <Trash2 size={14} />
        </Button>}
      </div>
    )},
  ];

  // Tri des commandes : les plus récentes (plus grandes dates/IDs) en premier
  const activeOrders = orders.filter((order) => {
    if (['PAYE', 'PAYEE', 'ANNULEE'].includes(String(order.statut).toUpperCase())) return false;
    return !tableFilter || String(order.table_id ?? order.table?.id ?? 0) === tableFilter;
  });
  const sortedOrders = [...activeOrders].sort((a, b) => {
    const timeA = new Date(a.created_at || 0).getTime();
    const timeB = new Date(b.created_at || 0).getTime();
    if (timeA !== timeB) return timeB - timeA; // Tri par date décroissante
    return Number(b.id) - Number(a.id); // Fallback par ID décroissant
  });

  const data = sortedOrders.map(order => ({ ...order, id: String(order.id) }));
  const detailSubtotal = detailsOrder?.items?.reduce(
    (sum, item) => sum + Number(item.prix_unitaire || 0) * Number(item.quantite || 0),
    0
  ) || 0;
  const detailDiscountAmount = Math.max(0, detailSubtotal - Number(detailsOrder?.montant_total || 0));
  const detailCollectedAmount = Number(detailsOrder?.montant_paye
    ?? detailsOrder?.payments?.reduce((sum, payment) => sum + Number(payment.montant || 0), 0)
    ?? 0);
  const detailBalance = Number(detailsOrder?.solde_restant
    ?? Math.max(0, Number(detailsOrder?.montant_total || 0) - detailCollectedAmount));

  return (
    <div className="rounded-2xl overflow-hidden w-full" style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)' }}>
      <div className="flex flex-col gap-3 border-b px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4" style={{ borderColor: 'var(--color-border)' }}>
        <h3 className="flex shrink-0 items-center gap-2 text-sm font-semibold text-primary sm:text-base">
          Commandes
        </h3>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
          {canMergeOrders && (
            <Button
              type="button"
              variant="secondary"
              icon={<GitMerge size={16} />}
              disabled={mergeOrderIds.length !== 2}
              onClick={() => {
                setMergeError(null);
                if (!mergeOrderIds.includes(selectedTargetId)) setMergeTargetOrderId(String(mergeOrderIds[1]));
                setIsMergeModalOpen(true);
              }}
              className="w-full justify-center text-sm sm:w-auto"
            >
              Fusionner les tables ({mergeOrderIds.length}/2)
            </Button>
          )}
          <Button icon={<Plus size={16} />} onClick={onNewOrder} className="w-full justify-center text-sm sm:w-auto">
            Nouvelle commande
          </Button>
        </div>
      </div>
      {statusError && <p role="alert" className="mx-3 mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-400 sm:mx-6">{statusError}</p>}
      <div className="px-3 sm:px-6 py-3">
        <Select label="Afficher les commandes de" value={tableFilter} onChange={(event) => setTableFilter(event.target.value)} options={[
          { value: '', label: 'Toutes les tables' },
          ...Array.from(new Map(tables.map((table) => [String(table.id), {
            value: String(table.id),
            label: `Table ${getRestaurantTableLabel(table.numero)}${isVipRestaurantTable(table.numero) ? ' · VIP' : ''}`,
          }])).values()),
          { value: '0', label: 'Autres emplacements' },
        ]} />
      </div>
      <div className="overflow-x-auto">
        <DataTable data={data} columns={columns as any} />
      </div>

      <Modal isOpen={detailsOrder !== null} onClose={() => setDetailsOrder(null)} title={`Commande #${detailsOrder?.id ?? ''} · Détail des articles`} size="md">
        <div className="space-y-3">
          {detailsOrder?.created_at && <p className="text-xs text-muted">Commande créée : {formatDate(detailsOrder.created_at)}</p>}
          {detailsOrder?.items?.length ? detailsOrder.items.map((item, index) => {
            const name = item.product_nom || item.product?.nom || products.find((product) => product.id === item.product_id)?.nom || `Article #${item.product_id}`;
            return (
              <div key={item.id ?? `${detailsOrder.id}-${index}`} className={`flex items-start justify-between gap-3 rounded-lg border px-3 py-2 ${item.statut_cuisine === 'PRETE' || item.statut_service === 'SERVIE' ? 'border-emerald-500/40 bg-emerald-500/15' : 'border-base bg-surface-2'}`}>
                <div className="min-w-0">
                  <p className="font-medium text-primary">{name}</p>
                  {Boolean(item.is_addition) && item.statut_cuisine !== 'PRETE' && item.statut_service !== 'SERVIE' && <span className="mt-1 inline-block rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-bold text-red-600">AJOUT</span>}
                  {item.cuisson && <p className="mt-1 rounded-md bg-accent/10 px-2 py-1 text-xs font-medium text-accent">{item.cuisson.startsWith('Pâtes:') ? 'Choix Duo del Pasta' : 'Cuisson'} : {item.cuisson}</p>}
                  <p className={`mt-1 text-xs ${item.statut_cuisine === 'PRETE' || item.statut_service === 'SERVIE' ? 'font-semibold text-emerald-700 dark:text-emerald-300' : 'text-secondary'}`}>{item.statut_service === 'SERVIE' ? 'Servie' : item.statut_cuisine === 'PRETE' ? 'Pr\u00eate' : item.envoyer_en_cuisine ? 'En attente de pr\u00e9paration' : 'En attente de service'}</p>
                  {item.ready_at && <p className="mt-1 text-[11px] text-muted">Prête : {formatDate(item.ready_at)} · {[item.ready_by_prenom, item.ready_by_nom].filter(Boolean).join(' ') || 'Utilisateur'}</p>}
                  {item.served_at && <p className="mt-1 text-[11px] text-muted">Servie : {formatDate(item.served_at)} · {[item.served_by_prenom, item.served_by_nom].filter(Boolean).join(' ') || 'Utilisateur'}</p>}
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm text-secondary">× {item.quantite}{item.unite_consommation || item.product_unite || item.product?.unite ? ` ${item.unite_consommation || item.product_unite || item.product?.unite}` : ''}</p>
                  <p className="font-semibold text-primary">{formatCurrency(Number(item.prix_unitaire) * Number(item.quantite))}</p>
                  {Number(item.remise_pourcentage) > 0 && <p className="text-[11px] text-emerald-500">Remise {item.remise_pourcentage}%</p>}
                  {canUpdateItemStatus && detailsOrder && ['EN_COURS', 'PRETE'].includes(detailsOrder.statut) && item.statut_service !== 'SERVIE' && (
                    <div className="mt-2 flex flex-wrap justify-end gap-1">
                      {item.statut_cuisine !== 'PRETE'
                        ? <Button size="sm" icon={<CheckCircle2 size={14} />} onClick={() => void handleUpdateItemStatus(item.id, 'PRETE')} disabled={updatingItemId !== null}>Marquer comme prête</Button>
                        : <Button size="sm" variant="secondary" icon={<CheckCircle2 size={14} />} onClick={() => void handleUpdateItemStatus(item.id, 'SERVIE')} disabled={updatingItemId !== null}>Servir</Button>}
                    </div>
                  )}
                </div>
              </div>
            );
          }) : <p className="text-sm text-secondary">Aucun article dans cette commande.</p>}
          {detailsOrder?.started_at && <p className="text-xs text-muted">Démarrée : {formatDate(detailsOrder.started_at)} · {[detailsOrder.started_by_prenom, detailsOrder.started_by_nom].filter(Boolean).join(' ') || 'Utilisateur'}</p>}
          {detailsOrder?.paid_at && <p className="text-xs text-muted">Dernier encaissement : {formatDate(detailsOrder.paid_at)} · {[detailsOrder.paid_by_prenom, detailsOrder.paid_by_nom].filter(Boolean).join(' ') || 'Utilisateur'}</p>}
          {detailsOrder?.notes && <p className="rounded-lg bg-surface-2 p-3 text-sm italic text-secondary">Note : {detailsOrder.notes}</p>}
          {detailsOrder?.statut === 'EN_ATTENTE' && canStartThisOrder(detailsOrder) && (
            <div className="flex justify-end border-t border-base pt-3">
              <Button type="button" icon={<ChefHat size={14} />} onClick={() => void handleChangeOrderStatus(detailsOrder.id, 'EN_COURS')}>
                Démarrer
              </Button>
            </div>
          )}
          {detailsOrder && (
            <div className="space-y-1 rounded-lg border border-base bg-surface-2 p-3 text-sm">
              <div className="flex justify-between gap-3 text-secondary"><span>Sous-total avant remise</span><span>{formatCurrency(detailSubtotal)}</span></div>
              {Number(detailsOrder.remise_globale_pourcentage) > 0 && (
                <div className="flex justify-between gap-3 text-emerald-500">
                  <span>Remise globale ({detailsOrder.remise_globale_pourcentage} %)</span>
                  <span>− {formatCurrency(detailDiscountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between gap-3 border-t border-base pt-2 font-semibold text-primary"><span>Total net de la vente</span><span>{formatCurrency(detailsOrder.montant_total)}</span></div>
              <div className="flex justify-between gap-3 text-secondary"><span>Montant encaissé (CA)</span><span>{formatCurrency(detailCollectedAmount)}</span></div>
              {detailBalance > 0 && <div className="flex justify-between gap-3 text-secondary"><span>Reste à encaisser</span><span>{formatCurrency(detailBalance)}</span></div>}
            </div>
          )}
        </div>
      </Modal>

      <Modal isOpen={movingOrder !== null} onClose={() => setMovingOrder(null)} title="Changer l'emplacement" size="sm">
        <div className="grid grid-cols-3 gap-2">
          {tables.map((table) => {
            const vipTable = isVipRestaurantTable(table.numero);
            return (
              <Button key={table.id} variant="secondary" onClick={async () => { if (movingOrder) await onMoveOrder(movingOrder, table.id); setMovingOrder(null); }}>
                {getRestaurantTableLabel(table.numero)}{vipTable ? ' · VIP' : ''}
              </Button>
            );
          })}
          {['GRATUIT', 'POCKER GRATUIT', 'CHAMBRE'].map((location) => (
            <Button key={location} variant="secondary" onClick={async () => { if (movingOrder) await onMoveOrder(movingOrder, 0, location); setMovingOrder(null); }}>
              {location === 'POCKER GRATUIT' ? 'Poker gratuit' : location[0] + location.slice(1).toLowerCase()}
            </Button>
          ))}
        </div>
      </Modal>
      <Modal isOpen={isMergeModalOpen} onClose={() => { if (!isMerging) setIsMergeModalOpen(false); }} title="Fusionner deux tables" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-secondary">
            Les articles et le suivi de préparation de la commande source seront transférés vers la commande conservée. Les commandes ayant déjà reçu un paiement ne peuvent pas être fusionnées.
          </p>
          <Select
            label="Conserver la commande sur cette table"
            value={mergeTargetOrderId}
            onChange={(event) => setMergeTargetOrderId(event.target.value)}
            options={selectedMergeOrders.map((order) => ({
              value: String(order.id),
              label: `Commande #${order.id} · ${getLocationLabel(order)}`,
            }))}
          />
          {selectedSourceOrder && <p className="text-xs text-muted">Commande transférée : #{selectedSourceOrder.id} · {getLocationLabel(selectedSourceOrder)}</p>}
          {mergeError && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">{mergeError}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" disabled={isMerging} onClick={() => setIsMergeModalOpen(false)}>Annuler</Button>
            <Button type="button" disabled={isMerging || !selectedSourceOrder || !selectedTargetId} onClick={() => void handleConfirmMerge()}>{isMerging ? 'Fusion...' : 'Confirmer la fusion'}</Button>
          </div>
        </div>
      </Modal>

      <RestaurantPaymentModal
        isOpen={paymentOrder !== null}
        order={paymentOrder}
        onClose={() => setPaymentOrder(null)}
        onConfirm={onPayment}
      />
    </div>
  );
};
