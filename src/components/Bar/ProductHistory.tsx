import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Package, Printer, Search, TrendingUp, Trash2 } from 'lucide-react';
import barService, { getBarBusinessModule } from '../../services/bar.service';
import { Modal } from '../UI';
import type { ProductHistoryItem, ProductHistoryGroup } from '../../types/bar.type';
import { formatCurrency } from '../../utils/data';
import { printThermalText } from '../../utils/thermalPrint';
import { onRealtimeChange } from '../../services/realtime.service';
import AuthService from '../../services/authService';

const formatDateLong = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
};

const paymentLabels: Record<string, string> = {
  ESPECES: 'Espèces',
  CREDIT: 'Crédit',
  TPE: 'TPE',
  ORANGE_MONEY: 'Orange Money',
  MVOLA: 'MVola',
  GRATUIT: 'Gratuit',
};

const formatPaymentModes = (value?: string) => [...new Set(
  String(value || '').split(',').map((method) => method.trim().toUpperCase()).filter(Boolean)
)].map((method) => paymentLabels[method] || method).join(', ') || 'Non renseigné';

const parseCreditDetails = (value?: string | null) => {
  const credits = new Map<string, { orderId: number; paymentId: number; person: string; amount: number }>();
  for (const entry of String(value || '').split('||').filter(Boolean)) {
    const [orderIdRaw, paymentIdRaw, person = '', amountRaw = '0'] = entry.split('~');
    const orderId = Number(orderIdRaw);
    const paymentId = Number(paymentIdRaw);
    const amount = Number(amountRaw);
    if (!Number.isSafeInteger(orderId) || !Number.isSafeInteger(paymentId) || !(amount > 0)) continue;
    credits.set(`${orderId}:${paymentId}`, { orderId, paymentId, person: person.trim(), amount });
  }
  return [...credits.values()];
};

