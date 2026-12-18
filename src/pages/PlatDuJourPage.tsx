import { useCallback, useEffect, useState } from 'react';
import { ChefHat, Pencil, Plus, RefreshCw, Trash2, UtensilsCrossed } from 'lucide-react';
import toast from 'react-hot-toast';
import { ProductModal } from '../components/Restaurant/Modals/ProductModal';
import type { Product } from '../components/Restaurant/types';
import { platDuJourService, PlatDuJourProduct } from '../services/platDuJourService';
import type { RestaurantRecipeIngredient } from '../services/restaurantService';

const catalog = {
  getRestaurantIngredients: platDuJourService.getIngredients,
  getUnits: platDuJourService.getUnits,
  getProductRecipe: platDuJourService.getProductRecipe,
  getNextRestaurantProductCode: platDuJourService.getNextProductCode,
};

const formatPrice = (value: number) => `${Number(value || 0).toLocaleString('fr-FR')} MGA`;

export default function PlatDuJourPage() {
  const [products, setProducts] = useState<PlatDuJourProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      setProducts(await platDuJourService.getProducts());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Impossible de charger les plats du jour.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadProducts(); }, [loadProducts]);

  const saveProduct = async (data: Record<string, unknown>) => {
    const ingredients = data.ingredients as RestaurantRecipeIngredient[] | undefined;
    if (editingProduct) {
      const response = await platDuJourService.updateProduct(editingProduct.id, {
        nom: String(data.nom || ''),
        prix_vente: Number(data.prix_vente || 0),
        actif: data.actif !== false,
        ingredients: ingredients || [],
      });
      if (!response.success) throw new Error(response.message || 'Impossible de modifier ce plat.');
      toast.success('Plat du jour modifié.');
    } else {
      const response = await platDuJourService.createProduct(data);
      if (!response.success) throw new Error(response.message || 'Impossible de créer ce plat.');
      toast.success('Plat du jour créé.');
    }
    await loadProducts();
  };

  const deleteProduct = async (product: PlatDuJourProduct) => {
    if (!window.confirm(`Supprimer le plat « ${product.nom} » ?`)) return;
    try {
      await platDuJourService.deleteProduct(product.id);
      toast.success('Plat du jour supprimé.');
      await loadProducts();
    } catch (error) {
      const responseMessage = (error as { response?: { data?: { message?: string; error?: { message?: string } } } })
        .response?.data?.message
        || (error as { response?: { data?: { error?: { message?: string } } } }).response?.data?.error?.message;
      toast.error(responseMessage || (error instanceof Error ? error.message : 'La suppression a échoué.'));
    }
  };

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="rounded-2xl bg-accent/10 p-3 text-accent"><ChefHat size={24} /></div>
          <div>
            <h1 className="text-2xl font-bold text-primary">Plat du jour</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted">
              Créez les plats et leurs recettes avec les ingrédients de Cuisine Rooftop. Les plats sont proposés à la vente au Restaurant et au Bar ; leurs ingrédients sont déduits selon les quantités vendues.
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void loadProducts()} disabled={loading} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-base bg-surface-2 px-4 py-2.5 text-sm font-medium text-secondary hover:text-primary disabled:opacity-60">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Actualiser
          </button>
          <button type="button" onClick={() => { setEditingProduct(null); setEditorOpen(true); }} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:brightness-105">
            <Plus size={17} /> Nouveau plat
          </button>
        </div>
      </header>

      {loading ? (
        <div className="rounded-2xl border border-base bg-surface p-10 text-center text-sm text-muted">Chargement des plats du jour…</div>
      ) : products.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-base bg-surface p-10 text-center">
          <UtensilsCrossed size={30} className="mx-auto text-muted" />
          <p className="mt-3 font-semibold text-primary">Aucun plat du jour</p>
          <p className="mt-1 text-sm text-muted">Créez un plat et ajoutez sa recette pour commencer.</p>
        </div>
      ) : (
        <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {products.map((product) => (
            <article key={product.id} className="rounded-2xl border border-base bg-surface p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-primary">{product.nom}</h2>
                  <p className="mt-1 text-sm text-accent">{formatPrice(product.prix_vente)}</p>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${product.actif ? 'bg-success/10 text-success' : 'bg-surface-2 text-muted'}`}>
                  {product.actif ? 'Actif' : 'Inactif'}
                </span>
              </div>
              <div className="mt-4 flex gap-2">
                <button type="button" onClick={() => { setEditingProduct(product); setEditorOpen(true); }} className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-base bg-surface-2 px-3 py-2 text-sm font-medium text-secondary hover:text-primary">
                  <Pencil size={15} /> Modifier
                </button>
                <button type="button" onClick={() => void deleteProduct(product)} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm font-medium text-danger hover:bg-danger/10">
                  <Trash2 size={15} /> Supprimer
                </button>
              </div>
            </article>
          ))}
        </section>
      )}

      <ProductModal
        isOpen={editorOpen}
        onClose={() => { setEditorOpen(false); setEditingProduct(null); }}
        onSubmit={saveProduct}
        products={products}
        categories={[{ id: 0, nom: 'Plat du jour' }]}
        editingProduct={editingProduct}
        initialProduct={editingProduct ? null : { category_nom: 'Plat du jour', afficher_dans_bar: true, envoyer_en_cuisine: false }}
        productionMode
        productionLocationId={9}
        productionCategoryName="Plat du jour"
        productionLabel="un plat du jour"
        productionConsumesIngredients={false}
        productionCatalog={catalog}
      />

    </div>
  );
}
