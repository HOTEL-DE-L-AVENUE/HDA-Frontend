import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button, Modal, Select } from '../UI';
import { formatCurrency } from '../../utils/data';
import type { BarPaymentAllocation, BarPaymentMethod } from '../../types/bar.type';
import AuthService from '../../services/authService';
import { isAdmin, isCashier } from '../../utils/permissions';
import { getDiscountedOrderTotal, getOrderDiscountAmount } from '../../utils/orderItemDiscount';
export type { BarPaymentAllocation } from '../../types/bar.type';

interface Props {
  isOpen: boolean;
  order: { id: number; solde_restant?: number; total: number; moyen_paiement?: string; montant_paye?: number; remise_globale_pourcentage?: number; subtotal?: number } | null;
  onClose: () => void;
  onConfirm: (orderId: number, payments: BarPaymentAllocation[], discountPercent?: number) => Promise<void> | void;
}

const PAYMENT_OPTIONS = [
  { value: 'ESPECES', label: 'Espèces' },
  { value: 'TPE', label: 'TPE' },
  { value: 'MVOLA', label: 'MVola' },
  { value: 'ORANGE_MONEY', label: 'Orange Money' },
  { value: 'CREDIT', label: 'Crédit' },
  { value: 'GRATUIT', label: 'Gratuit' },
];

