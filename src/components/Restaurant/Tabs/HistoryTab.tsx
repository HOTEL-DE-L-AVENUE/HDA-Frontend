import React, { useEffect, useState } from 'react';
import { CalendarDays, History, RefreshCw, Trash2 } from 'lucide-react';
import { Button, Input, Modal, Select } from '../../UI';
import { formatCurrency } from '../../../utils/data';
import * as restaurantService from '../../../services/restaurantService';
import type { Order } from '../types';
import type { RestaurantHistoryPayment } from '../../../types/restaurant';
import AuthService from '../../../services/authService';
import { isAdmin } from '../../../utils/permissions';

interface HistoryTabProps {
  orders: Order[];
}

const formatDateInput = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const HistoryTab: React.FC<HistoryTabProps> = () => {
  const today = formatDateInput(new Date());
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [totalCollected, setTotalCollected] = useState(0);
  const [totalPayments, setTotalPayments] = useState(0);
  const [paidOrders, setPaidOrders] = useState<RestaurantHistoryPayment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [paymentToCorrect, setPaymentToCorrect] = useState<RestaurantHistoryPayment | null>(null);
  const [correctionMethod, setCorrectionMethod] = useState('ESPECES');
  const [correctionCreditPerson, setCorrectionCreditPerson] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [isCorrecting, setIsCorrecting] = useState(false);
  const [pendingHideOrderId, setPendingHideOrderId] = useState<number | null>(null);
  const [isHidingOrder, setIsHidingOrder] = useState(false);
  const currentUser = AuthService.getCurrentUser();
  const canDeleteSales = isAdmin(currentUser);

  useEffect(() => {
    if (!fromDate || !toDate || fromDate > toDate) {
      setError('La date de début doit être antérieure ou égale à la date de fin.');
      setTotalCollected(0);
      setTotalPayments(0);
      setPaidOrders([]);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setError(null);
    restaurantService.getHistoryTotal(fromDate, toDate)
      .then((response) => {
        if (cancelled) return;
        if (!response.success) throw new Error(response.message || 'Impossible de charger l’historique.');
        setTotalCollected(Number(response.data?.total_collected || 0));
        setTotalPayments(Number(response.data?.total_payments || 0));
        setPaidOrders(response.data?.paid_orders || []);
      })
      .catch((loadError) => {
        if (cancelled) return;
        console.error('Erreur chargement total historique Restaurant:', loadError);
        setError('Le total encaissé n’a pas pu être chargé.');
        setTotalCollected(0);
        setTotalPayments(0);
        setPaidOrders([]);
      })
      .finally(() => { if (!cancelled) setIsLoading(false); });

    return () => { cancelled = true; };
  }, [fromDate, toDate, refreshVersion]);

  const submitCorrection = async () => {
    if (!paymentToCorrect) return;
    setIsCorrecting(true);
    setCorrectionError(null);
    try {
      const response = await restaurantService.correctPayment(paymentToCorrect.payment_id, {
        moyen_paiement: correctionMethod,
        motif: correctionReason,
        credit_person: correctionCreditPerson,
      });
      if (!response.success) throw new Error(response.message || 'La correction n’a pas été confirmée.');
      setPaymentToCorrect(null);
      setRefreshVersion((version) => version + 1);
    } catch (correctionFailure: any) {
      setCorrectionError(correctionFailure?.response?.data?.error?.message || correctionFailure?.response?.data?.message || correctionFailure?.message || 'La correction n’a pas pu être enregistrée.');
    } finally {
      setIsCorrecting(false);
    }
  };

  const hideOrder = async () => {
    if (pendingHideOrderId === null || isHidingOrder) return;
    setIsHidingOrder(true);
    try {
      await restaurantService.hideRestaurantOrder(pendingHideOrderId);
      setPendingHideOrderId(null);
      setRefreshVersion((version) => version + 1);
    } catch (hideError) {
      console.error('Erreur masquage commande historique Restaurant:', hideError);
      setError('Impossible de supprimer cette commande des historiques liés.');
    } finally {
      setIsHidingOrder(false);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-base bg-surface p-4 sm:p-6">
      <div className="flex flex-col gap-4 border-b border-base pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <History size={18} className="text-accent" />
            <h3 className="font-semibold text-primary">Historique</h3>
          </div>
          <p className="mt-1 text-sm text-secondary">Total des encaissements Restaurant</p>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Input label="Du" type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} />
          <Input label="Au" type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} />
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-secondary">{totalPayments} mouvement{totalPayments === 1 ? '' : 's'} de paiement sur la période</p>
        <Button type="button" variant="secondary" size="sm" onClick={() => { setFromDate(today); setToDate(today); }} disabled={isLoading}>
          <RefreshCw size={14} /> Aujourd’hui
        </Button>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-6 text-center text-sm text-red-300">{error}</div>
      ) : (
        <>
          <div className="rounded-2xl border border-accent/25 bg-accent/10 px-5 py-8 text-center">
            <p className="text-sm font-medium text-secondary">Total encaissé sur la période</p>
            <p className="mt-3 text-3xl font-bold tracking-tight text-accent">{isLoading ? 'Chargement...' : formatCurrency(totalCollected)}</p>
            <div className="mt-3 flex items-center justify-center gap-2 text-xs text-muted"><CalendarDays size={14} /> Encaissements confirmés</div>
          </div>

          <section className="space-y-3">
            <h4 className="font-semibold text-primary">Commandes encaissées</h4>
            {isLoading ? (
              <p className="rounded-xl border border-base bg-surface-2 px-4 py-5 text-center text-sm text-muted">Chargement des commandes...</p>
            ) : paidOrders.length === 0 ? (
              <p className="rounded-xl border border-base bg-surface-2 px-4 py-5 text-center text-sm text-muted">Aucune commande encaissée sur cette période.</p>
            ) : (
              <div className="space-y-3">
                {paidOrders.map((payment) => (
                  <div key={payment.payment_id} className="overflow-hidden rounded-xl border border-base bg-surface-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-base px-4 py-2 text-xs text-muted">
                      <span>
                        Opération #{payment.payment_group_id ?? payment.payment_id} · Commande #{payment.order_id}{payment.table_numero ? ` · Table ${payment.table_numero}` : ''} · {payment.moyen_paiement || 'Mode inconnu'}
                        {payment.is_reversed && <strong className="ml-2 text-amber-300">Corrigé</strong>}
                        {payment.reversal_of_payment_id && <strong className="ml-2 text-red-300">Contrepassation</strong>}
                        {payment.correction_of_payment_id && <strong className="ml-2 text-emerald-300">Remplacement</strong>}
                      </span>
                      <span className="flex items-center gap-3">
                        <strong className={payment.montant < 0 ? 'text-red-400' : 'text-primary'}>{formatCurrency(payment.montant)}</strong>
                        <span>{new Date(payment.date_paiement).toLocaleString('fr-FR')}</span>
                        {payment.can_correct && (
                          <button
                            type="button"
                            className="rounded-lg border border-accent/40 px-2 py-1 text-accent hover:bg-accent/10"
                            onClick={() => {
                              setPaymentToCorrect(payment);
                              setCorrectionMethod(payment.moyen_paiement || 'ESPECES');
                              setCorrectionCreditPerson('');
                              setCorrectionReason('');
                              setCorrectionError(null);
                            }}
                          >
                            Modifier le mode
                          </button>
                        )}
                        {canDeleteSales && (
                          <button type="button" className="rounded-lg p-1.5 text-muted hover:bg-red-500/10 hover:text-red-400" title="Supprimer des historiques liés" aria-label={`Supprimer la commande ${payment.order_id} des historiques liés`} onClick={() => setPendingHideOrderId(Number(payment.order_id))}>
                            <Trash2 size={15} />
                          </button>
                        )}
                      </span>
                    </div>
                    {(payment.creator_nom || payment.cashier_nom) && (
                      <p className="border-b border-base px-4 py-2 text-xs text-muted">
                        {payment.creator_nom && <>Commande créée par : {[payment.creator_prenom, payment.creator_nom].filter(Boolean).join(' ')}</>}
                        {payment.creator_nom && payment.cashier_nom && ' · '}
                        {payment.cashier_nom && <>Encaissée par : {[payment.cashier_prenom, payment.cashier_nom].filter(Boolean).join(' ')}</>}
                      </p>
                    )}
                    {payment.correction_reason && <p className="border-b border-base px-4 py-2 text-xs text-amber-300">Correction : {payment.correction_reason}</p>}
                    {payment.items.length === 0 ? (
                      <p className="px-4 py-3 text-sm text-muted">Aucun article détaillé pour cette commande.</p>
                    ) : payment.items.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-3 border-b border-base px-4 py-2 last:border-b-0">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="shrink-0 rounded-md bg-surface px-2 py-1 text-xs font-semibold text-secondary">{item.quantite}×</span>
                          <p className="min-w-0 truncate text-sm text-primary">
                            {item.product_nom}
                            {item.category_nom && <span className="text-secondary"> · {item.category_nom}</span>}
                          </p>
                        </div>
                        <span className="shrink-0 text-sm font-semibold text-primary">{formatCurrency(item.prix_unitaire * item.quantite)}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
      <Modal
        isOpen={paymentToCorrect !== null}
        onClose={() => { if (!isCorrecting) setPaymentToCorrect(null); }}
        title={`Modifier le mode du paiement #${paymentToCorrect?.payment_id ?? ''}`}
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-secondary">
            Le montant de {formatCurrency(paymentToCorrect?.montant || 0)} sera conservé. L’ancienne écriture restera dans l’historique.
          </p>
          <Select
            label="Mode de paiement correct"
            value={correctionMethod}
            onChange={(event) => setCorrectionMethod(event.target.value)}
            options={[
              { value: 'ESPECES', label: 'Espèces' },
              { value: 'TPE', label: 'TPE' },
              { value: 'MVOLA', label: 'MVola' },
              { value: 'ORANGE_MONEY', label: 'Orange Money' },
              { value: 'CREDIT', label: 'Crédit' },
              { value: 'GRATUIT', label: 'Gratuit' },
            ]}
          />
          {correctionMethod === 'CREDIT' && <label className="block text-xs text-secondary"><span className="mb-1 block font-medium">Nom de la personne à crédit *</span><input type="text" maxLength={255} value={correctionCreditPerson} onChange={(event) => setCorrectionCreditPerson(event.target.value)} className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent" /></label>}
          <label className="block text-xs text-secondary">
            <span className="mb-1 block font-medium">Motif obligatoire</span>
            <textarea
              value={correctionReason}
              onChange={(event) => setCorrectionReason(event.target.value)}
              maxLength={500}
              rows={3}
              className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent"
            />
          </label>
          {correctionError && <p role="alert" className="rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">{correctionError}</p>}
          <div className="flex gap-3">
            <Button type="button" variant="secondary" disabled={isCorrecting} onClick={() => setPaymentToCorrect(null)} className="flex-1">Annuler</Button>
            <Button type="button" disabled={isCorrecting || !correctionReason.trim() || (correctionMethod === 'CREDIT' && !correctionCreditPerson.trim())} onClick={() => void submitCorrection()} className="flex-1">
              {isCorrecting ? 'Enregistrement...' : 'Confirmer la correction'}
            </Button>
          </div>
        </div>
      </Modal>
      <Modal isOpen={pendingHideOrderId !== null} onClose={() => { if (!isHidingOrder) setPendingHideOrderId(null); }} title="Confirmer la suppression" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-secondary">La commande #{pendingHideOrderId} sera masquée de la caisse, de l’inventaire des ventes et de Finance. Les paiements resteront conservés.</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" disabled={isHidingOrder} onClick={() => setPendingHideOrderId(null)}>Annuler</Button>
            <Button type="button" disabled={isHidingOrder} onClick={() => void hideOrder()}>{isHidingOrder ? 'Suppression...' : 'Supprimer'}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
