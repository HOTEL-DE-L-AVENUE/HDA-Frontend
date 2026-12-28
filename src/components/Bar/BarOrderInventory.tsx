import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardList, RefreshCw, Search, Trash2 } from 'lucide-react';
import { getBarBusinessModule, getBarHistory, hideBarHistoryEntry } from '../../services/bar.service';
import { onRealtimeChange } from '../../services/realtime.service';
import { formatCurrency } from '../../utils/data';
import { Modal } from '../UI';
import AuthService from '../../services/authService';

type ClosedOrder = Awaited<ReturnType<typeof getBarHistory>>[number];

const formatDate = (value?: string) => {
  if (!value) return 'Date inconnue';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date inconnue' : date.toLocaleString('fr-FR');
};

export const BarOrderInventory: React.FC = () => {
  const moduleLabel = getBarBusinessModule() === 'vip' ? 'VIP' : 'Bar';
  const role = String(AuthService.getCurrentUser()?.role || '').toLowerCase();
  const canDelete = ['admin', 'manager'].includes(role);
  const [orders, setOrders] = useState<ClosedOrder[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ClosedOrder | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadOrders = async () => {
    setLoading(true);
    setError(null);
    try {
      const history = await getBarHistory(true);
      setOrders(history.filter((order) => String(order.statut).toUpperCase() === 'CLOTUREE'));
    } catch (loadError) {
      const response = loadError as { response?: { data?: { error?: { message?: string }; message?: string } }; message?: string };
      setError(response.response?.data?.error?.message || response.response?.data?.message || response.message || 'Impossible de charger les commandes clôturées.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOrders();
    return onRealtimeChange(({ module }) => {
      if (module === getBarBusinessModule() || module === 'global') void loadOrders();
    });
  }, []);

  const visibleOrders = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase('fr-FR');
    return [...orders]
      .filter((order) => {
        if (!normalizedQuery) return true;
        const itemText = (order.items || []).map((item) => `${item.nom || ''} ${item.quantite || ''}`).join(' ');
        const haystack = `#${order.id} ${order.client || ''} ${order.table || ''} ${order.moyen_paiement || ''} ${itemText}`;
        return haystack.toLocaleLowerCase('fr-FR').includes(normalizedQuery);
      })
      .sort((first, second) => new Date(second.cloture_at || second.paid_at || second.created_at || 0).getTime()
        - new Date(first.cloture_at || first.paid_at || first.created_at || 0).getTime());
  }, [orders, query]);

  const closedTotal = visibleOrders.reduce((total, order) => total + Number(order.total || 0), 0);

  const deleteClosedOrder = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await hideBarHistoryEntry('cash_order', String(pendingDelete.id));
      setOrders((current) => current.filter((order) => Number(order.id) !== Number(pendingDelete.id)));
      setPendingDelete(null);
    } catch (deleteError) {
      const response = deleteError as { response?: { data?: { error?: { message?: string }; message?: string } }; message?: string };
      setError(response.response?.data?.error?.message || response.response?.data?.message || response.message || 'Impossible de supprimer la commande de l’inventaire.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-accent/30 bg-surface p-4 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-primary">
              <ClipboardList size={18} className="text-accent" />
              <h2 className="font-semibold">Inventaire {moduleLabel} des commandes clôturées</h2>
            </div>
            <p className="mt-1 text-sm text-secondary">Les commandes quittent la caisse active après clôture et restent consultables ici et dans l’historique.</p>
          </div>
          <button type="button" onClick={() => void loadOrders()} disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-lg border border-base px-3 py-2 text-sm text-secondary hover:text-primary disabled:opacity-50">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Actualiser
          </button>
        </div>

        <label className="mt-4 flex items-center gap-2 rounded-xl border border-base bg-surface-2 px-3 py-2.5">
          <Search size={16} className="shrink-0 text-muted" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher une commande, un client ou un article" className="w-full bg-transparent text-sm text-primary outline-none placeholder:text-muted" />
        </label>

        <div className="mt-4 flex flex-wrap gap-3 text-sm">
          <span className="rounded-lg bg-surface-2 px-3 py-2 text-secondary">Commandes : <strong className="text-primary">{visibleOrders.length}</strong></span>
          <span className="rounded-lg bg-surface-2 px-3 py-2 text-secondary">Total clôturé : <strong className="text-accent">{formatCurrency(closedTotal)}</strong></span>
        </div>
      </div>

      {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">{error}</div>}
      {loading && <div className="rounded-xl border border-base bg-surface p-5 text-sm text-muted">Chargement des commandes clôturées…</div>}
      {!loading && !error && visibleOrders.length === 0 && (
        <div className="rounded-xl border border-base bg-surface p-8 text-center text-sm text-muted">
          {query ? 'Aucune commande ne correspond à la recherche.' : 'Aucune commande clôturée pour le moment.'}
        </div>
      )}

      {!loading && visibleOrders.length > 0 && (
        <div className="space-y-3">
          {visibleOrders.map((order) => (
            <article key={order.id} className="rounded-2xl border border-base bg-surface p-4 sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="font-semibold text-primary">Commande #{order.id}{order.client ? ` · ${order.client}` : ''}</h3>
                  <p className="mt-1 text-xs text-muted">{formatDate(order.cloture_at || order.paid_at || order.created_at)} · Table {order.table || '—'} · {order.moyen_paiement || 'Paiement non renseigné'}</p>
                </div>
                <div className="flex items-start gap-3 sm:text-right">
                  {canDelete && <button type="button" onClick={() => setPendingDelete(order)} disabled={deleting} title="Supprimer de l’inventaire et de l’historique" aria-label={`Supprimer la commande ${order.id} de l’inventaire et de l’historique`} className="rounded-lg p-2 text-muted transition hover:bg-red-500/10 hover:text-red-400 disabled:opacity-50"><Trash2 size={16} /></button>}
                  <p className="text-lg font-bold text-accent">{formatCurrency(Number(order.total || 0))}</p>
                  <span className="inline-flex rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-300">Clôturée</span>
                </div>
              </div>
              <ul className="mt-4 divide-y divide-base border-t border-base">
                {(order.items || []).map((item, index) => (
                  <li key={`${order.id}-${index}`} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="text-secondary">{item.nom || 'Article'} <span className="text-muted">× {Number(item.quantite || 0)}</span></span>
                    <span className="shrink-0 text-primary">{formatCurrency(Number(item.prix || 0) * Number(item.quantite || 0))}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}

      <Modal isOpen={pendingDelete !== null} onClose={() => { if (!deleting) setPendingDelete(null); }} title="Supprimer la commande de l’inventaire ?" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-secondary">La commande #{pendingDelete?.id} sera masquée de l’inventaire et de l’historique. Les mouvements de stock et les paiements resteront enregistrés.</p>
          {error && <p className="text-sm text-red-400">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPendingDelete(null)} disabled={deleting} className="rounded-lg border border-base px-4 py-2 text-sm text-secondary disabled:opacity-50">Annuler</button>
            <button type="button" onClick={() => void deleteClosedOrder()} disabled={deleting} className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><Trash2 size={14} />{deleting ? 'Suppression…' : 'Supprimer'}</button>
          </div>
        </div>
      </Modal>
    </section>
  );
};
