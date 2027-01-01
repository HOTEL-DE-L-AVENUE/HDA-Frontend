// src/components/StockManager.tsx
import React, { useState, useEffect } from 'react';
import { Plus, Edit2, Trash2, Search, AlertCircle, Package, Loader2, DollarSign, RefreshCw, Printer, LockKeyhole, Clock3, MapPin, UsersRound } from 'lucide-react';
import api from '../lib/api';
import { DataTable, Modal, Input, Select, Button, Badge, CaisseCard } from './UI';
import BarTransactionsCard from './Bar/BarTransactionsCard';
import { BarOrderPaymentModal, type BarPaymentAllocation } from './Bar/BarOrderPaymentModal';
import { formatCurrency } from '../utils/data';
import AuthService from '../services/authService';
import { isAdmin } from '../utils/permissions';
import { useHDA } from '../context/HDAContext';
import { ModuleType } from '../types';
import { financeService, FinancialTransaction, isFinancialInflow, isFinancialOutflow } from '../services/finance.service';
import barService from '../services/bar.service';
import { stockService } from '../services/stock.service';
import type { BarSession } from '../types/bar.type';
import { escapeHtml, openPrintWindow, printOrderReceipt, printOrderReceipts, printThermal, thermalHeader } from '../utils/thermalPrint';

interface StockItem {
  id: number;
  product_id: number;
  nom: string;
  categorie: string;
  quantite: number;
  unite: string;
  prix: number;
  seuil_minimum: number;
}

interface StockManagerProps {
  module: 'hotel' | 'bar' | 'vip' | 'restaurant';
  categories: string[];
  refreshTrigger?: number;
}

