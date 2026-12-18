import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button, Modal, Select } from '../UI';
import { formatCurrency } from '../../utils/data';
import type { BarPaymentAllocation, BarPaymentMethod } from '../../types/bar.type';
export type { BarPaymentAllocation } from '../../types/bar.type';

interface Props {
  isOpen: boolean;
  order: { id: number; solde_restant?: number; total: number; moyen_paiement?: string } | null;
  onClose: () => void;
  onConfirm: (orderId: number, payments: BarPaymentAllocation[]) => Promise<void> | void;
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
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const balanceDue = Math.max(0, Number(order?.solde_restant ?? order?.total ?? 0));
  const amountToCollect = useMemo(
    () => payments.reduce((total, payment) => total + Number(payment.montant || 0), 0),
    [payments]
  );

  useEffect(() => {
    if (!isOpen || !order) return;
    const preferredMethod = PAYMENT_OPTIONS.some((option) => option.value === order.moyen_paiement)
      ? order.moyen_paiement as BarPaymentMethod
      : 'ESPECES';
    setPayments([{ moyen_paiement: preferredMethod, montant: Math.floor(balanceDue) }]);
    setError(null);
  }, [isOpen, order?.id, balanceDue]);

  const confirm = async () => {
    if (!order) return;
    if (payments.some((payment) => payment.moyen_paiement === 'CREDIT' && !payment.credit_person?.trim())) {
      setError('Saisissez le nom de la personne pour tout paiement à crédit.');
      return;
    }
    if (amountToCollect <= 0 || amountToCollect > balanceDue || payments.some((payment) => !Number.isSafeInteger(Number(payment.montant)) || payment.montant <= 0)) {
      setError('Saisissez des montants entiers positifs, sans dépasser le solde restant.');
      return;
    }

    setIsProcessing(true);
    setError(null);
    try {
      await onConfirm(order.id, payments);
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
          <div className="flex justify-between gap-3"><span className="text-secondary">Solde restant</span><strong className="text-primary">{formatCurrency(balanceDue)}</strong></div>
          <div className="mt-1 flex justify-between gap-3"><span className="text-secondary">À encaisser</span><strong className="text-accent">{formatCurrency(amountToCollect)}</strong></div>
        </div>
        <div className="space-y-3">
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
                    value={payment.montant}
                    onChange={(event) => setPayments((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, montant: Number(event.target.value) } : item))}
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
          {payments.length < PAYMENT_OPTIONS.length && (
            <Button type="button" variant="secondary" size="sm" onClick={() => {
              const next = PAYMENT_OPTIONS.find((option) => !payments.some((payment) => payment.moyen_paiement === option.value));
              if (next) setPayments((current) => [...current, { moyen_paiement: next.value as BarPaymentMethod, montant: 0 }]);
            }}><Plus size={15} /> Ajouter un mode de paiement</Button>
          )}
        </div>
        {amountToCollect < balanceDue && amountToCollect > 0 && (
          <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
            Il restera {formatCurrency(balanceDue - amountToCollect)} à régler.
          </p>
        )}
        {error && <p role="alert" className="rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        <div className="flex gap-3 pt-1">
          <Button variant="secondary" type="button" onClick={onClose} disabled={isProcessing} className="flex-1">Annuler</Button>
          <Button type="button" onClick={() => void confirm()} disabled={isProcessing || amountToCollect <= 0 || amountToCollect > balanceDue || payments.some((payment) => payment.moyen_paiement === 'CREDIT' && !payment.credit_person?.trim())} className="flex-1">
            {isProcessing ? 'Encaissement...' : 'Encaisser et imprimer'}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
