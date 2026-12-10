import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { BarHeader } from '../components/Bar/BarHeader';
import { CocktailMenu } from '../components/Bar/CocktailMenu';
import barService from '../services/bar.service';
import AuthService from '../services/authService';
import { onRealtimeChange } from '../services/realtime.service';
import type { BarProduct, BarStockItem } from '../types/bar.type';
import { isAdmin } from '../utils/permissions';

type ApiList<T> = T[] | { data?: T[] };

const getList = <T,>(response: ApiList<T>): T[] => {
  if (Array.isArray(response)) return response;
  return Array.isArray(response.data) ? response.data : [];
};

export const AlcoholPage: React.FC = () => {
  const userIsAdmin = isAdmin(AuthService.getCurrentUser());
  const [products, setProducts] = useState<BarProduct[]>([]);
  const [stockMap, setStockMap] = useState<Record<number, { quantite: number; unite: string; seuil_minimum?: number }>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError(null);
    try {
      const [productsResponse, stockResponse] = await Promise.all([
        barService.getBarProducts(),
        barService.getBarStock(),
      ]);
      const barProducts = getList(productsResponse as ApiList<BarProduct>);
      const stock = getList(stockResponse as ApiList<BarStockItem>);

      setProducts(barProducts.filter((product) => product.alcool !== false));
      setStockMap(Object.fromEntries(stock.map((item) => [
        item.product_id,
        {
          quantite: item.quantite,
          unite: item.unite || 'unités',
        },
      ])));
    } catch (loadError) {
      console.error('Erreur chargement du catalogue des boissons du Bar:', loadError);
      setError('Le catalogue des boissons est indisponible. Réessayez dans quelques instants.');
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchData();
    const refreshTimer = window.setInterval(() => void fetchData(false), 30_000);
    const unsubscribeRealtime = onRealtimeChange(({ module }) => {
      if (['alcool', 'bar', 'stock', 'global'].includes(module)) void fetchData(false);
    });

    return () => {
      window.clearInterval(refreshTimer);
      unsubscribeRealtime();
    };
  }, [fetchData]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="text-lg text-slate-400">Chargement du catalogue des boissons...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <BarHeader title="Boissons" subtitle="Catalogue des articles du Bar & Lounge" />

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      <CocktailMenu
        cocktails={products}
        stockMap={stockMap}
        userIsAdmin={userIsAdmin}
        compact
        onStockUpdate={() => void fetchData(false)}
        onProductAdded={(product) => setProducts((current) => [...current, product])}
        onProductUpdated={(updatedProduct) => setProducts((current) => current.map((product) =>
          product.id === updatedProduct.id ? updatedProduct : product
        ))}
        onProductDeleted={(productId) => setProducts((current) => current.filter((product) => product.id !== productId))}
      />
    </div>
  );
};

export default AlcoholPage;