export const StockManager: React.FC<StockManagerProps> = ({ module, categories, refreshTrigger }) => {
  const [stockItems, setStockItems] = useState<StockItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [editItem, setEditItem] = useState<StockItem | null>(null);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  
  const currentUser = AuthService.getCurrentUser();
  const userIsAdmin = isAdmin(currentUser);

  const isHotel = module === 'hotel';
  const isVip = module === 'vip';
  const isBar = module === 'bar' || isVip;
  const isRestaurant = module === 'restaurant';
  const businessModuleParams = isVip ? { business_module: 'vip' } : {};

  // Form state
  const [form, setForm] = useState({
    product_name: '',
    categorie: categories[0],
    prix: 0,
    quantite: 0,
    unite: 'unités',
    seuil_minimum: 5,
  });

  const uniteOptions = [
    { value: 'unités', label: 'Unités' },
    { value: 'bouteilles', label: 'Bouteilles' },
    { value: 'litres', label: 'Litres' },
    { value: 'cl', label: 'Cl' },
    { value: 'ml', label: 'Ml' },
    { value: 'pièces', label: 'Pièces' },
  ];

  const locationId = isHotel ? 5 : isBar ? 3 : 2;

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      if (isVip) {
        const vipItems = await stockService.getOverview(null, 'vip');
        setStockItems(vipItems
          .filter((item) => item.module === 'VIP' && Number(item.location_id) === 13)
          .map((item) => ({
            id: Number(item.product_id),
            product_id: Number(item.product_id),
            nom: item.nom,
            categorie: item.categorie || 'Stock VIP',
            quantite: Number(item.quantite) || 0,
            unite: item.unite || 'unités',
            prix: Number(item.prix_vente) || 0,
            seuil_minimum: Number(item.seuil_minimum) || 0,
          })));
        return;
      }
      const response = await api.get('/api/stock/stocks/with-products', {
        params: { location_id: locationId, ...businessModuleParams }
      });
      const payload = response.data?.data ?? response.data;
      const mappedItems = (Array.isArray(payload) ? payload : []).map((p: any) => ({
        id: p.id,
        product_id: p.product_id,
        nom: p.product_nom || p.nom,
        categorie: p.category_name || (p.category_id ? `Catégorie ${p.category_id}` : 'Stock'),
        quantite: Number(p.quantite) || 0,
        unite: p.product_unite || p.unite || 'unités',
        prix: p.prix_vente || 0,
        seuil_minimum: Number(p.seuil_minimum ?? 5),
      }));
      setStockItems(mappedItems);
    } catch (err) {
      setError('Erreur lors du chargement des données');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [module, refreshTrigger]);

  const handleSubmit = async () => {
    const productName = form.product_name.trim();
    const quantite = Number(form.quantite);
    const prix = Number(form.prix);
    const seuilMinimum = Number(form.seuil_minimum);

    if (!productName) {
      setError('Le nom du produit est requis.');
      return;
    }
    if (((isHotel || isVip) && !Number.isInteger(quantite)) || quantite < 0 || prix < 0 || !Number.isInteger(seuilMinimum) || seuilMinimum < 0) {
      setError('La quantité, le prix et le seuil doivent être des nombres positifs.');
      return;
    }
    if (isVip && !editItem) {
      setError('Les articles VIP doivent être ajoutés par transfert depuis le dépôt principal Bar.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      if (editItem) {
        if (isVip) {
          await stockService.updateOverviewItem(`VIP-${editItem.product_id}`, {
            quantite,
            seuil_minimum: seuilMinimum,
          }, 'vip');
        } else if (isHotel) {
          const updates = {
            nom: productName,
            categorie: form.categorie,
            prix: prix,
            unite: form.unite,
            quantite,
            seuil_minimum: seuilMinimum,
          };
          await api.put(`/api/hebergement/stock/${editItem.id}`, updates);
        } else {
          await api.put(`/api/stock/stocks/${editItem.id}`, {
            quantite,
            seuil_minimum: seuilMinimum,
            ...businessModuleParams,
          });
        }
      } else {
        await api.post('/api/stock/products-with-stock', {
          nom: productName,
          categorie: form.categorie || categories[0] || 'Hôtel',
          code: `${isVip ? 'VIP' : module.toUpperCase()}-${Date.now()}`,
          unite: form.unite,
          prix_vente: prix,
          quantite,
          seuil_minimum: seuilMinimum,
          location_id: locationId,
          source_module: isVip ? 'BAR' : module.toUpperCase(),
          ...businessModuleParams,
        });
      }

      await fetchData();
      setShowModal(false);
      resetForm();
    } catch (err: any) {
      setError(err.response?.data?.message || err.response?.data?.error || 'Erreur lors de la sauvegarde du stock');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (item: StockItem) => {
    const productName = item.nom || `l'article #${item.product_id}`;
    if (!confirm(`Voulez-vous vraiment supprimer ${productName} du stock ?`)) return;
    
    setLoading(true);
    setError(null);
    try {
      if (isVip) await stockService.deleteOverviewItem(`VIP-${item.product_id}`, 'vip');
      else if (isHotel) await api.delete(`/api/hebergement/stock/${item.id}`);
      else await api.delete(`/api/stock/stocks/${item.id}`, { params: businessModuleParams });
      await fetchData();
    } catch (err) {
      setError('Erreur lors de la suppression');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setForm({
      product_name: '',
      categorie: categories[0],
      prix: 0,
      quantite: 0,
      unite: 'unités',
      seuil_minimum: 5,
    });
    setEditItem(null);
  };

  const openCreateModal = () => {
    resetForm();
    setShowModal(true);
  };

  const openEditModal = (item: StockItem) => {
    setEditItem(item);
    setForm({
      product_name: item.nom,
      categorie: item.categorie,
      prix: item.prix,
      quantite: item.quantite,
      unite: item.unite,
      seuil_minimum: item.seuil_minimum,
    });
    setShowModal(true);
  };

  // Calcul du statut
  const getStatus = (item: StockItem) => {
    const quantite = Number(item.quantite);
    const seuilValue = Number(item.seuil_minimum);
    const seuil = Number.isFinite(seuilValue) ? seuilValue : 5;
    if (!Number.isFinite(quantite) || quantite <= 0) return 'epuise';
    if (quantite <= seuil) return 'faible';
    return 'disponible';
  };

  // Filtrer les articles
  const filteredItems = stockItems.filter(item => {
    const matchSearch = (item.nom || '').toLowerCase().includes(search.toLowerCase());
    const status = getStatus(item);
    const matchStatus = filterStatus === 'all' || status === filterStatus;
    return matchSearch && matchStatus;
  });

  // Statistiques
  const totalValue = stockItems.reduce((sum, item) => sum + (item.quantite || 0) * (item.prix || 0), 0);
  const alerts = stockItems.filter(item => getStatus(item) !== 'disponible').length;
  const outOfStock = stockItems.filter(item => (item.quantite || 0) === 0).length;

  // Colonnes pour le DataTable
  const columns = [
    {
      key: 'product',
      label: 'Produit',
      render: (item: any) => (
        <div>
          <p className="text-white font-medium">{item.nom}</p>
          <p className="text-slate-500 text-xs">{item.categorie}</p>
        </div>
      )
    },
    {
      key: 'quantite',
      label: 'Stock',
      render: (item: StockItem) => (
        <div>
          <p className="text-white font-semibold">{item.quantite || 0} {item.unite || 'unités'}</p>
          <p className="text-slate-600 text-xs">Min: {item.seuil_minimum || 5}</p>
        </div>
      )
    },
    {
      key: 'prix',
      label: 'Prix Unit.',
      render: (item: any) => (
        <span className="text-white">{formatCurrency(item.prix || 0)}</span>
      )
    },
    {
      key: 'valeur',
      label: 'Valeur',
      render: (item: any) => (
        <span className="text-amber-400 font-semibold">
          {formatCurrency((item.quantite || 0) * (item.prix || 0))}
        </span>
      )
    },
    {
      key: 'status',
      label: 'Statut',
      render: (item: StockItem) => {
        const status = getStatus(item);
        return (
          <Badge variant={status}>
            {status === 'disponible' ? 'Disponible' : status === 'faible' ? 'Faible' : 'Épuisé'}
          </Badge>
        );
      }
    },
    ...(userIsAdmin ? [{
      key: 'actions',
      label: '',
      render: (item: StockItem) => (
        <div className="flex gap-2">
          <button
            onClick={() => openEditModal(item)} 
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-400 hover:text-white transition-all"
            title="Modifier la quantité"
          >
            <Edit2 size={14} />
          </button>
          <button
            onClick={() => handleDelete(item)} 
            className="w-8 h-8 rounded-lg bg-red-500/10 hover:bg-red-500/20 flex items-center justify-center text-red-400 transition-all"
            title="Supprimer"
          >
            <Trash2 size={14} />
          </button>
        </div>
      )
    }] : [])
  ];

  if (loading && stockItems.length === 0) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="animate-spin text-amber-400 mr-2" size={20} />
        <span className="text-slate-400 text-sm">Chargement du stock...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-400 rounded-xl p-4 text-sm flex items-center gap-2">
          <AlertCircle size={16} />
          {error}
        </div>
      )}

      {/* Statistiques */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: 'Produits', value: stockItems.length, color: 'text-white', sub: 'articles total' },
          { label: 'Valeur Totale', value: formatCurrency(totalValue), color: 'text-amber-400', sub: 'en stock' },
          { label: 'Alertes', value: alerts, color: alerts > 0 ? 'text-amber-400' : 'text-emerald-400', sub: 'à surveiller' },
          { label: 'Épuisés', value: outOfStock, color: 'text-red-400', sub: 'rupture de stock' },
        ].map(stat => (
          <div key={stat.label} className="bg-slate-900 border border-slate-800/50 rounded-2xl p-4">
            <p className="text-slate-500 text-xs font-medium mb-1">{stat.label}</p>
            <p className={`${stat.color} font-bold text-xl`}>{stat.value}</p>
            <p className="text-slate-600 text-xs">{stat.sub}</p>
          </div>
        ))}
      </div>

      {/* Tableau du stock */}
      <div className="bg-slate-900 border border-slate-800/50 rounded-2xl overflow-hidden">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 px-6 py-4 border-b border-slate-800/50">
          <h3 className="text-white font-semibold flex items-center gap-2">
            <Package size={18} className="text-amber-400" />
            Inventaire {isHotel ? 'Hôtel' : isVip ? 'VIP' : isBar ? 'Bar & Lounge' : 'Quintana SKY'}
          </h3>
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className="relative flex-1 sm:flex-none">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input 
                value={search} 
                onChange={e => setSearch(e.target.value)} 
                placeholder="Rechercher..." 
                className="w-full sm:w-48 h-9 pl-9 pr-3 bg-slate-800 border border-slate-700/50 rounded-xl text-slate-300 placeholder-slate-500 text-sm focus:outline-none focus:border-amber-500/50" 
              />
            </div>
            <select 
              value={filterStatus} 
              onChange={e => setFilterStatus(e.target.value)} 
              className="h-9 px-3 bg-slate-800 border border-slate-700/50 rounded-xl text-slate-300 text-sm focus:outline-none"
            >
              <option value="all">Tous</option>
              <option value="disponible">Disponible</option>
              <option value="faible">Faible</option>
              <option value="epuise">Épuisé</option>
            </select>
            {userIsAdmin && !isVip && (
              <Button icon={<Plus size={16} />} onClick={openCreateModal}>
                Ajouter
              </Button>
            )}
          </div>
        </div>
        <DataTable data={filteredItems} columns={columns} />
      </div>

      {/* Modal de création/modification */}
      <Modal
        isOpen={showModal} 
        onClose={() => { setShowModal(false); resetForm(); }} 
        title={editItem ? 'Modifier le produit et le stock' : 'Ajouter un produit au stock'}
      >
        <div className="space-y-4">
          <Input
            label="Nom du produit"
            value={form.product_name}
            onChange={e => setForm({...form, product_name: e.target.value})}
            disabled={Boolean(editItem && !isHotel)}
            placeholder="Ex: Serviette, Savon, Produit..."
          />
          <Select
            label="Catégorie"
            value={form.categorie}
            onChange={e => setForm({...form, categorie: e.target.value})}
            disabled={Boolean(editItem && !isHotel)}
            options={[...new Set([...categories, ...(form.categorie ? [form.categorie] : [])])].map(c => ({ value: c, label: c }))}
          />
          <Input
            label="Prix unitaire (MGA)"
            type="number"
            min="0"
            step="1"
            value={form.prix}
            onChange={e => setForm({...form, prix: Number(e.target.value) || 0})}
            disabled={Boolean(editItem && !isHotel)}
            placeholder="0"
          />

          <div className="grid grid-cols-2 gap-4">
            <Input 
              label="Quantité" 
              type="number" 
              min="0"
              step={isHotel || isVip ? '1' : 'any'}
              value={form.quantite} 
              onChange={e => setForm({...form, quantite: isHotel || isVip ? Math.max(0, Math.floor(Number(e.target.value) || 0)) : Number(e.target.value) || 0})}
              placeholder="0" 
            />
            <Select 
              label="Unité" 
              value={form.unite} 
              onChange={e => setForm({...form, unite: e.target.value})} 
              disabled={Boolean(editItem && !isHotel)}
              options={uniteOptions} 
            />
          </div>

          <Input 
            label="Seuil minimum d'alerte" 
            type="number" 
            min="0"
            step="1"
            value={form.seuil_minimum} 
            onChange={e => setForm({...form, seuil_minimum: Math.max(0, Math.floor(Number(e.target.value) || 0))})}
            disabled={Boolean(editItem && !isHotel)}
            placeholder="5" 
          />
          {editItem && !isHotel && (
            <p className="text-xs text-slate-400">Dans ce module, seule la quantité de stock est modifiée.</p>
          )}

          <div className="flex gap-3 pt-2">
            <Button variant="secondary" onClick={() => { setShowModal(false); resetForm(); }} className="flex-1">
              Annuler
            </Button>
            <Button onClick={handleSubmit} className="flex-1" disabled={loading}>
              {loading ? 'Enregistrement...' : (editItem ? 'Mettre à jour' : 'Ajouter')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

interface CaisseManagerProps {
  module: ModuleType;
  categories: string[];
  title?: string;
  gradient?: string;
  pendingOrders?: Array<{
    id: number;
    statut?: string;
    created_by?: number | null;
    client?: string;
    creator?: string;
    table?: string | number;
    total: number;
    created_at?: string;
    nombre_personnes?: number;
    moyen_paiement?: string;
    montant_paye?: number;
    solde_restant?: number;
    items?: Array<{
      id?: number;
      nom?: string;
      product_nom?: string;
      quantite: number;
      prix?: number;
      prix_unitaire?: number;
      cuisson?: string | null;
      envoyer_en_cuisine?: boolean | number;
      statut_cuisine?: string | null;
      statut_service?: string | null;
    }>;
  }>;
  allOrders?: Array<{
    id: number;
    client?: string;
    creator?: string;
    table?: string | number;
    observation?: string;
    location_type?: string;
    hotel_reservation_id?: number | null;
    room_id?: number | null;
    total: number;
    statut?: string;
    moyen_paiement?: string;
    payments?: Array<{
      id?: number;
      moyen_paiement: string;
      montant: number;
      is_reversed?: boolean;
      reversal_of_payment_id?: number | null;
    }>;
    montant_paye?: number;
    solde_restant?: number;
    created_at?: string;
    items?: Array<{ nom?: string; quantite: number; prix?: number; categorie?: string; cuisson?: string | null }>;
  }>;
  additionalPaidOrderIds?: number[];
  onEncaisserCommande?: (orderId: number, payment?: string | BarPaymentAllocation[]) => Promise<void> | void;
  onUpdateOrderStatus?: (orderId: number, status: 'EN_COURS') => Promise<void> | void;
  onUpdateOrderItemStatus?: (itemId: number, status: 'PRETE' | 'SERVIE', requiresPreparation?: boolean | number) => Promise<void> | void;
  onInvoiceOrder?: (orderId: number) => void;
  onCloseAllOrders?: (orderIds: number[]) => Promise<void> | void;
  onRefresh?: () => Promise<void> | void;
  onCreateBarOrder?: () => void;
  onHideOrder?: (orderId: number) => Promise<void> | void;
  onCorrectOrderPayment?: (orderId: number) => Promise<void> | void;
  onHideHotelSale?: (transaction: { reference_id: number | null; ref_flux_global: string | null }) => Promise<void> | void;
}

const getHotelCashRegisterSnapshot = (transactions: FinancialTransaction[]) => {
  const isClosedTransaction = (transaction: FinancialTransaction) =>
    transaction.cloturee === true || Number(transaction.cloturee) === 1;
  const openTransactions = transactions.filter((transaction) => !isClosedTransaction(transaction));
  if (openTransactions.length > 0) {
    return { transactions: openTransactions, isClosed: false };
  }

  const closedTransactions = transactions.filter(isClosedTransaction);
  if (closedTransactions.length === 0) {
    return { transactions: [], isClosed: false };
  }

  const latestCloseTime = Math.max(...closedTransactions.map((transaction) => {
    const closeTime = transaction.cloture_at ? new Date(transaction.cloture_at).getTime() : 0;
    return Number.isNaN(closeTime) ? 0 : closeTime;
  }));
  const latestCloseBatch = closedTransactions.filter((transaction) => {
    const closeTime = transaction.cloture_at ? new Date(transaction.cloture_at).getTime() : 0;
    return (Number.isNaN(closeTime) ? 0 : closeTime) === latestCloseTime;
  });

  return { transactions: latestCloseBatch, isClosed: true };
};

const isPaidOrder = (order: { statut?: string }) => {
  const status = (order.statut || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
  return ['ENCAISSEE', 'PAYE', 'PAYEE', 'CLOTUREE'].includes(status);
};

const isCancelledOrder = (order: { statut?: string }) => (order.statut || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .toUpperCase() === 'ANNULEE';

const isServedOrder = (order: { statut?: string }) => (order.statut || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .toUpperCase() === 'SERVIE';

const getOrderPaymentTotals = (orders: NonNullable<CaisseManagerProps['allOrders']>) => {
  const totals = new Map<string, number>();
  orders.forEach((order) => {
    const activePayments = (order.payments || []).filter((payment) =>
      Number(payment.montant) > 0 && !payment.is_reversed && !payment.reversal_of_payment_id
    );
    if (activePayments.length > 0) {
      activePayments.forEach((payment) => {
        const method = String(payment.moyen_paiement || '').trim().toUpperCase() || 'ESPECES';
        totals.set(method, (totals.get(method) || 0) + Number(payment.montant));
      });
      return;
    }

    const method = String(order.moyen_paiement || 'ESPECES').trim().toUpperCase();
    totals.set(method, (totals.get(method) || 0) + Number(order.total || 0));
  });
  return totals;
};

export const CaisseManager: React.FC<CaisseManagerProps> = ({ module, categories, title, gradient = 'from-amber-500 to-orange-500', pendingOrders = [], allOrders = [], additionalPaidOrderIds = [], onEncaisserCommande, onUpdateOrderStatus, onUpdateOrderItemStatus, onInvoiceOrder, onCloseAllOrders, onRefresh, onCreateBarOrder, onHideOrder, onCorrectOrderPayment, onHideHotelSale }) => {
  const { state, dispatch, getModuleStock, getModuleCaisseSolde } = useHDA();
  const connectedUser = AuthService.getCurrentUser();
  const connectedUserId = Number(connectedUser?.id_admin ?? connectedUser?.id);
  const [showModal, setShowModal] = useState(false);
  const [orderToHide, setOrderToHide] = useState<number | null>(null);
  const [hotelSaleToHide, setHotelSaleToHide] = useState<{ reference_id: number | null; ref_flux_global: string | null } | null>(null);
  const [isHidingOrder, setIsHidingOrder] = useState(false);
  const [form, setForm] = useState({ type: 'entree', montant: 0, description: '', categorie: categories[0] });
  const [backendTransactions, setBackendTransactions] = useState<FinancialTransaction[]>([]);
  const [hotelLedgerTransactions, setHotelLedgerTransactions] = useState<FinancialTransaction[]>([]);
  const [hotelTransactionsAreClosed, setHotelTransactionsAreClosed] = useState(false);
  const [moduleStockSummary, setModuleStockSummary] = useState<{ entrees: number; sorties: number; solde: number } | null>(null);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [currentBarSession, setCurrentBarSession] = useState<BarSession | null>(null);
  const [isClosingBarSession, setIsClosingBarSession] = useState(false);
  const [showCloseOrdersModal, setShowCloseOrdersModal] = useState(false);
  const [isClosingOrders, setIsClosingOrders] = useState(false);
  const [closeOrdersError, setCloseOrdersError] = useState<string | null>(null);
  const [showCloseHotelModal, setShowCloseHotelModal] = useState(false);
  const [isClosingHotel, setIsClosingHotel] = useState(false);
  const [transactionsRefreshTrigger, setTransactionsRefreshTrigger] = useState(0);
  const [processingOrderId, setProcessingOrderId] = useState<number | null>(null);
  const [processingItemId, setProcessingItemId] = useState<number | null>(null);
  const [paymentOrderId, setPaymentOrderId] = useState<number | null>(null);

  const isVip = module === 'vip';
  const isBar = module === 'bar' || isVip;
  const isRestaurant = module === 'restaurant';
  const isOrderRegister = isBar || isRestaurant;
  const paidOrders = allOrders.filter(isPaidOrder);
  const paidOrderIds = [...new Set([...paidOrders.map((order) => Number(order.id)), ...additionalPaidOrderIds.map(Number)])];
  const isRoomChargeOrder = (order: { observation?: string; location_type?: string; hotel_reservation_id?: number | null; room_id?: number | null }) =>
    String(order.observation || '').trim().toUpperCase() === 'CHAMBRE'
    || String(order.location_type || '').trim().toUpperCase() === 'CHAMBRE'
    || Number(order.hotel_reservation_id) > 0
    || Number(order.room_id) > 0;
  const unpaidOrders = allOrders.filter((order) => !isPaidOrder(order) && !isCancelledOrder(order) && !isRoomChargeOrder(order));
  const ordersReadyToPay = pendingOrders.filter((order) => String(order.statut || '').toUpperCase() === 'SERVIE');
  const nextUnpaidOrder = unpaidOrders[0];
  const nextUnpaidOrderCanBePaid = nextUnpaidOrder ? isServedOrder(nextUnpaidOrder) : false;
  const paymentOrder = allOrders.find((order) => order.id === paymentOrderId) ?? null;
  const getOrderPaymentDetails = (order: NonNullable<CaisseManagerProps['allOrders']>[number]) => {
    const labels: Record<string, string> = {
      ESPECES: 'Espèces', CREDIT: 'Crédit', TPE: 'TPE',
      ORANGE_MONEY: 'Orange Money', MVOLA: 'MVola', GRATUIT: 'Gratuit',
    };
    const totals = new Map<string, number>();
    (order.payments || [])
      .filter((payment) => Number(payment.montant) > 0 && !payment.is_reversed && !payment.reversal_of_payment_id)
      .forEach((payment) => {
        const method = String(payment.moyen_paiement || '').toUpperCase();
        if (method) totals.set(method, (totals.get(method) || 0) + Number(payment.montant));
      });
    if (totals.size) {
      return [...totals.entries()]
        .map(([method, amount]) => `${labels[method] || method} ${formatCurrency(amount)}`)
        .join(' · ');
    }
    const legacyMethod = String(order.moyen_paiement || '').toUpperCase();
    return legacyMethod && legacyMethod !== 'MIXTE' ? labels[legacyMethod] || order.moyen_paiement : '';
  };
  // const isHebergement = module === 'hebergement'; // COMMENTED OUT
  const isHebergement = false; // Disabled
  const isHotel = module === 'hotel';
  const isBackendCaisse = module === 'restaurant' /* || module === 'hebergement' */ || module === 'hotel' || isBar; // COMMENTED OUT hebergement
  const transactionTitle = isVip
    ? 'Transactions VIP'
    : isBar
    ? 'Transactions Bar'
    : isHebergement
      ? 'Transactions Hébergement'
      : isHotel
        ? 'Transactions Hôtel'
        : isRestaurant
          ? 'Transactions Restaurant'
          : 'Transactions Quintana SKY';

  useEffect(() => {
    if (!isBackendCaisse) return;

    Promise.all([
      financeService.getTransactions({ module: module.toUpperCase(), include_closed: isHotel }),
      financeService.getFinancialStats(),
    ])
      .then(([transactions, stats]) => {
        if (isHotel) {
          const snapshot = getHotelCashRegisterSnapshot(transactions);
          setHotelLedgerTransactions(transactions);
          setBackendTransactions(snapshot.transactions);
          setHotelTransactionsAreClosed(snapshot.isClosed);
        } else {
          setBackendTransactions(transactions);
        }
        const summary = stats.modules.find((item) => item.module.toLowerCase() === module.toLowerCase());
        setModuleStockSummary(summary || null);
        setBackendError(null);
      })
      .catch(() => setBackendError('Impossible de charger les données de la caisse.'));
  }, [isBackendCaisse, isHotel, module]);

  useEffect(() => {
    if (!isBar) return;

    const currentUser = AuthService.getCurrentUser();
    if (!currentUser?.id) return;

    barService.getBarOpenSessions()
      .then((sessions) => {
        const session = sessions.find((item) => Number(item.user_id) === Number(currentUser.id));
        setCurrentBarSession(session || null);
      })
      .catch(() => setCurrentBarSession(null));
  }, [isBar]);

  const backendEntrees = backendTransactions
    .filter((transaction) => isFinancialInflow(transaction.type_flux))
    .reduce((total, transaction) => total + Number(transaction.montant), 0);
  const backendSorties = backendTransactions
    .filter((transaction) => isFinancialOutflow(transaction.type_flux))
    .reduce((total, transaction) => total + Number(transaction.montant), 0);
  const hotelTotalEntrees = hotelLedgerTransactions
    .filter((transaction) => isFinancialInflow(transaction.type_flux))
    .reduce((total, transaction) => total + Number(transaction.montant || 0), 0);
  const hotelTotalSorties = hotelLedgerTransactions
    .filter((transaction) => isFinancialOutflow(transaction.type_flux))
    .reduce((total, transaction) => total + Number(transaction.montant || 0), 0);
  const hotelSupplierOutflow = moduleStockSummary
    ? Number(moduleStockSummary.sorties || 0)
    : hotelTotalSorties;
  const localCaisse = getModuleCaisseSolde(module);
  // Hôtel : la carte reflète la caisse ouverte (transactions non clôturées) ; le résumé
  // global /finance/summary inclut aussi les opérations déjà clôturées.
  const sortiesStock = moduleStockSummary && !isHotel && !isOrderRegister
    ? Number(moduleStockSummary.sorties)
    : backendSorties;
  // La caisse Bar/Restaurant affiche uniquement les opérations depuis la
  // dernière clôture. Le résumé Finance et l'inventaire incluent l'historique.
  const restaurantSalesTotal = backendEntrees;
  const solde = isHotel
    ? hotelTotalEntrees - hotelSupplierOutflow
    : isBackendCaisse ? (isRestaurant ? restaurantSalesTotal : backendEntrees) - sortiesStock : localCaisse.solde;
  const entrees = isBackendCaisse
    ? (isHotel
      ? hotelTotalEntrees
      : isOrderRegister
        ? restaurantSalesTotal
        : Math.max(Number(moduleStockSummary?.entrees || 0), backendEntrees))
    : localCaisse.entrees;
  const sorties = isHotel ? hotelSupplierOutflow : isBackendCaisse ? sortiesStock : localCaisse.sorties;

  // Récupération des commandes payées avec extraction sécurisée du montant
  const restaurantOrders = (state.orders || state.commandes || []).filter(
    (o: any) => (o.module === 'restaurant' || !o.module) && (o.statut === 'Payée' || o.status === 'payee' || o.status === 'payée')
  );

  const orderTransactions = restaurantOrders.map((o: any) => ({
    type: 'entree',
    montant: o.montant || o.total || o.price || o.prix || 0,
    description: `Encaissement ${o.table ? 'Table ' + o.table : 'Commande'}`,
    categorie: 'Ventes Quintana SKY',
    userName: o.userName || 'Caisse',
    heure: o.heure || o.createdAt || new Date().toISOString()
  }));

  // Exclure les données factices/par défaut du state initial
  const dummyDescriptions = ['Service dîner gala', 'Déjeuner groupe - 15 couverts', 'Approvisionnement fruits de mer'];
  const manualTransactions = (state.transactions || []).filter((t: any) => 
    t.module === 'restaurant' && !dummyDescriptions.includes(t.description)
  );

  // Combinaison et tri pour afficher les plus récents en premier (pile/file descendants)
  const allRestaurantTransactions = [...orderTransactions, ...manualTransactions].sort((a: any, b: any) => {
    const dateA = new Date(a.heure || a.createdAt || 0).getTime();
    const dateB = new Date(b.heure || b.createdAt || 0).getTime();
    return dateB - dateA;
  });

  const handleSubmit = async () => {
    if (!form.description || !form.montant) return;

    if (isBackendCaisse) {
      try {
        const transaction = await financeService.createTransaction({
          module: module.toUpperCase(),
          type_flux: form.type === 'entree' ? 'ENTREE' : 'SORTIE',
          montant: form.montant,
          description: `${form.categorie} - ${form.description}`,
        });
        const [transactions, stats] = await Promise.all([
          financeService.getTransactions({ module: module.toUpperCase(), include_closed: isHotel }),
          financeService.getFinancialStats(),
        ]);
        if (isHotel) {
          setHotelLedgerTransactions(transactions);
          const snapshot = getHotelCashRegisterSnapshot(transactions);
          setBackendTransactions(snapshot.transactions.length ? snapshot.transactions : [transaction]);
          setHotelTransactionsAreClosed(snapshot.isClosed);
        } else {
          setBackendTransactions(transactions.length ? transactions : [transaction]);
        }
        const summary = stats.modules.find((item) => item.module.toLowerCase() === module.toLowerCase());
        setModuleStockSummary(summary || null);
        setBackendError(null);
      } catch {
        setBackendError('Impossible d’enregistrer la transaction.');
        return;
      }
      setShowModal(false);
      setForm({ type: 'entree', montant: 0, description: '', categorie: categories[0] });
      return;
    }

    dispatch({
      type: 'ADD_TRANSACTION',
      payload: {
        ...form,
        type: form.type as 'entree' | 'sortie',
        userId: state.currentUser.id,
        userName: `${state.currentUser.prenom} ${state.currentUser.nom}`,
        module,
      }
    });
    setShowModal(false);
    setForm({ type: 'entree', montant: 0, description: '', categorie: categories[0] });
  };

  const transactions = isBackendCaisse
    ? backendTransactions.map((transaction) => ({
        type: isFinancialInflow(transaction.type_flux) ? 'entree' : 'sortie',
        montant: transaction.montant,
        description: transaction.description,
        categorie: transaction.module,
        userName: 'Système',
        heure: transaction.created_at,
        moyen_paiement: transaction.reservation_moyen_paiement || transaction.moyen_paiement,
        pdj_inclus: transaction.pdj_inclus,
        reservation_client: [transaction.reservation_client_prenom, transaction.reservation_client_nom].filter(Boolean).join(' '),
        reservation_room: transaction.reservation_room_numero,
        is_reservation: String(transaction.ref_flux_global || '').includes('RESERVATION-'),
        reference_id: transaction.reference_id,
        ref_flux_global: transaction.ref_flux_global,
      }))
    : allRestaurantTransactions;

  const confirmHideOrder = async () => {
    if (orderToHide === null || !onHideOrder || isHidingOrder) return;
    setIsHidingOrder(true);
    try {
      await onHideOrder(orderToHide);
      setOrderToHide(null);
    } catch (error) {
      console.error('Erreur masquage commande Restaurant:', error);
      setBackendError('Impossible de supprimer cette commande des historiques.');
    } finally {
      setIsHidingOrder(false);
    }
  };

  const confirmHideHotelSale = async () => {
    if (!hotelSaleToHide || !onHideHotelSale || isHidingOrder) return;
    setIsHidingOrder(true);
    try {
      await onHideHotelSale(hotelSaleToHide);
      const ref = hotelSaleToHide.ref_flux_global;
      const reservationId = String(ref || '').match(/^HOTEL-RESERVATION-(\d+)-/)?.[1];
      const minibarId = String(ref || '').match(/^HOTEL-MINIBAR-(\d+)$/)?.[1];
      const isSameHiddenSale = (row: FinancialTransaction) => {
        const rowRef = String(row.ref_flux_global || '');
        if (reservationId) return rowRef.startsWith(`HOTEL-RESERVATION-${reservationId}-`);
        if (minibarId) return rowRef === `HOTEL-MINIBAR-${minibarId}`;
        return rowRef !== ref;
      };
      setBackendTransactions((rows) => rows.filter(isSameHiddenSale));
      setHotelLedgerTransactions((rows) => rows.filter(isSameHiddenSale));
      setHotelSaleToHide(null);
    } catch (error) {
      console.error('Erreur masquage vente Hôtel:', error);
      setBackendError('Impossible de masquer cette vente Hôtel.');
    } finally {
      setIsHidingOrder(false);
    }
  };

  const handleEncaisserCommande = async (orderId: number, payment?: string | BarPaymentAllocation[]) => {
    if (onEncaisserCommande) {
      setProcessingOrderId(orderId);
      try {
        await onEncaisserCommande(orderId, payment);
        setTransactionsRefreshTrigger((version) => version + 1);
        if (isBackendCaisse) {
          try {
            const [txs, stats] = await Promise.all([
              financeService.getTransactions({ module: module.toUpperCase() }),
              financeService.getFinancialStats(),
            ]);
            setBackendTransactions(txs);
            const summary = stats.modules.find((item) => item.module.toLowerCase() === module.toLowerCase());
            setModuleStockSummary(summary || null);
          } catch (err) {
            console.warn('Failed to refresh backend caisse after encaissement:', err);
          }
        }
      } finally {
        setProcessingOrderId(null);
      }
    }
  };

  const updatePendingOrderStatus = async (orderId: number) => {
    if (!onUpdateOrderStatus) return;
    setProcessingOrderId(orderId);
    try {
      await onUpdateOrderStatus(orderId, 'EN_COURS');
      setBackendError(null);
    } catch (error) {
      setBackendError(error instanceof Error ? error.message : 'Impossible de démarrer la commande.');
    } finally {
      setProcessingOrderId(null);
    }
  };

  const updatePendingOrderItemStatus = async (
    itemId: number,
    status: 'PRETE' | 'SERVIE',
    requiresPreparation?: boolean | number,
  ) => {
    if (!onUpdateOrderItemStatus) return;
    setProcessingItemId(itemId);
    try {
      await onUpdateOrderItemStatus(itemId, status, requiresPreparation);
      setBackendError(null);
    } catch (error) {
      setBackendError(error instanceof Error ? error.message : 'Impossible de mettre à jour l’article.');
    } finally {
      setProcessingItemId(null);
    }
  };

  const handlePrintAllOrders = () => {
    const printWindow = window.open('', '_blank', 'width=420,height=720');
    if (!printWindow) return;

    const connectedCashier = [AuthService.getCurrentUser()?.prenom, AuthService.getCurrentUser()?.nom].filter(Boolean).join(' ') || AuthService.getCurrentUser()?.email || 'Utilisateur connecté';
    const generatedAt = new Date().toLocaleString('fr-FR');
    const total = allOrders.reduce((sum, order) => sum + Number(order.total || 0), 0);
    const allItems = allOrders.flatMap((order) => order.items || []);
    const sales = new Map<string, { sold: number; net: number; category: string }>();
    allItems.forEach((item) => {
      const name = item.nom || 'Article';
      const sold = Number(item.quantite || 0);
      const net = sold * Number(item.prix || 0);
      const existing = sales.get(name) || { sold: 0, net: 0, category: item.categorie || 'Bar' };
      sales.set(name, { sold: existing.sold + sold, net: existing.net + net, category: existing.category });
    });
    const categories = new Map<string, { sold: number; total: number }>();
    sales.forEach((sale) => {
      const category = categories.get(sale.category) || { sold: 0, total: 0 };
      categories.set(sale.category, { sold: category.sold + sale.sold, total: category.total + sale.net });
    });
    const paymentLabels: Record<string, string> = { ESPECES: 'Espèces', CREDIT: 'Crédit', TPE: 'TPE', ORANGE_MONEY: 'Orange Money', MVOLA: 'MVola', GRATUIT: 'Gratuit' };
    const paymentMethods = ['ESPECES', 'CREDIT', 'TPE', 'ORANGE_MONEY', 'MVOLA', 'GRATUIT'];
    const paymentTotals = new Map<string, number>();
    allOrders.forEach((order) => {
      const payment = order.moyen_paiement || 'ESPECES';
      paymentTotals.set(payment, (paymentTotals.get(payment) || 0) + Number(order.total || 0));
    });
    const salesRows = Array.from(sales.entries()).map(([name, sale]) => `<div class="row"><span>${name}</span><span>${sale.sold}</span><span>${formatCurrency(sale.net)}</span><span>${formatCurrency(sale.net)}</span></div>`).join('');
    const categoryRows = Array.from(categories.entries()).map(([name, category]) => `<div class="category"><span>${name}</span><span>${category.sold}</span><strong>${formatCurrency(category.total)}</strong></div>`).join('');
    const paymentRows = paymentMethods.map((payment) => `<div class="row"><span>${paymentLabels[payment]}</span><strong>${formatCurrency(paymentTotals.get(payment) || 0)}</strong></div>`).join('');
    const orderDates = allOrders.map((order) => order.created_at).filter(Boolean).sort();
    const startDate = orderDates[0] ? new Date(orderDates[0]).toLocaleString('fr-FR') : (currentBarSession?.ouverture_at ? new Date(currentBarSession.ouverture_at).toLocaleString('fr-FR') : '-');
    const ticketLines = allItems.length;
    printWindow.document.write(`<!doctype html><html><head><title>${isVip ? 'VIP' : 'Bar'} cash report</title><style>@page{size:80mm auto;margin:4mm}body{font-family:monospace;width:72mm;margin:0;color:#111;font-size:11px}h1{text-align:center;font-size:16px;margin:4px 0 12px}h2{text-align:center;font-size:14px;margin:14px 0 5px}.meta{margin:2px 0}.line{border-bottom:1px dashed #111;margin:7px 0}.row{display:grid;grid-template-columns:minmax(0,1fr) 34px 68px 68px;gap:3px;border-bottom:1px dotted #aaa;padding:2px 0}.row span:last-child,.row strong{text-align:right}.category{display:grid;grid-template-columns:minmax(0,1fr) 34px 68px;gap:3px;border-bottom:1px dotted #aaa;padding:2px 0}.category span:last-child,.category strong{text-align:right}.total{display:flex;justify-content:space-between;font-weight:bold;font-size:13px;margin-top:4px}.summary{display:flex;justify-content:space-between;padding:2px 0}</style></head><body><h1>${isVip ? 'Rapport caisse VIP' : 'Rapport caisse Bar'}</h1><p class="meta">Caissier : <strong>${connectedCashier}</strong></p><p class="meta">Terminal : ${isVip ? 'VIP' : 'BAR'}-${currentBarSession?.id || 'CAISSE'}<br>Sequence : ${allOrders.length}<br>Start Date : ${startDate}<br>End Date : ${generatedAt}</p><div class="line"></div><h2>Sales</h2><div class="row"><strong>Name</strong><strong>Sold</strong><strong>Net</strong><strong>Total</strong></div>${salesRows || '<p>Aucune vente.</p>'}<div class="line"></div><div class="total"><span>Total</span><span>${formatCurrency(total)}</span></div><h2>Product Categories</h2><div class="category"><strong>Name</strong><strong>Sold</strong><strong>Total</strong></div>${categoryRows || '<p>Aucune catégorie.</p>'}<div class="line"></div><div class="total"><span>Total</span><span>${formatCurrency(total)}</span></div><h2>Lines Removed</h2><div class="category"><span>${connectedCashier}</span><span>0</span><strong>${formatCurrency(0)}</strong></div><h2>Taxes</h2><div class="category"><span>Tax Exempt</span><span></span><strong>${formatCurrency(total)}</strong></div><div class="line"></div><h2>Payments</h2><div class="category"><strong>Type</strong><span></span><strong>Total</strong></div>${paymentRows || '<div class="row"><span>Aucun paiement</span><span></span><strong>AR0</strong></div>'}<div class="line"></div><div class="total"><span>Total</span><span>${formatCurrency(total)}</span></div><h2>SUMMARY</h2><div class="summary"><span>Tickets</span><strong>${allOrders.length}</strong></div><div class="summary"><span>Ticket Lines</span><strong>${ticketLines}</strong></div><div class="summary"><span>Payments</span><strong>${allOrders.length}</strong></div><div class="summary"><span>Net Sales</span><strong>${formatCurrency(total)}</strong></div><div class="summary"><span>Tax</span><strong>${formatCurrency(0)}</strong></div></body></html>`);
    printWindow.document.close();
    Array.from(printWindow.document.querySelectorAll('h2'))
      .filter((heading) => ['Sales', 'Product Categories'].includes(heading.textContent?.trim() || ''))
      .forEach((heading) => {
        (heading as HTMLElement).style.display = 'none';
        let sibling = heading.nextElementSibling;
        while (sibling && sibling.tagName !== 'H2') {
          (sibling as HTMLElement).style.display = 'none';
          sibling = sibling.nextElementSibling;
        }
      });
    printWindow.focus();
    printWindow.print();
  };

  const handlePrintDailyOrderDetails = () => {
    const currentUser = AuthService.getCurrentUser();
    const cashier = [currentUser?.prenom, currentUser?.nom].filter(Boolean).join(' ') || currentUser?.email || 'Utilisateur connecté';
    const terminal = isBar && currentBarSession?.id ? `${isVip ? 'VIP' : 'BAR'}-${currentBarSession.id}` : `${module.toUpperCase()}-CAISSE`;
    printOrderReceipts(paidOrders.map((order) => ({
      module: isVip ? 'VIP' : isBar ? 'BAR' : 'RESTAURANT',
      orderId: order.id,
      client: order.client || 'Client anonyme',
      table: order.table ?? '—',
      date: order.created_at,
      cashier,
      terminal,
      paymentMethod: order.moyen_paiement,
      items: (order.items || []).map((item) => ({
        name: `${item.nom || 'Article'}${item.cuisson ? ` (${item.cuisson})` : ''}`,
        quantity: Number(item.quantite) || 0,
        unitPrice: Number(item.prix) || 0,
      })),
      total: Number(order.total) || 0,
    })));
  };

  const handleCloseBarSession = async () => {
    if (!currentBarSession) return;
    if (unpaidOrders.length > 0) {
      setBackendError('Encaissez toutes les commandes avant de clôturer la caisse.');
      return;
    }

    const finalAmount = window.prompt('Indiquez le fond final de la caisse (MGA) :', String(Math.max(0, Math.round(solde))));
    if (finalAmount === null) return;

    const fondFinal = Number(finalAmount);
    if (!Number.isFinite(fondFinal) || fondFinal < 0) {
      setBackendError('Le fond final doit être un montant positif.');
      return;
    }

    const printWindow = openPrintWindow();
    let reportPrintingStarted = false;
    try {
      setIsClosingBarSession(true);
      if (paidOrders.length > 0) {
        if (!onCloseAllOrders) throw new Error('Impossible d’archiver les commandes encaissées avant la clôture.');
        await onCloseAllOrders(paidOrders.map((order) => order.id));
      }
      await barService.closeBarSession({ session_id: currentBarSession.id, fond_final: fondFinal });
      reportPrintingStarted = handlePrintClosingReport(fondFinal, printWindow);
      setCurrentBarSession(null);
      setBackendTransactions([]);
      setForm({ type: 'entree', montant: 0, description: '', categorie: categories[0] });
      await onRefresh?.();
      setBackendError(null);
      window.alert(`La caisse ${isVip ? 'VIP' : 'Bar & Lounge'} a été clôturée.`);
    } catch (error: any) {
      if (!reportPrintingStarted) printWindow?.close();
      setBackendError(error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || 'Impossible de clôturer la caisse.');
    } finally {
      setIsClosingBarSession(false);
    }
  };

  const handlePrintClosingReport = (closedFund?: number, target?: Window | null) => {
    const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;',
    } as Record<string, string>)[character] || character);
    const connectedCashier = [AuthService.getCurrentUser()?.prenom, AuthService.getCurrentUser()?.nom].filter(Boolean).join(' ') || AuthService.getCurrentUser()?.email || 'Utilisateur connecté';
    const generatedAt = new Date().toLocaleString('fr-FR');
    const reportOrders = paidOrders;
    const orderDates = reportOrders.map((order) => order.created_at).filter(Boolean).sort();
    const startDate = orderDates[0] ? new Date(orderDates[0]).toLocaleString('fr-FR') : '-';
    const terminal = isBar && currentBarSession?.id ? `${isVip ? 'VIP' : 'BAR'}-${currentBarSession.id}` : `${module.toUpperCase()}-CAISSE`;
    const paymentTotals = getOrderPaymentTotals(reportOrders);
    const total = Array.from(paymentTotals.values()).reduce((sum, amount) => sum + amount, 0);
    const paymentLabels: Record<string, string> = {
      ESPECES: 'Espèces', CREDIT: 'Crédit', TPE: 'TPE',
      ORANGE_MONEY: 'Orange Money', MVOLA: 'MVola', GRATUIT: 'Gratuit',
    };
    const paymentMethods = [
      'ESPECES', 'CREDIT', 'TPE', 'ORANGE_MONEY', 'MVOLA', 'GRATUIT',
      ...Array.from(paymentTotals.keys()).filter((method) =>
        !['ESPECES', 'CREDIT', 'TPE', 'ORANGE_MONEY', 'MVOLA', 'GRATUIT'].includes(method)
      ),
    ];
    const paymentRows = paymentMethods.map((payment) =>
      `<div class="row"><span>${escapeHtml(paymentLabels[payment] || payment)}</span><strong>${formatCurrency(paymentTotals.get(payment) || 0)}</strong></div>`
    ).join('');
    const openingDate = currentBarSession?.ouverture_at
      ? new Date(currentBarSession.ouverture_at).toLocaleString('fr-FR')
      : startDate;
    const expectedCash = Number(currentBarSession?.fond_initial || 0) + (paymentTotals.get('ESPECES') || 0);
    const finalFund = closedFund ?? currentBarSession?.fond_final;
    const variance = finalFund === undefined ? undefined : finalFund - expectedCash;
    const cashControl = finalFund === undefined ? '' : `
      <div class="separator"></div>
      <div class="row"><span>Fond initial</span><strong>${formatCurrency(Number(currentBarSession?.fond_initial || 0))}</strong></div>
      <div class="row"><span>Fond final</span><strong>${formatCurrency(finalFund)}</strong></div>
      <div class="row"><span>Écart caisse</span><strong>${formatCurrency(variance || 0)}</strong></div>`;
    const report = `<h1>Résumé de clôture</h1><p class="center"><strong>Caisse ${isVip ? 'VIP' : isBar ? 'Bar & Lounge' : 'Restaurant'}</strong></p><p class="meta">Caissier : ${escapeHtml(connectedCashier)}<br>Terminal : ${escapeHtml(terminal)}<br>Début : ${escapeHtml(openingDate)}<br>Clôture : ${escapeHtml(generatedAt)}</p><div class="separator"></div><h2>Totaux par mode de paiement</h2>${paymentRows}<div class="separator"></div><div class="total"><span>Total encaissé</span><strong>${formatCurrency(total)}</strong></div><div class="row"><span>Commandes</span><strong>${reportOrders.length}</strong></div>${cashControl}`;
    const reportWithLogo = `<div class="logo-wrap"><img class="logo" src="/logo.jpeg" alt="HDA" /></div>${report}`;
    return printThermal('Résumé de clôture', reportWithLogo, {
      css: '@page{size:80mm auto;margin:4mm}.logo-wrap{width:68mm;max-width:100%;height:auto;overflow:visible;margin:0 auto 2mm}.logo{display:block;width:68mm;max-width:100%;height:auto;margin:0 auto;object-fit:contain;filter:none}body{font-family:monospace;width:72mm;margin:0;color:#111;font-size:11px;line-height:1.3}h1{text-align:center;font-size:15px;margin:0 0 8px}h2{font-size:12px;margin:9px 0 4px}.center{text-align:center}.meta{font-size:10px}.separator{border-top:1px dashed #111;margin:7px 0}.row{display:flex;justify-content:space-between;gap:6px;padding:2px 0}.row strong,.total strong{text-align:right}.total{display:flex;justify-content:space-between;font-weight:bold;font-size:13px}',
      target,
    });
  };


  const handlePrintSingleOrder = (order: any) => {
    const currentUser = AuthService.getCurrentUser();
    const connectedCashier = [currentUser?.prenom, currentUser?.nom].filter(Boolean).join(' ') || currentUser?.email || 'Utilisateur connecté';
    const terminal = isBar && currentBarSession?.id ? `${isVip ? 'VIP' : 'BAR'}-${currentBarSession.id}` : `${module.toUpperCase()}-CAISSE`;
    printOrderReceipt({
      module: isVip ? 'VIP' : isBar ? 'BAR' : 'RESTAURANT',
      orderId: order.id,
      client: order.client || 'Client anonyme',
      table: order.table ?? '—',
      date: order.created_at,
      cashier: connectedCashier,
      terminal,
      paymentMethod: order.moyen_paiement,
      items: (order.items || []).map((item: any) => ({
        name: `${item.nom || item.product_nom || 'Article'}${item.cuisson ? ` (${item.cuisson})` : ''}`,
        quantity: Number(item.quantite) || 0,
        unitPrice: Number(item.prix_unitaire ?? item.prix ?? 0),
      })),
      total: Number(order.total) || 0,
    });
  };

  const handlePrintSingleTransaction = (transaction: any) => {
    const printWindow = window.open('', '_blank', 'width=420,height=720');
    if (!printWindow) return;

    const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;',
    } as Record<string, string>)[character] || character);
    const connectedCashier = [AuthService.getCurrentUser()?.prenom, AuthService.getCurrentUser()?.nom].filter(Boolean).join(' ') || AuthService.getCurrentUser()?.email || 'Utilisateur connecté';
    const generatedAt = new Date().toLocaleString('fr-FR');
    const transactionDate = transaction.heure ? new Date(transaction.heure).toLocaleString('fr-FR') : '-';
    const terminal = isBar && currentBarSession?.id ? `${isVip ? 'VIP' : 'BAR'}-${currentBarSession.id}` : `${module.toUpperCase()}-CAISSE`;
    const transactionAmount = Number(transaction.montant || 0);
    const isInflow = transaction.type === 'entree';

    const report = `<h1>Reçu de Transaction</h1><p>Description : ${escapeHtml(transaction.description)}<br>Catégorie : ${escapeHtml(transaction.categorie)}<br>Date : ${escapeHtml(transactionDate)}<br>Caissier : ${escapeHtml(transaction.userName || connectedCashier)}<br>Terminal : ${escapeHtml(terminal)}</p><div class="separator"></div><div class="total">${isInflow ? 'Encaissement' : 'Décaissement'} <strong>${formatCurrency(transactionAmount)}</strong></div><div class="separator"></div><p class="center">Généré le ${escapeHtml(generatedAt)}</p>`;
    printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Reçu Transaction</title><style>@page{size:80mm auto;margin:4mm}body{font-family:monospace;width:72mm;margin:0;color:#111;font-size:10px;line-height:1.3}h1{text-align:center;font-size:14px;margin:0 0 8px}h2{text-align:center;font-size:11px;margin:10px 0 4px}.separator{border-top:1px dashed #111;margin:7px 0}.row{display:grid;gap:3px;padding:2px 0}.row.two{grid-template-columns:minmax(0,1fr) 90px}.row span:last-child{text-align:right}.head{font-weight:bold;border-bottom:1px solid #111}.total{display:flex;justify-content:space-between;font-weight:bold}.total strong{margin-left:auto}.center{text-align:center}</style></head><body>${report}</body></html>`);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  const handleCloseAllOrders = async () => {
    if (!onCloseAllOrders || (allOrders.length === 0 && paidOrderIds.length === 0)) return;
    setCloseOrdersError(null);
    setShowCloseOrdersModal(true);
  };

  const startOrderPayment = (orderId: number) => {
    setCloseOrdersError(null);
    if (isBar) {
      setPaymentOrderId(orderId);
      return;
    }
    void handleEncaisserCommande(orderId);
  };

  const confirmCloseAllOrders = async () => {
    if (!onCloseAllOrders || unpaidOrders.length > 0) {
      setCloseOrdersError('Encaissez toutes les commandes une par une avant de clôturer la caisse.');
      return;
    }

    setIsClosingOrders(true);
    try {
      handlePrintClosingReport();
      await onCloseAllOrders(paidOrderIds);
      setBackendTransactions([]);
      setForm({ type: 'entree', montant: 0, description: '', categorie: categories[0] });
      setTransactionsRefreshTrigger((value) => value + 1);
      await onRefresh?.();
      setShowCloseOrdersModal(false);
      setCloseOrdersError(null);
    } catch (error) {
      setBackendError(error instanceof Error ? error.message : 'Impossible de clôturer les commandes.');
    } finally {
      setIsClosingOrders(false);
    }
  };

  // --- Caisse hôtel : impression globale et clôture des encaissements du jour ---
  const hotelPaymentLabels: Record<string, string> = {
    ESPECES: 'Espèces', TPE: 'TPE', MVOLA: 'MVola', ORANGE_MONEY: 'Orange Money',
    CARTE: 'Carte bancaire', VIREMENT: 'Virement', CREDIT: 'Crédit', GRATUIT: 'Gratuit',
  };

  const handlePrintHotelReport = (titleText = 'Rapport de caisse Hôtel') => {
    const connectedCashier = [AuthService.getCurrentUser()?.prenom, AuthService.getCurrentUser()?.nom].filter(Boolean).join(' ') || AuthService.getCurrentUser()?.email || 'Utilisateur connecté';
    const sorted = [...backendTransactions].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    const inflows = sorted.filter((transaction) => isFinancialInflow(transaction.type_flux));
    const outflows = sorted.filter((transaction) => isFinancialOutflow(transaction.type_flux));
    const totalIn = inflows.reduce((sum, transaction) => sum + Number(transaction.montant || 0), 0);
    const totalOut = outflows.reduce((sum, transaction) => sum + Number(transaction.montant || 0), 0);
    const paymentTotals = new Map<string, number>();
    inflows.forEach((transaction) => {
      const payment = transaction.moyen_paiement || transaction.reservation_moyen_paiement || 'ESPECES';
      paymentTotals.set(payment, (paymentTotals.get(payment) || 0) + Number(transaction.montant || 0));
    });
    const formatTime = (value: string) => (value ? new Date(value).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-');
    const transactionRow = (transaction: FinancialTransaction) => {
      const client = [transaction.reservation_client_prenom, transaction.reservation_client_nom].filter(Boolean).join(' ');
      const room = transaction.reservation_room_numero ? `Ch. ${transaction.reservation_room_numero}` : '';
      const payment = transaction.moyen_paiement || transaction.reservation_moyen_paiement;
      const detail = [formatTime(transaction.created_at), room, client, payment ? hotelPaymentLabels[payment] || payment : ''].filter(Boolean).join(' · ');
      return `<div class="row line"><span>${escapeHtml(transaction.description)}<br><span class="muted">${escapeHtml(detail)}</span></span><span>${formatCurrency(Number(transaction.montant || 0))}</span></div>`;
    };
    const startDate = sorted[0]?.created_at ? new Date(sorted[0].created_at).toLocaleString('fr-FR') : '-';

    const body = `
      ${thermalHeader(titleText, [`Caissier : ${connectedCashier}`, `Du ${startDate}`])}
      <h2>Encaissements (${inflows.length})</h2>
      ${inflows.map(transactionRow).join('') || '<p class="center">Aucun encaissement.</p>'}
      <div class="row total"><span>Total encaissé</span><span>${formatCurrency(totalIn)}</span></div>
      <h2>Par mode de paiement</h2>
      ${Array.from(paymentTotals.entries()).map(([payment, amount]) => `<div class="row"><span>${escapeHtml(hotelPaymentLabels[payment] || payment)}</span><span>${formatCurrency(amount)}</span></div>`).join('') || '<p class="center">-</p>'}
      ${outflows.length ? `<h2>Sorties (${outflows.length})</h2>${outflows.map(transactionRow).join('')}<div class="row total"><span>Total sorties</span><span>${formatCurrency(totalOut)}</span></div>` : ''}
      <div class="box row"><span>Solde</span><span>${formatCurrency(totalIn - totalOut)}</span></div>
      <div class="footer"><p>Opérations : ${sorted.length}</p><p>Signature caissier</p><br><br></div>`;
    return printThermal(titleText, body);
  };

  const confirmCloseHotelCaisse = async () => {
    if (backendTransactions.length === 0) return;
    const ids = backendTransactions.map((transaction) => transaction.id);
    // Impression avant l'appel réseau : une fenêtre ouverte après un await est bloquée.
    handlePrintHotelReport('Clôture de caisse Hôtel');
    setIsClosingHotel(true);
    try {
      await financeService.closeTransactions('HOTEL', ids);
      const [transactions, stats] = await Promise.all([
        financeService.getTransactions({ module: 'HOTEL', include_closed: true }),
        financeService.getFinancialStats(),
      ]);
      const snapshot = getHotelCashRegisterSnapshot(transactions);
      setHotelLedgerTransactions(transactions);
      setBackendTransactions(snapshot.transactions);
      setHotelTransactionsAreClosed(snapshot.isClosed);
      setModuleStockSummary(stats.modules.find((item) => item.module.toLowerCase() === 'hotel') || null);
      setTransactionsRefreshTrigger((value) => value + 1);
      setBackendError(null);
      setShowCloseHotelModal(false);
    } catch (error: any) {
      setBackendError(error?.response?.data?.message || 'Impossible de clôturer la caisse hôtel.');
    } finally {
      setIsClosingHotel(false);
    }
  };

  return (
    <div className="space-y-6">
      <Modal
        isOpen={showCloseOrdersModal}
        onClose={() => { if (!isClosingOrders) { setShowCloseOrdersModal(false); setCloseOrdersError(null); } }}
        title="Clôturer les commandes"
        size="sm"
      >
        <div className="space-y-5">
          <div className="flex gap-3 rounded-xl border border-amber-400/30 bg-amber-400/10 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-400/15 text-amber-300">
              <AlertCircle size={21} />
            </div>
            <div className="min-w-0">
              {unpaidOrders.length > 0 ? (
                <>
                  <p className="font-semibold text-primary">Encaissement requis avant la clôture</p>
                  <p className="mt-1 text-sm leading-relaxed text-secondary">
                    Il reste <strong>{unpaidOrders.length} commande{unpaidOrders.length > 1 ? 's' : ''}</strong> à encaisser. Traitez-les une par une ; l’impression et la clôture seront disponibles après le dernier encaissement.
                  </p>
                </>
              ) : (
                <>
                  <p className="font-semibold text-primary">Imprimer puis clôturer ?</p>
                  <p className="mt-1 text-sm leading-relaxed text-secondary">
                    Un récapitulatif global des paiements sera imprimé avant la clôture des <strong>{paidOrderIds.length} commande{paidOrderIds.length > 1 ? 's' : ''} encaissée{paidOrderIds.length > 1 ? 's' : ''}</strong>.
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-muted">Elles resteront disponibles dans l’historique administrateur.</p>
                </>
              )}
            </div>
          </div>
          {closeOrdersError && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-400">{closeOrdersError}</p>}
          {nextUnpaidOrder && (
            <div className="rounded-xl border border-base bg-surface-2 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-primary">Commande #{nextUnpaidOrder.id} · {nextUnpaidOrder.client || 'Client anonyme'}</p>
                  <p className="mt-1 text-xs text-muted">
                    {nextUnpaidOrder.table ? `Table ${nextUnpaidOrder.table} · ` : ''}
                    {nextUnpaidOrder.statut || 'Statut inconnu'} · {formatCurrency(nextUnpaidOrder.solde_restant ?? nextUnpaidOrder.total)}
                  </p>
                  {!nextUnpaidOrderCanBePaid && (
                    <p className="mt-2 text-xs text-amber-300">Cette commande doit d’abord être marquée « Servie » par le personnel autorisé.</p>
                  )}
                </div>
                {nextUnpaidOrderCanBePaid && onEncaisserCommande && (
                  <Button type="button" size="sm" onClick={() => startOrderPayment(nextUnpaidOrder.id)} className="shrink-0">
                    Encaisser
                  </Button>
                )}
              </div>
              {unpaidOrders.length > 1 && <p className="mt-3 border-t border-base pt-3 text-xs text-muted">Les commandes restantes seront proposées une par une après cet encaissement.</p>}
            </div>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              onClick={() => { setShowCloseOrdersModal(false); setCloseOrdersError(null); }}
              disabled={isClosingOrders}
              className="w-full sm:w-auto"
            >
              {unpaidOrders.length > 0 ? 'Fermer' : 'Annuler'}
            </Button>
            {unpaidOrders.length === 0 && (
              <Button
                type="button"
                onClick={() => void confirmCloseAllOrders()}
                disabled={isClosingOrders}
                className="w-full sm:w-auto"
              >
                <Printer size={16} />
                {isClosingOrders ? 'Clôture...' : 'Imprimer et clôturer'}
              </Button>
            )}
          </div>
        </div>
      </Modal>
      <Modal
        isOpen={showCloseHotelModal}
        onClose={() => { if (!isClosingHotel) setShowCloseHotelModal(false); }}
        title="Clôturer la caisse Hôtel"
        size="sm"
      >
        <div className="space-y-5">
          <div className="flex gap-3 rounded-xl border border-amber-400/30 bg-amber-400/10 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-400/15 text-amber-300">
              <AlertCircle size={21} />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-primary">Imprimer puis clôturer ?</p>
              <p className="mt-1 text-sm leading-relaxed text-secondary">
                Les <strong>{backendTransactions.length} opération{backendTransactions.length > 1 ? 's' : ''}</strong> ({formatCurrency(solde)}) seront retirées de la caisse du jour.
              </p>
              <p className="mt-2 text-xs leading-relaxed text-muted">
                Elles restent enregistrées dans les finances et l’historique.
              </p>
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={() => setShowCloseHotelModal(false)} disabled={isClosingHotel} className="w-full sm:w-auto">
              Annuler
            </Button>
            <Button type="button" onClick={() => void confirmCloseHotelCaisse()} disabled={isClosingHotel} className="w-full sm:w-auto">
              <Printer size={16} />
              {isClosingHotel ? 'Clôture...' : 'Imprimer et clôturer'}
            </Button>
          </div>
        </div>
      </Modal>
      <div className="flex justify-end">
        <div className="flex flex-wrap justify-end gap-2">
          {!isHotel && !isRestaurant && !isBar && (
            <Button icon={<Plus size={16} />} onClick={() => setShowModal(true)}>
              Nouvelle transaction
            </Button>
          )}
        </div>
      </div>

      <div className={isHotel || (isOrderRegister && !isBar && !isRestaurant) ? 'grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.8fr)]' : ''}>
        {/* Caisse Card */}
        {!isBar && !isRestaurant && <CaisseCard
          solde={solde}
          entrees={entrees}
          sorties={sorties}
          title={title || (isVip ? 'Caisse VIP' : isBar ? 'Caisse Bar & Lounge' : 'Caisse')}
          gradient={gradient}
        />}
        {isOrderRegister && (
          <section className="rounded-2xl border border-accent/20 bg-surface p-4 shadow-xl shadow-black/10 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-primary">Commandes de la caisse</h3>
                <p className="mt-1 text-xs text-muted">Impression et clôture globales</p>
              </div>
              <span
                className="flex h-9 min-w-9 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/10 px-2 text-sm font-bold text-accent"
                aria-label={`${allOrders.length} commande${allOrders.length > 1 ? 's' : ''}`}
              >
                {allOrders.length}
              </span>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {onCreateBarOrder && <Button size="md" icon={<Plus size={16} />} onClick={onCreateBarOrder} className="w-full justify-center">Nouvelle commande</Button>}
              <Button size="md" variant="secondary" icon={<Printer size={16} />} onClick={() => handlePrintDailyOrderDetails()} disabled={paidOrders.length === 0} className="w-full justify-center">
              Imprimer les reçus de paiement
              </Button>
              <Button size="md" icon={<LockKeyhole size={16} />} onClick={() => void handleCloseAllOrders()} disabled={!onCloseAllOrders || (allOrders.length === 0 && paidOrderIds.length === 0)} className="w-full justify-center">
                Clôturer toutes
              </Button>
              {currentBarSession && (
                <Button size="md" variant="secondary" icon={<LockKeyhole size={16} />} onClick={() => void handleCloseBarSession()} disabled={isClosingBarSession || unpaidOrders.length > 0} title={unpaidOrders.length > 0 ? 'Encaissez les commandes restantes avant la clôture' : 'Clôturer la session de caisse'} className="w-full justify-center">
                  {isClosingBarSession ? 'Clôture...' : 'Clôturer la caisse'}
                </Button>
              )}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-base/70 pt-4">
              <div className="rounded-xl border border-amber-400/10 bg-amber-400/[0.06] px-3 py-3 text-center">
                <p className="text-xl font-bold text-amber-300">{pendingOrders.length}</p>
                <p className="mt-0.5 text-[11px] font-medium text-muted">À encaisser</p>
              </div>
              <div className="rounded-xl border border-emerald-400/10 bg-emerald-400/[0.06] px-3 py-3 text-center">
                <p className="text-xl font-bold text-emerald-400">{paidOrders.length}</p>
                <p className="mt-0.5 text-[11px] font-medium text-muted">Encaissées</p>
              </div>
            </div>
          </section>
        )}
        {isHotel && (
          <section className="rounded-2xl border border-accent/30 bg-surface p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold text-primary">Caisse du jour</h3>
                <p className="mt-1 text-xs text-muted">Impression et clôture des encaissements</p>
              </div>
              <span className="rounded-full bg-accent/15 px-3 py-1 text-sm font-semibold text-accent">{backendTransactions.length}</span>
            </div>
            <div className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              <Button size="sm" variant="secondary" icon={<Printer size={14} />} onClick={() => handlePrintHotelReport()} disabled={backendTransactions.length === 0} className="justify-center">
                Imprimer tout
              </Button>
              <Button size="sm" icon={<LockKeyhole size={14} />} onClick={() => setShowCloseHotelModal(true)} disabled={backendTransactions.length === 0 || hotelTransactionsAreClosed} className="justify-center">
                Clôturer la caisse
              </Button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-base pt-4 text-center">
              <div>
                <p className="text-lg font-semibold text-emerald-400">{backendTransactions.filter((transaction) => isFinancialInflow(transaction.type_flux)).length}</p>
                <p className="text-[11px] text-muted">Encaissements</p>
              </div>
              <div>
                <p className="text-lg font-semibold text-primary">{backendTransactions.filter((transaction) => isFinancialOutflow(transaction.type_flux)).length}</p>
                <p className="text-[11px] text-muted">Sorties</p>
              </div>
            </div>
          </section>
        )}
      </div>

      <section className="overflow-hidden rounded-2xl border border-base bg-surface shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-base px-4 py-4 sm:px-5">
          <div>
            <h3 className="font-semibold text-primary">{isRestaurant ? 'Suivi et encaissement des commandes' : 'Commandes à encaisser'}</h3>
            <p className="mt-0.5 text-xs text-muted">{isRestaurant ? 'Démarrer, préparer, servir puis encaisser les commandes.' : 'Commandes servies en attente de paiement'}</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-amber-400/20 bg-amber-400/10 px-3 py-1 text-xs font-semibold text-amber-300 tabular-nums">
              {isRestaurant ? `${pendingOrders.length} commandes · ${ordersReadyToPay.length} à encaisser` : `${pendingOrders.length} à encaisser`}
            </span>
            {onRefresh && (
              <button type="button" onClick={() => void onRefresh()} title="Actualiser les commandes" aria-label="Actualiser les commandes" className="flex h-10 w-10 items-center justify-center rounded-xl border border-base bg-surface-2 text-muted transition-colors hover:bg-surface-3 hover:text-primary">
                <RefreshCw size={15} />
              </button>
            )}
          </div>
        </div>
        {pendingOrders.length === 0 ? (
          <div className="flex flex-col items-center px-5 py-10 text-center">
            <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-emerald-400/20 bg-emerald-400/10 text-emerald-300">
              <DollarSign size={20} />
            </span>
            <p className="text-sm font-medium text-primary">Tout est à jour</p>
            <p className="mt-1 text-xs text-muted">{isRestaurant ? 'Aucune commande à traiter ou à encaisser.' : 'Aucune commande servie n’attend d’encaissement.'}</p>
          </div>
        ) : (
          <div className="grid gap-3 p-3 sm:p-4">
            {pendingOrders.map((order) => {
              const paymentLabels: Record<string, string> = {
                CARTE: 'Carte bancaire', TPE: 'TPE', CREDIT: 'Crédit', EURO: 'Euro',
                ORANGE_MONEY: 'Orange Money', MVOLA: 'MVola', DOLLAR: 'Dollar',
                VIREMENT: 'Virement', CHEQUE: 'Chèque', ESPECES: 'Espèces',
              };
              const isProcessing = processingOrderId === order.id;
              const statusLabels: Record<string, string> = {
                EN_ATTENTE: 'En attente',
                EN_COURS: 'En préparation',
                PRETE: 'Prête',
                SERVIE: 'Servie',
              };
              return (
                <article key={order.id} className="rounded-xl border border-base bg-surface-2/60 p-4 transition-colors hover:border-accent/30 sm:p-5">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-accent/10 px-2 py-1 text-[11px] font-bold uppercase tracking-wide text-accent">Commande #{order.id}</span>
                        <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-1 text-[10px] font-semibold text-emerald-300">{statusLabels[String(order.statut || '').toUpperCase()] || 'Servie'}</span>
                        {order.created_at && <span className="inline-flex items-center gap-1 text-[11px] text-muted"><Clock3 size={12} />{new Date(order.created_at).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>}
                      </div>
                      <h4 className="mt-2 truncate text-base font-semibold text-primary">
                        {isRestaurant
                          ? `Client / bénéficiaire : ${order.client || 'Client anonyme'}`
                          : isBar
                            ? `Client : ${order.client || 'Client anonyme'}`
                            : order.client || 'Client anonyme'}
                      </h4>
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                        <span className="inline-flex items-center gap-1.5"><MapPin size={13} />{order.table ? `Table ${order.table}` : 'Sans table'}</span>
                        {(isRestaurant || isBar) && order.creator && <span>Saisie par : {order.creator}</span>}
                        {!!order.nombre_personnes && <span className="inline-flex items-center gap-1.5"><UsersRound size={13} />{order.nombre_personnes} personne{order.nombre_personnes > 1 ? 's' : ''}</span>}
                        {order.moyen_paiement && <span>Paiement prévu : {paymentLabels[order.moyen_paiement] || order.moyen_paiement}</span>}
                      </div>
                      {order.items && order.items.length > 0 && (
                        <div className="mt-4 space-y-2 border-t border-base pt-3">
                          {order.items.map((item, index) => {
                            const unitPrice = Number(item.prix_unitaire ?? item.prix ?? 0);
                            const itemId = item.id;
                            return (
                              <div key={`${order.id}-item-${index}`} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="min-w-0 text-secondary"><span className="mr-2 inline-flex min-w-7 justify-center rounded-md bg-surface-3 px-1.5 py-0.5 font-semibold text-primary tabular-nums">{item.quantite}×</span>{item.nom || item.product_nom || 'Article'}<span className="ml-2 text-muted">{item.statut_service === 'SERVIE' ? 'Servie' : item.statut_cuisine === 'PRETE' ? 'Prête' : 'À préparer'}</span></span>
                                <span className="shrink-0 text-muted tabular-nums">{formatCurrency(unitPrice * Number(item.quantite || 0))}</span>
                                {isRestaurant && onUpdateOrderItemStatus && ['EN_COURS', 'PRETE'].includes(String(order.statut || '').toUpperCase()) && itemId && item.statut_service !== 'SERVIE' && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant={item.statut_cuisine === 'PRETE' ? 'secondary' : 'primary'}
                                    onClick={() => void updatePendingOrderItemStatus(
                                      itemId,
                                      item.statut_cuisine === 'PRETE' ? 'SERVIE' : 'PRETE',
                                      item.envoyer_en_cuisine
                                    )}
                                    disabled={processingItemId !== null}
                                  >
                                    {processingItemId === itemId ? 'Mise à jour…' : item.statut_cuisine === 'PRETE' ? 'Servir' : 'Marquer prête'}
                                  </Button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col gap-3 border-t border-base pt-3 lg:min-w-48 lg:items-end lg:border-0 lg:pt-0">
                      <div className="lg:text-right">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">{isBar ? 'Solde restant' : 'Total à payer'}</p>
                        <p className="mt-0.5 text-xl font-bold text-accent tabular-nums">{formatCurrency(isBar ? order.solde_restant ?? order.total : order.total)}</p>
                      </div>
                      <div className="flex w-full gap-2 lg:w-auto">
                        {isRestaurant && order.statut === 'EN_ATTENTE' && Number(order.created_by) === connectedUserId && connectedUserId > 0 && onUpdateOrderStatus && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => void updatePendingOrderStatus(order.id)}
                            disabled={isProcessing}
                            className="min-h-10 flex-1 lg:flex-none"
                          >
                            {isProcessing ? 'Démarrage…' : 'Démarrer'}
                          </Button>
                        )}
                        {onInvoiceOrder && (
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={<Printer size={14} />}
                            onClick={() => onInvoiceOrder(order.id)}
                            className="min-h-10 flex-1 lg:flex-none"
                          >
                            Facture
                          </Button>
                        )}
                        {onEncaisserCommande && (!isRestaurant || order.statut === 'SERVIE') && <Button size="sm" icon={isProcessing ? <Loader2 size={14} className="animate-spin" /> : <DollarSign size={14} />} onClick={() => {
                          if (isBar) {
                            startOrderPayment(order.id);
                          } else {
                            void handleEncaisserCommande(order.id);
                          }
                        }} disabled={isProcessing} className="min-h-10 flex-1 lg:flex-none">{isProcessing ? 'Encaissement…' : 'Encaisser'}</Button>}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {isBar && (
        <BarOrderPaymentModal
          isOpen={paymentOrderId !== null}
          order={paymentOrder ? {
            id: paymentOrder.id,
            total: paymentOrder.total,
            solde_restant: paymentOrder.solde_restant,
            moyen_paiement: paymentOrder.moyen_paiement,
          } : null}
          onClose={() => setPaymentOrderId(null)}
          onConfirm={handleEncaisserCommande}
        />
      )}

      {/* Transactions adaptées au module */}
      {!isHotel || !hotelTransactionsAreClosed ? (isBar ? (
        <BarTransactionsCard
          title={transactionTitle}
          refreshTrigger={transactionsRefreshTrigger}
          moduleName={isVip ? 'VIP' : 'BAR'}
        />
      ) : (
        <div className="bg-slate-900 border border-slate-800/50 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-800/50 flex items-center justify-between">
            <h3 className="text-white font-semibold">{transactionTitle}</h3>
          </div>
          <div className="divide-y divide-slate-800/50">
            {backendError && <p className="px-6 py-3 text-sm text-red-400">{backendError}</p>}
            {allOrders.map((order) => (
              <div key={`order-${order.id}`} className="px-6 py-4 flex items-center justify-between hover:bg-slate-800/20 transition-all">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl flex items-center justify-center font-bold text-sm bg-emerald-500/10 text-emerald-400">↗</div>
                  <div>
                    <p className="text-white font-medium text-sm">
                      Commande #{order.id} · {isRestaurant ? 'Client / bénéficiaire : ' : isBar ? 'Client : ' : ''}{order.client || 'Client anonyme'}
                    </p>
                    <p className="text-slate-500 text-xs">{isVip ? 'Vente VIP' : isBar ? 'Vente Bar' : isRestaurant ? 'Vente Restaurant' : 'Vente Quintana SKY'}{order.table ? ` · Table ${order.table}` : ''}{order.creator ? ` · Saisie par ${order.creator}` : ''}{order.created_at ? ` · ${new Date(order.created_at).toLocaleDateString('fr-FR')}` : ''}</p>
                    {isPaidOrder(order) && getOrderPaymentDetails(order) && <p className="mt-1 text-xs text-slate-400">Paiement : {getOrderPaymentDetails(order)}</p>}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-sm text-emerald-400">+ {formatCurrency(order.total)}</span>
                  <button
                    onClick={() => handlePrintSingleOrder(order)}
                    className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-400 hover:text-white transition-all"
                    title="Imprimer le reçu de paiement"
                    aria-label={`Imprimer le reçu de paiement de la commande ${order.id}`}
                  >
                    <Printer size={14} />
                  </button>
                  {isRestaurant && onCorrectOrderPayment && isPaidOrder(order) && (
                    <button type="button" onClick={() => void onCorrectOrderPayment(order.id)} className="text-xs text-accent hover:underline">
                      Modifier le mode de paiement
                    </button>
                  )}
                  {isRestaurant && onHideOrder && isPaidOrder(order) && (
                    <button type="button" onClick={() => setOrderToHide(order.id)} className="w-8 h-8 rounded-lg bg-red-500/10 hover:bg-red-500/20 flex items-center justify-center text-red-400 transition-all" title="Supprimer des historiques liés" aria-label={`Supprimer la commande ${order.id} des historiques liés`}>
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            ))}
            {transactions.length > 0 ? (
              transactions.map((t: any, index: number) => (
                <div key={index} className="px-6 py-4 flex items-center justify-between hover:bg-slate-800/20 transition-all">
                  <div className="flex items-center gap-3">
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-sm ${t.type === 'entree' ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}`}>
                      {t.type === 'entree' ? '↗' : '↙'}
                    </div>
                    <div>
                      <p className="text-white font-medium text-sm">{t.description}</p>
                      <p className="text-slate-500 text-xs">{t.categorie} • {t.userName || 'Système'} {t.heure ? `• ${t.heure}` : ''}</p>
                      {isHotel && t.is_reservation && (
                        <p className="mt-1 text-xs text-slate-400">
                          {t.reservation_client ? `Client : ${t.reservation_client}` : ''}
                          {t.reservation_room ? ` • Chambre ${t.reservation_room}` : ''}
                          {t.reservation_client || t.reservation_room ? ' • ' : ''}
                          {t.pdj_inclus ? 'PDJ inclus' : 'PDJ non inclus'}
                          {t.moyen_paiement ? ` • Paiement : ${t.moyen_paiement.replace('_', ' ')}` : ''}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`font-semibold text-sm ${t.type === 'entree' ? 'text-emerald-400' : 'text-red-400'}`}>
                      {t.type === 'entree' ? '+' : '-'} {formatCurrency(t.montant)}
                    </span>
                    <button
                      onClick={() => handlePrintSingleTransaction(t)}
                      className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-400 hover:text-white transition-all"
                      title="Imprimer le reçu de paiement"
                    >
                      <Printer size={14} />
                    </button>
                    {isHotel && onHideHotelSale && (String(t.ref_flux_global || '').startsWith('HOTEL-RESERVATION-') || String(t.ref_flux_global || '').startsWith('HOTEL-MINIBAR-')) && (
                      <button type="button" onClick={() => setHotelSaleToHide({ reference_id: t.reference_id, ref_flux_global: t.ref_flux_global })} className="w-8 h-8 rounded-lg bg-red-500/10 hover:bg-red-500/20 flex items-center justify-center text-red-400 transition-all" title="Masquer cette vente dans les vues liées" aria-label="Masquer cette vente Hôtel">
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              ))
            ) : (
              <div className="p-6 text-center text-slate-500">
                <p className="text-sm">Aucune transaction pour le moment.</p>
              </div>
            )}
          </div>
        </div>
      )) : null}

      {/* Modal */}
      <Modal isOpen={showModal} onClose={() => setShowModal(false)} title="Nouvelle Transaction">
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {['entree', 'sortie'].map(type => (
              <button
                key={type}
                onClick={() => setForm({...form, type})}
                className={`h-12 rounded-xl font-semibold text-sm transition-all ${
                  form.type === type
                    ? type === 'entree' ? 'bg-emerald-500 text-white' : 'bg-red-500 text-white'
                    : 'bg-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {type === 'entree' ? '+ Entrée' : '- Sortie'}
              </button>
            ))}
          </div>
          <Input label="Montant (MGA)" type="number" value={form.montant} onChange={e => setForm({...form, montant: Number(e.target.value)})} placeholder="0.00" />
          <Input label="Description" value={form.description} onChange={e => setForm({...form, description: e.target.value})} placeholder="Description de la transaction..." />
          <Select label="Catégorie" value={form.categorie} onChange={e => setForm({...form, categorie: e.target.value})} options={categories.map(c => ({ value: c, label: c }))} />
          <div className="flex gap-3 pt-2">
            <Button variant="secondary" onClick={() => setShowModal(false)} className="flex-1">Annuler</Button>
            <Button onClick={handleSubmit} className="flex-1">Enregistrer</Button>
          </div>
        </div>
      </Modal>
      <Modal isOpen={orderToHide !== null} onClose={() => { if (!isHidingOrder) setOrderToHide(null); }} title="Confirmer la suppression" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-secondary">La commande #{orderToHide} sera masquée de la caisse, de l’historique des paiements, de l’inventaire des ventes et de Finance. Les écritures restent conservées.</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" disabled={isHidingOrder} onClick={() => setOrderToHide(null)}>Annuler</Button>
            <Button type="button" disabled={isHidingOrder} onClick={() => void confirmHideOrder()}>{isHidingOrder ? 'Suppression...' : 'Supprimer'}</Button>
          </div>
        </div>
      </Modal>
      <Modal isOpen={hotelSaleToHide !== null} onClose={() => { if (!isHidingOrder) setHotelSaleToHide(null); }} title="Confirmer la suppression" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-secondary">Cette vente sera masquée de la caisse, de l’historique Hôtel, de l’inventaire minibar et de Finance. Les paiements et mouvements enregistrés sont conservés.</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" disabled={isHidingOrder} onClick={() => setHotelSaleToHide(null)}>Annuler</Button>
            <Button type="button" disabled={isHidingOrder} onClick={() => void confirmHideHotelSale()}>{isHidingOrder ? 'Suppression...' : 'Masquer'}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
