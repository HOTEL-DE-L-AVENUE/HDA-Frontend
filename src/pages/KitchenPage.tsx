import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ChefHat, CheckCircle2, RefreshCw } from 'lucide-react';
import { getKitchenOrders, markKitchenOrderItemReady } from '../services/restaurantService';
import type { Order } from '../types/restaurant';
import { onRealtimeChange } from '../services/realtime.service';

export function KitchenPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [updatingItemId, setUpdatingItemId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const refreshOrders = useCallback(async () => {
    try {
      const response = await getKitchenOrders();
      if (!response.success || !Array.isArray(response.data)) {
        throw new Error(response.message || 'Impossible de charger la file de cuisine.');
      }
      setOrders(response.data);
      setError(null);
    } catch (requestError) {
      const apiError = requestError as {
        response?: { data?: { message?: string; error?: { message?: string } } };
      };
      setError(
        apiError.response?.data?.message
        || apiError.response?.data?.error?.message
        || (requestError instanceof Error ? requestError.message : 'Impossible de charger la file de cuisine.')
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshOrders();
    const intervalId = window.setInterval(() => void refreshOrders(), 10000);
    const unsubscribeRealtime = onRealtimeChange(({ module }) => {
      if (['bar', 'restaurant', 'global'].includes(module)) void refreshOrders();
    });
    return () => {
      window.clearInterval(intervalId);
      unsubscribeRealtime();
    };
  }, [refreshOrders]);

  const markReady = async (itemId: number, orderId: number, sourceModule: 'BAR' | 'RESTAURANT') => {
    setUpdatingItemId(itemId);
    setError(null);
    setMessage(null);
    try {
      const response = await markKitchenOrderItemReady(itemId, sourceModule);
      if (!response.success) {
        throw new Error(response.message || 'Impossible de marquer cet article comme prêt.');
      }
      setMessage(response.data?.statut === 'PRETE'
        ? `Tous les plats de la commande #${orderId} sont prêts.`
        : `Article de la commande #${orderId} marqué comme prêt.`);
      await refreshOrders();
    } catch (requestError) {
      const apiError = requestError as {
        response?: { data?: { message?: string; error?: { message?: string } } };
      };
      setError(
        apiError.response?.data?.message
        || apiError.response?.data?.error?.message
        || (requestError instanceof Error ? requestError.message : 'Impossible de mettre à jour cet article.')
      );
    } finally {
      setUpdatingItemId(null);
    }
  };

  return (
    <main className="mx-auto w-full max-w-6xl space-y-5">
      <header className="flex flex-col gap-3 rounded-2xl border border-base bg-surface p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-accent/15 text-accent">
            <ChefHat size={25} aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">Bar & restaurant</p>
            <h1 className="text-2xl font-bold text-primary">Préparation cuisine</h1>
            <p className="text-sm text-muted">Les articles marqués « Envoyer cet article à la cuisine » apparaissent ici pour le Bar et le Restaurant.</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void refreshOrders()}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-base bg-surface-2 px-4 text-sm font-medium text-primary hover:border-accent"
        >
          <RefreshCw size={16} aria-hidden="true" /> Actualiser
        </button>
      </header>

      {error && (
        <p role="alert" className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          <AlertCircle size={17} aria-hidden="true" /> {error}
        </p>
      )}
      {message && <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-300">{message}</p>}

      {isLoading ? (
        <p className="rounded-xl border border-base bg-surface p-6 text-center text-sm text-muted">Chargement des commandes…</p>
      ) : orders.length === 0 ? (
        <p className="rounded-xl border border-base bg-surface p-8 text-center text-sm text-muted">Aucun plat en préparation pour le moment.</p>
      ) : (
        <section className="grid gap-4 md:grid-cols-2" aria-label="Commandes en préparation">
          {orders.map((order) => (
            <article key={`${order.source_module || 'RESTAURANT'}-${order.id}`} className="space-y-4 rounded-2xl border border-base bg-surface p-5">
              <header className="flex items-start justify-between gap-3 border-b border-base pb-3">
                <div>
                  <h2 className="text-lg font-bold text-primary">Commande {order.source_module === 'BAR' ? 'Bar' : 'Restaurant'} #{order.id}</h2>
                  <p className="text-sm font-semibold text-accent">
                    {order.table_numero || order.location_type || `Commande ${order.id}`}
                  </p>
                  <p className="mt-1 text-xs text-muted">Pris par : {order.creator_name || `${order.creator_prenom || ''} ${order.creator_nom || ''}`.trim() || 'Utilisateur inconnu'}</p>
                </div>
                <span className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-300">
                  {order.statut === 'EN_COURS' ? 'En cours de traitement' : 'À préparer'}
                </span>
              </header>

              {order.notes && <p className="rounded-lg bg-surface-2 p-3 text-sm text-secondary">Note : {order.notes}</p>}

              <ul className="space-y-3">
                {(order.items || []).map((item) => {
                  const isReady = item.statut_cuisine === 'PRETE';
                  return (
                    <li key={item.id} className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 p-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-primary">{item.product_nom || `Article #${item.product_id}`}</p>
                        <p className="text-sm text-muted">
                          Quantité : {item.quantite}
                          {item.cuisson && <span className="mt-1 block rounded bg-accent/10 px-2 py-1 text-xs font-medium text-accent">{item.cuisson.startsWith('Pâtes:') ? 'Choix Duo del Pasta' : 'Cuisson'} : {item.cuisson}</span>}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={isReady || updatingItemId === item.id}
                        onClick={() => void markReady(item.id, order.id, order.source_module === 'BAR' ? 'BAR' : 'RESTAURANT')}
                        className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors disabled:cursor-not-allowed ${
                          isReady
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-accent text-black hover:brightness-110 disabled:opacity-60'
                        }`}
                      >
                        {isReady ? <CheckCircle2 size={16} aria-hidden="true" /> : <ChefHat size={16} aria-hidden="true" />}
                        {isReady ? 'Prêt' : updatingItemId === item.id ? 'Enregistrement…' : 'Marquer prêt'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </article>
          ))}
        </section>
      )}
    </main>
  );
}