export const ProductHistory: React.FC = () => {
  const moduleLabel = getBarBusinessModule() === 'vip' ? 'VIP' : 'Bar';
  const currentRole = String(AuthService.getCurrentUser()?.role || '').toLowerCase();
  const canDeleteHistory = ['admin', 'manager'].includes(currentRole);
  // Comme dans l'inventaire Restaurant, l'ouverture affiche tout l'historique.
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [productName, setProductName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [items, setItems] = useState<ProductHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ item: ProductHistoryItem; date: string } | null>(null);
  const [creditPayment, setCreditPayment] = useState<{ orderId: number; paymentId: number; person: string; amount: number } | null>(null);
  const [creditMethod, setCreditMethod] = useState('ESPECES');
  const [creditReason, setCreditReason] = useState('Paiement du crédit depuis l’inventaire');
  const [payingCredit, setPayingCredit] = useState(false);
  const [creditError, setCreditError] = useState<string | null>(null);

  const filtersRef = useRef({ dateFrom, dateTo, productName, paymentMethod });
  filtersRef.current = { dateFrom, dateTo, productName, paymentMethod };

  const loadHistory = async (filters = filtersRef.current) => {
    setLoading(true);
    setError(null);
    try {
      const data = await barService.getProductHistory(filters);
      if (!Array.isArray(data)) {
        throw new Error("La réponse de l'historique Bar est invalide.");
      }
      setItems(data);
    } catch (err) {
      console.error('Erreur chargement historique produits:', err);
      const responseData = (err as { response?: { data?: { message?: string; error?: { message?: string } } } })?.response?.data;
      const serverMessage = responseData?.error?.message || responseData?.message;
      setError(serverMessage || (err instanceof Error ? err.message : "Impossible de charger l'historique des produits."));
    } finally {
      setLoading(false);
    }
  };

  const deleteHistoryEntry = async () => {
    if (!pendingDelete || deletingKey) return;
    const { item, date } = pendingDelete;
    const key = `${date}-${item.product_id}`;
    setDeletingKey(key);
    setError(null);
    try {
      await barService.deleteProductHistoryEntry({ product_id: item.product_id, date_vente: date });
      await loadHistory();
      setPendingDelete(null);
    } catch (err) {
      console.error('Erreur suppression historique produit:', err);
      const apiError = err as { response?: { data?: { error?: { message?: string }; message?: string } }; message?: string };
      setError(apiError.response?.data?.error?.message || apiError.response?.data?.message || apiError.message || 'Impossible de supprimer cette vente de l’inventaire.');
    } finally {
      setDeletingKey(null);
    }
  };

  const payCredit = async () => {
    if (!creditPayment || payingCredit) return;
    setPayingCredit(true);
    setCreditError(null);
    try {
      await barService.correctBarOrderPayment(creditPayment.orderId, creditPayment.paymentId, {
        moyen_paiement: creditMethod as any,
        motif: creditReason.trim() || 'Paiement du crédit depuis l’inventaire',
        credit_person: creditPayment.person,
      });
      setCreditPayment(null);
      await loadHistory();
    } catch (error: any) {
      setCreditError(error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || 'Impossible d’enregistrer le paiement.');
    } finally {
      setPayingCredit(false);
    }
  };

  useEffect(() => {
    void loadHistory(filtersRef.current);
    const unsubscribe = onRealtimeChange(({ module }) => {
      if (module === getBarBusinessModule() || module === 'global') {
        void loadHistory(filtersRef.current);
      }
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const groups: ProductHistoryGroup[] = useMemo(() => {
    const map = new Map<string, ProductHistoryGroup>();
    for (const item of items) {
      const existing = map.get(item.date_vente) ?? {
        date: item.date_vente,
        totalArticles: 0,
        totalMontant: 0,
        totalCommandes: Number(item.nb_commandes_jour || 0),
        items: [],
      };
      existing.items.push(item);
      existing.totalArticles += item.quantite_totale;
      existing.totalMontant += item.montant_total;
      existing.totalCommandes = Math.max(existing.totalCommandes, Number(item.nb_commandes_jour || 0));
      map.set(item.date_vente, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [items]);

  const grandTotalArticles = groups.reduce((sum, g) => sum + g.totalArticles, 0);
  const grandTotalMontant = groups.reduce((sum, g) => sum + g.totalMontant, 0);
  const grandTotalCommandes = groups.reduce((sum, g) => sum + g.totalCommandes, 0);
  const printDate = (group: ProductHistoryGroup) => {
    printThermalText(
      `Inventaire des ventes ${moduleLabel}`,
      [
      `Date : ${formatDateLong(group.date)}`,
      `Commandes : ${group.totalCommandes}`,
      `Articles vendus : ${group.totalArticles}`,
      `Total : ${formatCurrency(group.totalMontant)}`,
      '',
      ...group.items.map((item) => {
        const credits = parseCreditDetails(item.credit_details);
        const creditText = credits.length
          ? ` · Crédits : ${credits.map((credit) => `${credit.person || 'Personne non renseignée'} (${formatCurrency(credit.amount)})`).join(', ')}`
          : '';
        return `${item.produit} · ${item.quantite_totale} vendu(s) · ${formatPaymentModes(item.modes_paiement)} · ${formatCurrency(item.montant_total)}${creditText}`;
      }),
      ].join('\n')
    );
  };

  return (
    <section className="space-y-4">
      {/* En-tête */}
      <div className="rounded-2xl border border-accent/30 bg-surface p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
              <Package size={22} />
            </div>
            <div>
              <h2 className="font-semibold text-primary">Historique des produits</h2>
              <p className="mt-1 text-sm text-muted">
                Sorties de stock du {moduleLabel} par jour (commandes annulées exclues).
              </p>
            </div>
          </div>
        </div>

        {/* Filtres */}
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs text-secondary">
            <span className="mb-1 block font-semibold">Date début</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent"
            />
          </label>
          <label className="text-xs text-secondary">
            <span className="mb-1 block font-semibold">Date fin</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent"
            />
          </label>
          <label className="text-xs text-secondary">
            <span className="mb-1 block font-semibold">Nom du produit</span>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" size={16} />
              <input
                type="text"
                placeholder="Ex: THB, Coca, Whisky..."
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void loadHistory(); }}
                className="w-full rounded-lg border border-base bg-surface-2 py-2 pl-9 pr-3 text-sm text-primary outline-none focus:border-accent"
              />
            </div>
          </label>
          <label className="text-xs text-secondary">
            <span className="mb-1 block font-semibold">Mode de paiement</span>
            <select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)} className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent">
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
          </label>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void loadHistory()}
            disabled={loading}
            className="flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-black transition hover:opacity-90 disabled:opacity-50"
          >
            <Search size={15} />
            {loading ? 'Recherche...' : 'Rechercher'}
          </button>
          <button
            type="button"
            onClick={() => {
              setDateFrom('');
              setDateTo('');
              setProductName('');
              setPaymentMethod('');
              void loadHistory({ dateFrom: '', dateTo: '', productName: '', paymentMethod: '' });
            }}
            className="rounded-xl border border-base bg-surface-2 px-4 py-2 text-sm text-secondary hover:text-primary"
          >
            Réinitialiser
          </button>
        </div>
      </div>

      {/* Résumé global */}
      {!loading && !error && groups.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-base bg-surface p-4">
            <p className="text-xs text-muted">Commandes avec ventes</p>
            <p className="mt-1 text-lg font-semibold text-accent">{grandTotalCommandes}</p>
          </div>
          <div className="rounded-xl border border-base bg-surface p-4">
            <p className="text-xs text-muted">Jours avec ventes</p>
            <p className="mt-1 text-lg font-semibold text-accent">{groups.length}</p>
          </div>
          <div className="rounded-xl border border-base bg-surface p-4">
            <p className="text-xs text-muted">Total articles vendus</p>
            <p className="mt-1 text-lg font-semibold text-accent">{grandTotalArticles}</p>
          </div>
          <div className="rounded-xl border border-base bg-surface p-4">
            <p className="text-xs text-muted">Chiffre d'affaires</p>
            <p className="mt-1 text-lg font-semibold text-accent">{formatCurrency(grandTotalMontant)}</p>
          </div>
        </div>
      )}

      {/* États */}
      {loading && (
        <div className="rounded-xl border border-base bg-surface p-6 text-sm text-muted">
          Chargement de l'historique…
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">{error}</div>
      )}

      {/* Aucun résultat */}
      {!loading && !error && groups.length === 0 && (
        <div className="rounded-xl border border-base bg-surface p-6 text-center text-sm text-muted">
          Aucun produit vendu sur cette période.
        </div>
      )}

      {/* Liste groupée par jour */}
      {!loading && !error && groups.length > 0 && (
        <div className="space-y-3">
          {groups.map((group) => (
            <article key={group.date} className="rounded-xl border border-base bg-surface p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-base/60 pb-3 mb-3">
                <div className="flex items-center gap-2">
                  <CalendarDays size={16} className="text-accent" />
                  <p className="font-semibold text-primary capitalize">{formatDateLong(group.date)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="rounded-full border border-base px-3 py-1 text-secondary font-semibold">
                    {group.totalCommandes} commande{group.totalCommandes > 1 ? 's' : ''}
                  </span>
                  <span className="rounded-full bg-accent/15 px-3 py-1 text-accent font-semibold">
                    {group.totalArticles} article{group.totalArticles > 1 ? 's' : ''}
                  </span>
                  <span className="flex items-center gap-1 text-accent font-semibold">
                    <TrendingUp size={13} />
                    {formatCurrency(group.totalMontant)}
                  </span>
                  <button type="button" onClick={() => printDate(group)} className="inline-flex items-center gap-1.5 rounded-lg border border-base px-3 py-2 font-semibold text-primary transition hover:border-accent hover:text-accent" aria-label={`Imprimer l'inventaire des ventes ${moduleLabel} du ${formatDateLong(group.date)}`}>
                    <Printer size={14} /> Imprimer
                  </button>
                </div>
              </div>

              <ul className="space-y-1.5">
                {group.items.map((item) => (
                  (() => {
                    const credits = parseCreditDetails(item.credit_details);
                    return (
                  <li
                    key={`${group.date}-${item.product_id}`}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex min-w-[3rem] justify-center rounded-md bg-surface-2 px-2 py-0.5 text-xs font-bold text-accent">
                          {item.quantite_totale}×
                        </span>
                        <span className="text-secondary truncate">{item.produit}</span>
                        <span className="shrink-0 text-[11px] text-muted">
                          {item.nb_commandes} commande{item.nb_commandes > 1 ? 's' : ''}
                        </span>
                        <span className="hidden text-xs text-muted sm:inline">· {item.categorie}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-muted">Paiement : {formatPaymentModes(item.modes_paiement)}</p>
                      {credits.length > 0 && (
                        <div className="mt-1 space-y-1">
                          {credits.map((credit) => (
                            <div key={`${credit.orderId}:${credit.paymentId}`} className="flex flex-wrap items-center gap-2 text-[11px] text-orange-300">
                              <span>Crédit · {credit.person || 'Personne non renseignée'} · {formatCurrency(credit.amount)}</span>
                              <button type="button" className="rounded-lg border border-orange-400/40 px-2 py-1 font-semibold text-orange-300 hover:bg-orange-400/10" onClick={() => { setCreditError(null); setCreditMethod('ESPECES'); setCreditPayment(credit); }}>Payer</button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <strong className="text-accent">{formatCurrency(item.montant_total)}</strong>
                      {canDeleteHistory && <button
                        type="button"
                        onClick={() => setPendingDelete({ item, date: group.date })}
                        disabled={deletingKey !== null}
                        title="Supprimer cette vente de l’inventaire"
                        aria-label={`Supprimer la vente de ${item.produit} du ${formatDateLong(group.date)} de l’inventaire`}
                        className="rounded-lg p-2 text-muted transition hover:bg-red-500/10 hover:text-red-400 disabled:opacity-50"
                      >
                        <Trash2 size={16} />
                      </button>}
                    </div>
                  </li>
                    );
                  })()
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}
      <Modal isOpen={creditPayment !== null} onClose={() => { if (!payingCredit) setCreditPayment(null); }} title="Payer ce crédit" size="sm">
        {creditPayment && (
          <div className="space-y-4">
            <p className="text-sm text-secondary">{creditPayment.person || 'Personne non renseignée'} · <strong className="text-accent">{formatCurrency(creditPayment.amount)}</strong></p>
            <label className="block text-sm text-secondary">
              <span className="mb-1 block font-semibold">Mode de paiement</span>
              <select value={creditMethod} onChange={(event) => setCreditMethod(event.target.value)} className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-primary">
                {['ESPECES','TPE','MVOLA','ORANGE_MONEY','CARTE','VIREMENT'].map((method) => <option key={method} value={method}>{method.replace('_',' ')}</option>)}
              </select>
            </label>
            <label className="block text-sm text-secondary">
              <span className="mb-1 block font-semibold">Motif / référence</span>
              <input value={creditReason} onChange={(event) => setCreditReason(event.target.value)} className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-primary" />
            </label>
            {creditError && <p className="text-sm text-red-400">{creditError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" disabled={payingCredit} onClick={() => setCreditPayment(null)} className="action secondary">Annuler</button>
              <button type="button" disabled={payingCredit} onClick={() => void payCredit()} className="action">{payingCredit ? 'Paiement...' : 'Confirmer le paiement'}</button>
            </div>
          </div>
        )}
      </Modal>
      <Modal isOpen={pendingDelete !== null} onClose={() => { if (!deletingKey) setPendingDelete(null); }} title="Confirmer la suppression de l’inventaire" size="sm">
        <div className="space-y-5">
          <div className="rounded-xl border border-red-500/20 bg-red-500/10 p-4">
            <p className="font-semibold text-primary">Supprimer cette vente de l’inventaire ?</p>
            <p className="mt-1 text-sm text-secondary">{pendingDelete?.item.produit} · {pendingDelete ? formatDateLong(pendingDelete.date) : ''}</p>
            <p className="mt-2 text-xs text-muted">Cette vente sera masquée de l’inventaire des produits vendus. Les commandes, paiements et stocks ne seront pas modifiés.</p>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPendingDelete(null)} disabled={deletingKey !== null} className="rounded-lg border border-base px-4 py-2 text-sm text-secondary disabled:opacity-50">Annuler</button>
            <button type="button" onClick={() => void deleteHistoryEntry()} disabled={deletingKey !== null} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{deletingKey ? 'Suppression...' : 'Supprimer'}</button>
          </div>
        </div>
      </Modal>
    </section>
  );
};
