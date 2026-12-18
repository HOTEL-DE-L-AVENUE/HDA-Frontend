// src/components/Restaurant/Tabs/MenuTab.tsx
import React, { useState, useEffect } from 'react';
import { Badge, Button, Modal } from '../../UI';
import { formatCurrency } from '../../../utils/data';
import { Plus, Edit, Trash2, Search, UtensilsCrossed, Eye } from 'lucide-react';
import * as restaurantService from '../../../services/restaurantService';
import type { Product, Category } from '../types';
import type { BarProduct } from '../../../types/bar.type';
import { isAccompanimentMenuCategory } from '../../../utils/accompanimentPricing';

interface MenuTabProps {
  products: Product[];
  barDrinks: BarProduct[];
  alcoholDrinks: BarProduct[];
  categories: Category[];
  userIsAdmin: boolean;
  onAddProduct: () => void;
  onEditProduct: (product: Product) => void;
  onDeleteProduct: (id: number) => void;
}

export const MenuTab: React.FC<MenuTabProps> = ({
  products,
  barDrinks,
  alcoholDrinks,
  categories,
  userIsAdmin,
  onAddProduct,
  onEditProduct,
  onDeleteProduct
}) => {
  const [selectedCategory, setSelectedCategory] = useState<number | string>('tous');
  const [searchTerm, setSearchTerm] = useState('');
  const [productColors, setProductColors] = useState<Record<string, string>>({});
  const [viewingProduct, setViewingProduct] = useState<Product | null>(null);
  const [recipeIngredients, setRecipeIngredients] = useState<Array<{
    ingredient_id: number;
    ingredient_nom: string;
    quantite: number;
    unite: string;
  }>>([]);
  const [recipeLoading, setRecipeLoading] = useState(false);
  const [recipeError, setRecipeError] = useState<string | null>(null);

  // Charger les couleurs du localStorage au chargement et à chaque modification
  useEffect(() => {
    const loadColors = () => {
      const saved = JSON.parse(localStorage.getItem('hda_product_colors') || '{}');
      setProductColors(saved);
    };
    loadColors();
    window.addEventListener('storage', loadColors);
    return () => window.removeEventListener('storage', loadColors);
  }, [products]);

  const menuProducts = products.filter(p =>
    ['MATIERE_PREMIERE', 'PRODUIT_FINI', 'CONSOMMABLE', 'BOISSON', 'SERVICE'].includes(p.type_produit)
    || p.source_module !== 'RESTAURANT'
  );

  const canonicalAccompanimentCategory = categories.find((category) =>
    category.nom.trim().toLocaleLowerCase('fr-FR') === 'accompagnements'
  ) || categories.find((category) => isAccompanimentMenuCategory(category.nom));
  const isSelectedAccompanimentCategory = typeof selectedCategory === 'number'
    && categories.some((category) => category.id === selectedCategory && isAccompanimentMenuCategory(category.nom));

  const filteredProducts = menuProducts.filter(p => {
    const productCategory = categories.find((category) => category.id === p.category_id)?.nom || p.category_nom || '';
    const matchesCategory = selectedCategory === 'tous'
      || (typeof selectedCategory === 'number' && p.category_id === selectedCategory)
      || (isSelectedAccompanimentCategory && isAccompanimentMenuCategory(productCategory));
    const matchesSearch = p.nom.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (p.code && p.code.toLowerCase().includes(searchTerm.toLowerCase()));
    return matchesCategory && matchesSearch;
  });

  const allDrinks = [...barDrinks, ...alcoholDrinks];
  const filteredBarDrinks = allDrinks.filter((drink) => {
    const matchingRestaurantCategory = categories.find((category) => category.nom.trim().toLowerCase() === (drink.categorie || '').trim().toLowerCase());
    const selectedCategoryName = categories.find((category) => category.id === selectedCategory)?.nom || '';
    const matchesCategory = selectedCategory === 'tous'
      || (typeof selectedCategory === 'number' && matchingRestaurantCategory?.id === selectedCategory)
      || (isAccompanimentMenuCategory(selectedCategoryName) && isAccompanimentMenuCategory(drink.categorie))
      || selectedCategory === `bar:${drink.categorie || 'Boisson'}`;
    const normalizedSearch = searchTerm.trim().toLowerCase();
    const matchesSearch = !normalizedSearch ||
      drink.nom.toLowerCase().includes(normalizedSearch) ||
      (drink.categorie || '').toLowerCase().includes(normalizedSearch);
    return matchesCategory && matchesSearch;
  });

  const handleSearchChange = (value: string) => {
    setSearchTerm(value);
    if (!value) {
      setSelectedCategory('tous');
      return;
    }

    const normalizedSearch = value.toLowerCase();
    const matchingProduct = menuProducts.find(p =>
      p.nom.toLowerCase().includes(normalizedSearch) ||
      (p.code && p.code.toLowerCase().includes(normalizedSearch))
    );
    const matchingDrink = [...barDrinks, ...alcoholDrinks].find((drink) =>
      drink.nom.toLowerCase().includes(normalizedSearch) ||
      (drink.categorie || '').toLowerCase().includes(normalizedSearch)
    );
    const matchingCategory = matchingProduct?.category_id;

    if (matchingCategory != null && categories.some(category => category.id === matchingCategory)) {
      setSelectedCategory(matchingCategory);
    } else if (matchingDrink) {
      const sharedCategory = categories.find((category) => category.nom.trim().toLowerCase() === (matchingDrink.categorie || '').trim().toLowerCase());
      setSelectedCategory(sharedCategory?.id ?? `bar:${matchingDrink.categorie || 'Boisson'}`);
    } else {
      setSelectedCategory('tous');
    }
  };

  const handleViewRecipe = async (product: Product) => {
    setViewingProduct(product);
    setRecipeIngredients([]);
    setRecipeError(null);
    setRecipeLoading(true);
    try {
      const response = await restaurantService.getProductRecipe(product.id);
      if (!response.success) {
        throw new Error(response.message || 'Impossible de charger les ingrédients du plat.');
      }
      setRecipeIngredients(response.data);
    } catch (error) {
      console.error('Erreur chargement des ingrédients du plat:', error);
      setRecipeError(
        error instanceof Error ? error.message : 'Impossible de charger les ingrédients du plat.'
      );
    } finally {
      setRecipeLoading(false);
    }
  };

  return (
    <div className="space-y-6 w-full">
      {/* En-tête */}
      <div
        className="rounded-2xl p-4 sm:p-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 shadow-sm"
        style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
      >
        <div>
          <span className="text-xs uppercase tracking-wider text-amber-500 font-bold block mb-1">RESTAURANT & CARTE</span>
          <h3 className="text-primary font-bold text-xl flex items-center gap-2">
            <UtensilsCrossed className="text-amber-500" size={22} />
            Gestion du Menu & Carte
          </h3>
          <p className="text-sm text-subtle mt-0.5">
            {userIsAdmin
              ? "Gérez vos plats, boissons et spécialités par catégorie."
              : "Consultez la carte et les menus disponibles."}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle" size={16} />
            <input
              type="text"
              placeholder="Rechercher un plat..."
              value={searchTerm}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="w-full h-10 pl-9 pr-4 rounded-xl text-sm transition-all"
              style={{
                backgroundColor: 'var(--color-surface-2)',
                border: '1px solid var(--color-border)',
                color: 'var(--color-primary)',
                outline: 'none',
              }}
            />
          </div>

          {/* Bouton d'ajout visible uniquement pour l'admin */}
          {userIsAdmin && (
            <Button icon={<Plus size={16} />} onClick={onAddProduct} className="text-sm h-10 whitespace-nowrap">
              Ajouter un plat
            </Button>
          )}
        </div>
      </div>

      {/* Conteneur unique */}
      <div
        className="rounded-2xl p-4 sm:p-6 shadow-sm"
        style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
      >
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">

          {/* Filtres verticaux (Masque les catégories à 0 et garde "Toutes") */}
          <aside className="space-y-1 rounded-xl border border-base bg-[#171b1c] p-2 lg:sticky lg:top-4 lg:col-span-1 lg:max-h-[calc(100dvh-6rem)] lg:self-start lg:overflow-y-auto">
            <button
              onClick={() => setSelectedCategory('tous')}
              className={`w-full text-left px-3 py-3 rounded-lg text-xs font-semibold transition-all flex justify-between items-center ${selectedCategory === 'tous' ? 'bg-red-500 text-white shadow-lg shadow-red-950/30' : 'text-secondary hover:bg-surface-3'
                }`}
            >
              <span>Toutes</span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-black/10 font-bold">{menuProducts.length + allDrinks.length}</span>
            </button>

            {categories
              .filter((cat) => !isAccompanimentMenuCategory(cat.nom) || cat.id === canonicalAccompanimentCategory?.id)
              .map((cat) => ({
                ...cat,
                count: menuProducts.filter((product) => canonicalAccompanimentCategory?.id === cat.id && isAccompanimentMenuCategory(categories.find((category) => category.id === product.category_id)?.nom || product.category_nom || '') ? true : product.category_id === cat.id).length + allDrinks.filter((drink) => canonicalAccompanimentCategory?.id === cat.id && isAccompanimentMenuCategory(drink.categorie) ? true : (drink.categorie || '').trim().toLowerCase() === cat.nom.trim().toLowerCase()).length,
              }))
              .filter((cat) => cat.count > 0 || isAccompanimentMenuCategory(cat.nom))
              .map((cat) => {
                const isSelected = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`w-full text-left px-3 py-3 rounded-lg text-xs font-semibold transition-all flex justify-between items-center ${isSelected ? 'bg-red-500 text-white shadow-lg shadow-red-950/30' : 'text-secondary hover:bg-surface-3'
                      }`}
                  >
                    <span>{cat.nom}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-black/10 font-bold">{cat.count}</span>
                  </button>
                );
              })}
            {Array.from(new Set(allDrinks.map((drink) => drink.categorie?.trim() || 'Boisson')))
              .filter((drinkCategory) => !categories.some((category) => category.nom.trim().toLowerCase() === drinkCategory.toLowerCase()))
              .map((drinkCategory) => {
                const categoryKey = `bar:${drinkCategory}`;
                const isSelected = selectedCategory === categoryKey;
                const count = allDrinks.filter((drink) => (drink.categorie?.trim() || 'Boisson') === drinkCategory).length;
                return (
                  <button
                    key={categoryKey}
                    type="button"
                    onClick={() => setSelectedCategory(categoryKey)}
                    className={`w-full text-left px-3 py-3 rounded-lg text-xs font-semibold transition-all flex justify-between items-center ${isSelected ? 'bg-red-500 text-white shadow-lg shadow-red-950/30' : 'text-secondary hover:bg-surface-3'}`}
                  >
                    <span>{drinkCategory}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-black/10 font-bold">{count}</span>
                  </button>
                );
              })}
          </aside>

          {/* Grille des produits */}
          <div className="lg:col-span-3">
            {filteredProducts.length === 0 && filteredBarDrinks.length === 0 ? (
              <div
                className="text-center py-16 rounded-2xl border border-dashed p-8"
                style={{ backgroundColor: 'var(--color-surface-2)', borderColor: 'var(--color-border)' }}
              >
                <UtensilsCrossed className="mx-auto text-subtle mb-3" size={40} />
                <p className="text-primary font-medium text-base">Aucun élément trouvé</p>
                <p className="text-sm text-subtle mt-1">Essayez de modifier votre recherche ou changez de catégorie.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredProducts.map((p) => {
                  const categoryObj = categories.find(c => c.id === p.category_id);
                  const isRestaurantProduct = p.source_module === 'RESTAURANT' && p.type_produit === 'PRODUIT_FINI';

                  // Récupère la couleur depuis l'objet produit (BDD) ou le localStorage en secours
                  const customBg = p.couleur || productColors[p.id] || productColors[p.nom?.trim().toLowerCase()] || '';

                  return (
                    <div
                      key={p.id}
                      className="group rounded-2xl p-4 flex flex-col justify-between transition-all hover:shadow-lg border relative"
                      style={{
                        backgroundColor: customBg || 'var(--color-surface-2)',
                        borderColor: customBg ? 'transparent' : 'var(--color-border)',
                        color: customBg ? '#ffffff' : 'inherit',
                      }}
                    >
                      <div>
                        <div className="flex justify-between items-start gap-2 mb-3">
                          <span
                            className="text-xs font-semibold px-2.5 py-1 rounded-lg uppercase tracking-wider border"
                            style={{
                              backgroundColor: customBg ? 'rgba(0,0,0,0.2)' : 'var(--color-surface)',
                              borderColor: customBg ? 'rgba(255,255,255,0.1)' : 'var(--color-border)',
                              color: customBg ? '#ffffff' : 'var(--color-subtle)'
                            }}
                          >
                            {categoryObj ? categoryObj.nom : 'Général'}
                          </span>
                          <Badge variant={p.actif ? 'success' : 'danger'}>
                            {p.actif ? 'Actif' : 'Inactif'}
                          </Badge>
                        </div>

                        <h4
                          className="font-bold text-base line-clamp-1 mb-1 transition-colors"
                          style={{ color: customBg ? '#ffffff' : 'var(--color-primary)' }}
                        >
                          {p.nom}
                        </h4>
                        {p.code && (
                          <p
                            className="text-xs mb-3 font-mono"
                            style={{ color: customBg ? 'rgba(255,255,255,0.8)' : 'var(--color-subtle)' }}
                          >
                            Code: {p.code}
                          </p>
                        )}
                      </div>

                      <div
                        className="pt-3 flex items-center justify-between mt-3 border-t"
                        style={{ borderColor: customBg ? 'rgba(255,255,255,0.2)' : 'var(--color-border)' }}
                      >
                        <div>
                          <span
                            className="text-xs block"
                            style={{ color: customBg ? 'rgba(255,255,255,0.8)' : 'var(--color-subtle)' }}
                          >
                            Prix de vente
                          </span>
                          <span
                            className="text-base sm:text-lg font-bold"
                            style={{ color: customBg ? '#ffffff' : 'var(--color-accent)' }}
                          >
                            {formatCurrency(p.prix_vente)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {isRestaurantProduct && p.type_produit === 'PRODUIT_FINI' && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => void handleViewRecipe(p)}
                              title="Voir les ingrédients"
                              aria-label={`Voir les ingrédients de ${p.nom}`}
                            >
                              <Eye size={14} />
                            </Button>
                          )}
                          {/* Boutons de gestion affichés uniquement si l'utilisateur est admin */}
                          {userIsAdmin && isRestaurantProduct && (
                            <>
                              <Button size="sm" variant="secondary" onClick={() => onEditProduct(p)} title="Modifier">
                                <Edit size={14} />
                              </Button>
                              <Button size="sm" variant="danger" onClick={() => onDeleteProduct(p.id)} title="Supprimer définitivement">
                                <Trash2 size={14} />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {filteredBarDrinks.map((drink) => (
                  <article key={`bar-drink-${drink.id}`} className="group flex min-h-[112px] flex-col items-center justify-center rounded-xl border border-emerald-700/40 bg-[#00bd83] p-3 text-center transition hover:bg-[#00ca8c]">
                    <h4 className="line-clamp-1 text-sm font-bold text-white">{drink.nom}</h4>
                    <span className="mt-2 text-xs font-semibold text-emerald-950">{formatCurrency(drink.prix)}</span>
                    <span className="mt-2 text-[11px] font-medium text-emerald-950">Stock : {drink.quantite ?? 0} {drink.unite || 'unités'}</span>
                  </article>
                ))}
              </div>
            )}
          </div>

        </div>
      </div>

      <Modal
        isOpen={viewingProduct !== null}
        onClose={() => setViewingProduct(null)}
        title={`Ingrédients — ${viewingProduct?.nom || ''}`}
        size="md"
      >
        {recipeLoading ? (
          <p className="text-sm text-secondary">Chargement des ingrédients...</p>
        ) : recipeError ? (
          <p role="alert" className="rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {recipeError}
          </p>
        ) : recipeIngredients.length === 0 ? (
          <p className="text-sm text-secondary">Aucun ingrédient n’est associé à ce plat.</p>
        ) : (
          <ul className="space-y-2">
            {recipeIngredients.map((ingredient) => (
              <li
                key={ingredient.ingredient_id}
                className="flex items-center justify-between gap-4 rounded-lg bg-surface-2 px-3 py-2"
              >
                <span className="text-sm text-primary">{ingredient.ingredient_nom}</span>
                <span className="shrink-0 text-sm font-medium text-secondary">
                  {ingredient.quantite} {ingredient.unite}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Modal>

    </div>
  );
};
