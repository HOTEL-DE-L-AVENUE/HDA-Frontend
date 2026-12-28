import React, { useState, useEffect, useCallback } from 'react';
import { formatCurrency, formatDate } from '../../utils/data';
import { ArrowUpRight, RefreshCw, Loader2, AlertCircle, Printer } from 'lucide-react';
import { Button, Modal, Select } from '../UI';
import barService from '../../services/bar.service';
import AuthService from '../../services/authService';
import { printOrderReceipt } from '../../utils/thermalPrint';
import type { BarOrderPayment, BarPaymentMethod } from '../../types/bar.type';
import { isAdmin, isCashier } from '../../utils/permissions';
import { normalizeVipTableLabel } from '../../utils/restaurantTables';

interface Transaction {
  id: number;
  order_id?: number | null;
  table_id?: number | null;
  table_numero?: string | null;
  client_name?: string;
  creator_nom?: string | null;
  creator_prenom?: string | null;
  moyen_paiement?: string;
  payments?: BarOrderPayment[];
  order_total?: number;
  remise_globale_pourcentage?: number;
  product_id: number;
  quantite: number;
  prix_unitaire: number;
  created_at: string;
  nom: string;
  categorie: string;
}

interface OrderTransaction {
  orderId: number;
  tableId?: number | null;
  tableLabel?: string;
  client: string;
  creator?: string;
  paymentMethod?: string;
  payments: BarOrderPayment[];
  total: number;
  discountPercent: number;
  createdAt: string;
  items: Transaction[];
}

interface BarTransactionsCardProps {
  title?: string;
  refreshTrigger?: number;
  moduleName?: 'BAR' | 'VIP';
}