export const BarOrderPaymentModal: React.FC<Props> = ({ isOpen, order, onClose, onConfirm }) => {
  const [payments, setPayments] = useState<BarPaymentAllocation[]>([]);
  const [discountRate, setDiscountRate] = useState('0');
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const currentUser = AuthService.getCurrentUser();
  const canApplyDiscount = isAdmin(currentUser) || isCashier(currentUser);
  const hasPriorPayments = Number(order?.montant_paye || 0) > 0;
  const hasSubtotal = order?.subtotal !== undefined;
  const subtotal = Number(order?.subtotal || 0);
  const parsedDiscountRate = discountRate.trim() === '' ? 0 : Number(discountRate.replace(',', '.'));
  const discountRateIsValid = Number.isFinite(parsedDiscountRate) && parsedDiscountRate >= 0 && parsedDiscountRate <= 100;
  const effectiveDiscountRate = discountRateIsValid ? parsedDiscountRate : 0;
  const discountedTotal = getDiscountedOrderTotal(subtotal, effectiveDiscountRate);
  const discountAmount = getOrderDiscountAmount(subtotal, effectiveDiscountRate);
  const canEditDiscount = canApplyDiscount && hasSubtotal && !hasPriorPayments;
  const balanceDue = Math.max(0, hasPriorPayments || !hasSubtotal
    ? Number(order?.solde_restant ?? order?.total ?? 0)
    : discountedTotal);
  const canConfirmWithoutPayment = canEditDiscount && discountedTotal === 0;
  const allocatedAmount = useMemo(
    () => payments.reduce((total, payment) => total + Number(payment.montant || 0), 0),
    [payments]
  );
  const amountToCollect = canConfirmWithoutPayment ? 0 : allocatedAmount;

  useEffect(() => {
    if (!isOpen || !order) return;
    const preferredMethod = PAYMENT_OPTIONS.some((option) => option.value === order.moyen_paiement)
      ? order.moyen_paiement as BarPaymentMethod
      : 'ESPECES';
    const initialDiscountRate = Number(order.remise_globale_pourcentage || 0);
    const initialBalance = Number(order.montant_paye || 0) > 0
      ? Number(order.solde_restant ?? order.total ?? 0)
      : order.subtotal !== undefined
        ? getDiscountedOrderTotal(Number(order.subtotal || 0), initialDiscountRate)
        : Number(order.solde_restant ?? order.total ?? 0);
    setDiscountRate(String(initialDiscountRate));
    setPayments([{ moyen_paiement: preferredMethod, montant: Math.floor(initialBalance) }]);
    setError(null);
  }, [isOpen, order?.id]);

  const updateDiscountRate = (value: string) => {
    setDiscountRate(value);
    const parsedRate = value.trim() === '' ? 0 : Number(value.replace(',', '.'));
    if (!Number.isFinite(parsedRate) || parsedRate < 0 || parsedRate > 100) return;
    const nextBalance = getDiscountedOrderTotal(subtotal, parsedRate);
    setPayments((current) => current.map((payment, index) => {
      if (index !== 0) return payment;
      const allocatedElsewhere = current.slice(1).reduce((sum, item) => sum + Number(item.montant || 0), 0);
      return { ...payment, montant: Math.max(0, Math.floor(nextBalance - allocatedElsewhere)) };
    }));
  };

  const confirm = async () => {
    if (!order) return;
    if (canEditDiscount && !discountRateIsValid) {
      setError('La remise globale doit être comprise entre 0 et 100 %.');
      return;
    }
    if (!canConfirmWithoutPayment && payments.some((payment) => payment.moyen_paiement === 'CREDIT' && !payment.credit_person?.trim())) {
      setError('Saisissez le nom de la personne pour tout paiement à crédit.');
      return;
    }
    if (!canConfirmWithoutPayment && (amountToCollect <= 0 || amountToCollect > balanceDue || payments.some((payment) => !Number.isSafeInteger(Number(payment.montant)) || payment.montant <= 0))) {
      setError('Saisissez des montants entiers positifs, sans dépasser le solde restant.');
      return;
    }

    setIsProcessing(true);
    setError(null);
    try {
      await onConfirm(order.id, canConfirmWithoutPayment ? [] : payments, canEditDiscount ? effectiveDiscountRate : undefined);
      onClose();
    } catch (paymentError: any) {
      setError(paymentError?.response?.data?.error?.message || paymentError?.response?.data?.message || paymentError?.message || 'Le paiement n’a pas pu être confirmé.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <Modal isOpen={isOpen && Boolean(order)} onClose={() => { if (!isProcessing) onClose(); }} title={`Encaisser la commande #${order?.id ?? ''}`} size="sm">
      <div className="space-y-4">
        <div className="rounded-xl border border-base bg-surface-2 p-3 text-sm">
          {canApplyDiscount && hasSubtotal && (
            <div className="mb-3 space-y-2 border-b border-base pb-3">
              <label className="block text-xs text-secondary">
                <span className="mb-1 block font-medium">Remise globale (%)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={discountRate}
                  disabled={hasPriorPayments}
                  onChange={(event) => updateDiscountRate(event.target.value)}
                  aria-label="Pourcentage de remise globale"
                  className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent disabled:opacity-60"
                />
              </label>
              {canEditDiscount && !discountRateIsValid && (
                <p role="alert" className="text-xs text-red-400">Saisissez un pourcentage compris entre 0 et 100.</p>
              )}
              <div className="flex justify-between gap-3"><span className="text-secondary">Sous-total</span><strong className="text-primary">{formatCurrency(subtotal)}</strong></div>
              {effectiveDiscountRate > 0 && <div className="flex justify-between gap-3"><span className="text-secondary">Économie ({effectiveDiscountRate} %)</span><strong className="text-emerald-500">− {formatCurrency(discountAmount)}</strong></div>}
              {hasPriorPayments && <p className="text-xs text-muted">La remise est verrouillée après un premier encaissement.</p>}
            </div>
          )}
          <div className="flex justify-between gap-3"><span className="text-secondary">Solde restant</span><strong className="text-primary">{formatCurrency(balanceDue)}</strong></div>
          <div className="mt-1 flex justify-between gap-3"><span className="text-secondary">À encaisser</span><strong className="text-accent">{formatCurrency(amountToCollect)}</strong></div>
        </div>
        {canConfirmWithoutPayment ? (
          <p className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">
            La remise couvre le total de la commande ; aucun encaissement n’est nécessaire.
          </p>
        ) : <div className="space-y-3">
          {payments.map((payment, index) => (
            <div key={index} className="space-y-2">
              <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                <Select
                  label={index === 0 ? 'Mode de paiement' : `Mode ${index + 1}`}
                  value={payment.moyen_paiement}
                  onChange={(event) => setPayments((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, moyen_paiement: event.target.value as BarPaymentMethod } : item))}
                  options={PAYMENT_OPTIONS.filter((option) => option.value === payment.moyen_paiement || !payments.some((other, otherIndex) => otherIndex !== index && other.moyen_paiement === option.value))}
                />
                <label className="block text-xs text-secondary">
                  <span className="mb-1 block font-medium">Montant</span>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    max={Math.max(0, balanceDue - payments.reduce((sum, item, itemIndex) => itemIndex === index ? sum : sum + Number(item.montant || 0), 0))}
                    value={payment.montant}
                    onChange={(event) => setPayments((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, montant: Number(event.target.value) } : item))}
                    onWheel={(event) => event.currentTarget.blur()}
                    className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent"
                    aria-label={`Montant du mode ${index + 1}`}
                  />
                </label>
                {payments.length > 1 && <Button type="button" variant="danger" size="sm" aria-label="Retirer ce mode de paiement" onClick={() => setPayments((current) => current.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={15} /></Button>}
              </div>
              {payment.moyen_paiement === 'CREDIT' && (
                <label className="block text-xs text-secondary">
                  <span className="mb-1 block font-medium">Nom de la personne à crédit *</span>
                  <input type="text" maxLength={255} value={payment.credit_person || ''} onChange={(event) => setPayments((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, credit_person: event.target.value } : item))} className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent" />
                </label>
              )}
            </div>
          ))}
          {amountToCollect > balanceDue && (
            <p role="alert" className="rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              Le montant total ne peut pas dépasser le solde restant ({formatCurrency(balanceDue)}).
            </p>
          )}
          {payments.length < PAYMENT_OPTIONS.length && (
            <Button type="button" variant="secondary" size="sm" onClick={() => {
              setPayments((current) => {
                const next = PAYMENT_OPTIONS.find((option) => !current.some((payment) => payment.moyen_paiement === option.value));
                if (!next) return current;
                const allocated = current.reduce((sum, payment) => sum + Number(payment.montant || 0), 0);
                const remaining = Math.max(0, Math.floor(balanceDue - allocated));
                return [...current, { moyen_paiement: next.value as BarPaymentMethod, montant: remaining }];
              });
            }} disabled={allocatedAmount >= balanceDue}><Plus size={15} /> Ajouter un mode de paiement</Button>
          )}
        </div>}
        {amountToCollect < balanceDue && amountToCollect > 0 && (
          <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
            Il restera {formatCurrency(balanceDue - amountToCollect)} à régler.
          </p>
        )}
        {error && <p role="alert" className="rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        <div className="flex gap-3 pt-1">
          <Button variant="secondary" type="button" onClick={onClose} disabled={isProcessing} className="flex-1">Annuler</Button>
          <Button type="button" onClick={() => void confirm()} disabled={isProcessing || (canEditDiscount && !discountRateIsValid) || (!canConfirmWithoutPayment && (amountToCollect <= 0 || amountToCollect > balanceDue || payments.some((payment) => payment.moyen_paiement === 'CREDIT' && !payment.credit_person?.trim())))} className="flex-1">
            {isProcessing ? 'Encaissement...' : 'Encaisser et imprimer'}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