export default function BarTransactionsCard({ title = 'Transactions Caisse', refreshTrigger = 0, moduleName = 'BAR' }: BarTransactionsCardProps) {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedOrderId, setExpandedOrderId] = useState<number | null>(null);
  const [paymentsByOrder, setPaymentsByOrder] = useState<Record<number, BarOrderPayment[]>>({});
  const [loadingPaymentsId, setLoadingPaymentsId] = useState<number | null>(null);
  const [paymentToCorrect, setPaymentToCorrect] = useState<{ orderId: number; payment: BarOrderPayment } | null>(null);
  const [correctionMethod, setCorrectionMethod] = useState<BarPaymentMethod>('ESPECES');
  const [correctionCreditPerson, setCorrectionCreditPerson] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [isCorrecting, setIsCorrecting] = useState(false);
  const currentUser = AuthService.getCurrentUser();
  const canCorrectPayment = isAdmin(currentUser) || isCashier(currentUser);

  const getPaymentTimestamp = (order: Awaited<ReturnType<typeof barService.getBarHistory>>[number]) => {
    const effectivePayments = (order.payments || [])
      .filter((payment) => Number(payment.montant) > 0 && !payment.is_reversed && !payment.reversal_of_payment_id)
      .sort((first, second) => String(first.date_paiement || '').localeCompare(String(second.date_paiement || '')));
    return order.paid_at
      || effectivePayments[effectivePayments.length - 1]?.date_paiement
      || order.cloture_at
      || order.created_at
      || '';
  };

  const fetchTransactions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // This feed contains paid orders not yet explicitly closed. Keep them
      // visible across midnight; the server removes them after cash close.
      const openCashOrders = await barService.getBarHistory();
      const rows = openCashOrders.flatMap((order) => {
        const items = order.items?.length ? order.items : [{
          product_id: 0,
          nom: `Commande Bar #${order.id}`,
          quantite: 1,
          prix: Number(order.total || 0),
        }];
        return items.map((item, index) => ({
          id: -(Number(order.id) * 1000 + index + 1),
          order_id: Number(order.id),
          order_total: Number(order.total || 0),
          remise_globale_pourcentage: Number(order.remise_globale_pourcentage || 0),
          table_id: Number(order.table) || null,
          product_id: Number(item.product_id || 0),
          quantite: Number(item.quantite || 0),
          prix_unitaire: Number(item.prix || 0),
          created_at: getPaymentTimestamp(order) || new Date().toISOString(),
          nom: item.nom || 'Article',
          categorie: 'Bar',
          client_name: order.client,
          creator_nom: order.creator_nom,
          creator_prenom: order.creator_prenom,
          moyen_paiement: order.moyen_paiement,
          payments: order.payments || [],
          table_numero: order.table ? String(order.table) : undefined,
        }));
      });
      setTransactions(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de connexion');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchTransactions();
  }, [fetchTransactions, refreshTrigger]);

  const refresh = fetchTransactions;

  const totalQuantite = transactions.reduce((sum, tx) => sum + tx.quantite, 0);

  const orderTransactions = transactions.reduce<OrderTransaction[]>((orders, transaction) => {
    const orderId = transaction.order_id ?? transaction.id;
    let order = orders.find((item) => item.orderId === orderId);
    if (!order) {
      order = {
        orderId,
        tableId: transaction.table_id,
        tableLabel: transaction.table_numero ? normalizeVipTableLabel(transaction.table_numero) : undefined,
        client: transaction.client_name
          && transaction.client_name.trim().toLocaleLowerCase('fr-FR') !== 'client anonyme'
          ? transaction.client_name
          : [transaction.creator_prenom, transaction.creator_nom].filter(Boolean).join(' ').trim() || 'Client anonyme',
        creator: [transaction.creator_prenom, transaction.creator_nom].filter(Boolean).join(' ').trim(),
        paymentMethod: transaction.moyen_paiement,
        payments: transaction.payments || [],
        total: Number(transaction.order_total ?? (transaction.quantite * transaction.prix_unitaire)),
        discountPercent: Number(transaction.remise_globale_pourcentage || 0),
        createdAt: transaction.created_at,
        items: [],
      };
      orders.push(order);
    }
    if (transaction.order_total == null) order.total += transaction.quantite * transaction.prix_unitaire;
    order.items.push(transaction);
    if (transaction.created_at > order.createdAt) order.createdAt = transaction.created_at;
    return orders;
  }, []);

  const totalVentes = orderTransactions.reduce((sum, order) => sum + order.total, 0);

  const paymentLabels: Record<string, string> = {
    ESPECES: 'Espèces',
    CREDIT: 'Crédit',
    TPE: 'TPE',
    ORANGE_MONEY: 'Orange Money',
    MVOLA: 'MVola',
    GRATUIT: 'Gratuit',
  };

  const formatOrderPayments = (payments: BarOrderPayment[], fallbackMethod?: string) => {
    const totals = new Map<string, number>();
    payments
      .filter((payment) => Number(payment.montant) > 0 && !payment.is_reversed && !payment.reversal_of_payment_id)
      .forEach((payment) => {
        const method = String(payment.moyen_paiement || '').toUpperCase();
        if (method) totals.set(method, (totals.get(method) || 0) + Number(payment.montant));
      });
    if (totals.size) {
      return [...totals.entries()]
        .map(([method, amount]) => `${paymentLabels[method] || method} ${formatCurrency(amount)}`)
        .join(' · ');
    }
    const method = String(fallbackMethod || '').toUpperCase();
    return method && method !== 'MIXTE' ? paymentLabels[method] || fallbackMethod || '' : '';
  };

  const handlePrintTransaction = (transaction: OrderTransaction) => {
    const cashier = [currentUser?.prenom, currentUser?.nom].filter(Boolean).join(' ') || currentUser?.email || 'Utilisateur connecté';
    printOrderReceipt({
      module: moduleName,
      orderId: transaction.orderId,
      client: transaction.client,
      clientLabel: transaction.creator && transaction.client === transaction.creator ? 'Saisie par' : 'Client',
      table: transaction.tableLabel
        ? `Table ${transaction.tableLabel}`
        : transaction.tableId ? `Table ${transaction.tableId}` : '—',
      date: transaction.createdAt,
      cashier,
      terminal: `${moduleName}-CAISSE`,
      paymentMethod: transaction.paymentMethod,
      items: transaction.items.map((item) => ({
        name: item.nom,
        quantity: item.quantite,
        unitPrice: item.prix_unitaire,
      })),
      total: transaction.total,
      discountPercent: transaction.discountPercent,
    });
  };

  const editTransactionPaymentMethod = async (orderId: number) => {
    if (expandedOrderId === orderId) {
      setExpandedOrderId(null);
      return;
    }
    setLoadingPaymentsId(orderId);
    setError(null);
    try {
      const payments = await barService.getBarOrderPayments(orderId);
      setPaymentsByOrder((current) => ({ ...current, [orderId]: payments }));
      const editablePayments = payments.filter((payment) => payment.can_correct);
      if (editablePayments.length === 1) {
        const payment = editablePayments[0];
        setPaymentToCorrect({ orderId, payment });
        setCorrectionMethod(payment.moyen_paiement === 'ESPECES' ? 'TPE' : 'ESPECES');
        setCorrectionCreditPerson('');
        setCorrectionReason('');
        setCorrectionError(null);
      } else if (editablePayments.length > 1) {
        setExpandedOrderId(orderId);
      } else {
        setError('Aucun paiement actif ne peut être modifié pour cette transaction.');
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Les paiements de cette transaction n’ont pas pu être chargés.');
    } finally {
      setLoadingPaymentsId(null);
    }
  };

  const submitCorrection = async () => {
    if (!paymentToCorrect) return;
    setIsCorrecting(true);
    setCorrectionError(null);
    try {
      await barService.correctBarOrderPayment(
        paymentToCorrect.orderId,
        paymentToCorrect.payment.id,
        { moyen_paiement: correctionMethod, motif: correctionReason, credit_person: correctionCreditPerson }
      );
      const payments = await barService.getBarOrderPayments(paymentToCorrect.orderId);
      setPaymentsByOrder((current) => ({ ...current, [paymentToCorrect.orderId]: payments }));
      setPaymentToCorrect(null);
      setCorrectionReason('');
      await refresh();
    } catch (correctionFailure: any) {
      setCorrectionError(correctionFailure?.response?.data?.error?.message
        || correctionFailure?.response?.data?.message
        || correctionFailure?.message
        || 'La correction du paiement n’a pas pu être enregistrée.');
    } finally {
      setIsCorrecting(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-slate-900 border border-slate-800/50 rounded-2xl p-8 flex items-center justify-center">
        <Loader2 className="animate-spin text-amber-400 mr-2" size={20} />
        <span className="text-slate-400 text-sm">Chargement des transactions...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-4 text-sm flex items-center gap-2">
        <AlertCircle size={16} className="text-red-400" />
        <span className="text-red-400">{error}</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-4">
        <div className="bg-slate-900 border border-slate-800/50 rounded-xl p-4">
          <p className="text-slate-500 text-xs font-medium mb-1">Total Ventes</p>
          <p className="text-amber-400 font-bold text-lg">{formatCurrency(totalVentes)}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800/50 rounded-xl p-4">
          <p className="text-slate-500 text-xs font-medium mb-1">Commandes</p>
          <p className="text-white font-bold text-lg">{orderTransactions.length}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800/50 rounded-xl p-4">
          <p className="text-slate-500 text-xs font-medium mb-1">Qt&eacute; Totale</p>
          <p className="text-emerald-400 font-bold text-lg">{totalQuantite}</p>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800/50 rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800/50">
          <h3 className="text-white font-semibold flex items-center gap-2">
            {title}
          </h3>
          <span className="text-xs text-slate-400">Ventes encaissées depuis la dernière clôture</span>
          <button
            onClick={() => void refresh()}
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-400 hover:text-white transition-all"
          >
            <RefreshCw size={14} />
          </button>
        </div>
        <div className="divide-y divide-slate-800/30 max-h-[500px] overflow-y-auto">
          {orderTransactions.length === 0 ? (
            <div className="p-8 text-center text-slate-600">Aucune transaction</div>
          ) : orderTransactions.map((transaction) => {
            const subtotal = transaction.items.reduce((sum, item) => sum + Number(item.prix_unitaire || 0) * Number(item.quantite || 0), 0);
            const discountAmount = Math.max(0, subtotal - transaction.total);
            const amountCollected = transaction.payments.reduce((sum, payment) => sum + Number(payment.montant || 0), 0);
            return (
            <div key={transaction.orderId} className="px-4 py-4 transition-colors hover:bg-slate-800/20 sm:px-6">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400">
                  <ArrowUpRight size={16} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-white">Commande #{transaction.orderId} · {transaction.client}</p>
                  <p className="text-xs text-slate-400">
                    {moduleName === 'VIP' ? 'Vente VIP' : 'Vente Bar'}{transaction.tableLabel || transaction.tableId ? ` · Table ${transaction.tableLabel || transaction.tableId}` : ''}{transaction.creator ? ` · Saisie par ${transaction.creator}` : ''} · {new Date(transaction.createdAt).toLocaleDateString('fr-FR')}
                    {formatOrderPayments(transaction.payments, transaction.paymentMethod) ? ` · ${formatOrderPayments(transaction.payments, transaction.paymentMethod)}` : ''}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-bold text-emerald-400">+ {formatCurrency(transaction.total)}</p>
                </div>
                <button
                  onClick={() => handlePrintTransaction(transaction)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-700 hover:text-white"
                  title="Imprimer le reçu de paiement"
                  aria-label={`Imprimer le reçu de paiement de la commande ${transaction.orderId}`}
                >
                  <Printer size={15} />
                </button>
              </div>
              <div className="mt-3 space-y-1 border-t border-slate-800 pt-3 text-xs text-slate-400">
                <div className="flex justify-between gap-3"><span>Sous-total avant remise</span><span>{formatCurrency(subtotal)}</span></div>
                {transaction.discountPercent > 0 && <div className="flex justify-between gap-3 text-emerald-400"><span>Remise globale ({transaction.discountPercent} %)</span><span>− {formatCurrency(discountAmount)}</span></div>}
                <div className="flex justify-between gap-3 font-semibold text-white"><span>Total net comptabilisé au CA</span><span>{formatCurrency(transaction.total)}</span></div>
                <div className="flex justify-between gap-3"><span>Montant encaissé</span><span>{formatCurrency(amountCollected)}</span></div>
              </div>
              {canCorrectPayment && (
                <button type="button" className="mt-2 text-xs text-accent hover:underline disabled:opacity-50" disabled={loadingPaymentsId === transaction.orderId} onClick={() => void editTransactionPaymentMethod(transaction.orderId)}>
                  {loadingPaymentsId === transaction.orderId ? 'Chargement...' : expandedOrderId === transaction.orderId ? 'Masquer les paiements' : 'Modifier le mode de paiement'}
                </button>
              )}
              {expandedOrderId === transaction.orderId && (
                <div className="mt-3 space-y-2 border-t border-slate-800 pt-3">
                  {loadingPaymentsId === transaction.orderId ? (
                    <p className="text-xs text-slate-400">Chargement des paiements...</p>
                  ) : (paymentsByOrder[transaction.orderId] || []).length === 0 ? (
                    <p className="text-xs text-slate-400">Aucun détail de paiement disponible.</p>
                  ) : paymentsByOrder[transaction.orderId].map((payment) => (
                    <div key={payment.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                      <span>
                        {paymentLabels[payment.moyen_paiement] || payment.moyen_paiement} · {formatDate(payment.date_paiement || transaction.createdAt)}
                        {payment.is_reversed && <strong className="ml-2 text-amber-300">Corrigé</strong>}
                        {payment.reversal_of_payment_id && <strong className="ml-2 text-red-300">Contrepassation</strong>}
                        {payment.correction_of_payment_id && <strong className="ml-2 text-emerald-300">Remplacement</strong>}
                      </span>
                      <span className="flex items-center gap-2">
                        <strong className={payment.montant < 0 ? 'text-red-400' : 'text-white'}>{formatCurrency(payment.montant)}</strong>
                        {payment.can_correct && (
                          <button type="button" className="rounded border border-accent/40 px-2 py-1 text-accent hover:bg-accent/10" onClick={() => {
                            setPaymentToCorrect({ orderId: transaction.orderId, payment });
                            setCorrectionMethod(payment.moyen_paiement === 'ESPECES' ? 'TPE' : 'ESPECES');
                            setCorrectionCreditPerson('');
                            setCorrectionReason('');
                            setCorrectionError(null);
                          }}>Modifier le mode</button>
                        )}
                      </span>
                    </div>
                    ))}
                </div>
              )}
            </div>
            );
          })}
        </div>
      </div>
      <Modal isOpen={paymentToCorrect !== null} onClose={() => { if (!isCorrecting) setPaymentToCorrect(null); }} title={`Modifier le mode du paiement #${paymentToCorrect?.payment.id ?? ''}`} size="sm">
        <div className="space-y-4">
          <p className="text-sm text-secondary">L’écriture initiale sera conservée et contrepassée. Le montant sera réenregistré sous le mode choisi.</p>
          <Select label="Mode de paiement correct" value={correctionMethod} onChange={(event) => setCorrectionMethod(event.target.value as BarPaymentMethod)} options={[
            { value: 'ESPECES', label: 'Espèces' },
            { value: 'TPE', label: 'TPE' },
            { value: 'MVOLA', label: 'MVola' },
            { value: 'ORANGE_MONEY', label: 'Orange Money' },
            { value: 'CREDIT', label: 'Crédit' },
            { value: 'GRATUIT', label: 'Gratuit' },
          ]} />
          {correctionMethod === 'CREDIT' && <label className="block text-xs text-secondary"><span className="mb-1 block font-medium">Nom de la personne à crédit *</span><input type="text" maxLength={255} value={correctionCreditPerson} onChange={(event) => setCorrectionCreditPerson(event.target.value)} className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent" /></label>}
          <label className="block text-xs text-secondary">
            <span className="mb-1 block font-medium">Motif obligatoire</span>
            <textarea value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} maxLength={500} rows={3} className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent" />
          </label>
          {correctionError && <p role="alert" className="rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">{correctionError}</p>}
          <div className="flex gap-3">
            <Button type="button" variant="secondary" disabled={isCorrecting} onClick={() => setPaymentToCorrect(null)} className="flex-1">Annuler</Button>
            <Button type="button" disabled={isCorrecting || !correctionReason.trim() || correctionMethod === paymentToCorrect?.payment.moyen_paiement || (correctionMethod === 'CREDIT' && !correctionCreditPerson.trim())} onClick={() => void submitCorrection()} className="flex-1">{isCorrecting ? 'Enregistrement...' : 'Confirmer la correction'}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
