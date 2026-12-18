// src/components/Restaurant/Modals/ProductModal.tsx
import React, { useState, useEffect } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Modal, Input, Select, Button } from '../../UI';
import { useToast } from '../../../context/ToastContext';
import * as restaurantService from '../../../services/restaurantService';
import type { Category, Product } from '../types';
import { isAccompanimentCategory } from '../../../utils/accompanimentPricing';

interface ProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: any) => void;
  products: Product[];
  categories?: Category[];
  editingProduct?: Product | null;
  initialProduct?: Partial<Product> | null;
  productionMode?: boolean;
  productionLocationId?: number;
  productionCategoryName?: string;
  productionLabel?: string;
  productionConsumesIngredients?: boolean;
  productionCatalog?: {
    getRestaurantIngredients: typeof restaurantService.getRestaurantIngredients;
    getUnits: typeof restaurantService.getUnits;
    getProductRecipe: typeof restaurantService.getProductRecipe;
    getNextRestaurantProductCode: typeof restaurantService.getNextRestaurantProductCode;
  };
}

interface RecipeIngredientDraft {
  key: string;
  stock_key: string | null;
  nom: string;
  unite: string;
  quantite: number;
}

interface NewIngredientDraft {
  rowKey: string;
  nom: string;
  unite: string;
  prix_achat: number;
  quantite: number;
  location_id: number;
}

const normalizeProductName = (value: string) => value
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const isSimilarProductName = (first: string, second: string) => {
  const firstName = normalizeProductName(first);
  const secondName = normalizeProductName(second);
  return Boolean(firstName && secondName && firstName === secondName);
};

const isOtherCategory = (name: string) => {
  const normalizedName = normalizeProductName(name);
  return normalizedName === 'autre' || normalizedName === 'autres';
};

const isBeverageCategory = (name: string) => normalizeProductName(name).includes('boisson');

const NEW_UNIT_VALUE = '__new_unit__';

const normalizeUnitText = (value: string) => value
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .toLowerCase();

const unitCodeFromName = (name: string) => normalizeUnitText(name)
  .toUpperCase()
  .replace(/[^A-Z0-9]+/g, '_')
  .replace(/^_+|_+$/g, '');

const matchUnitCode = (rawUnit: string, units: restaurantService.RestaurantUnit[]) => {
  const key = normalizeUnitText(rawUnit);
  return units.find((unit) => normalizeUnitText(unit.code) === key || normalizeUnitText(unit.nom) === key)?.code ?? rawUnit;
};

export const ProductModal: React.FC<ProductModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  products,
  categories = [],
  editingProduct,
  initialProduct = null,
  productionMode = false,
  productionLocationId = 12,
  productionCategoryName = 'Production',
  productionLabel = 'production',
  productionConsumesIngredients = true,
  productionCatalog,
}) => {
  const { showToast } = useToast();
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [isNewCategory, setIsNewCategory] = useState(false);
  const [codePreviewError, setCodePreviewError] = useState<string | null>(null);
  const [availableIngredients, setAvailableIngredients] = useState<restaurantService.RestaurantIngredient[]>([]);
  const [recipeIngredients, setRecipeIngredients] = useState<RecipeIngredientDraft[]>([]);
  const [ingredientsLoading, setIngredientsLoading] = useState(false);
  const [ingredientsLoadError, setIngredientsLoadError] = useState<string | null>(null);
  const [units, setUnits] = useState<restaurantService.RestaurantUnit[]>([]);
  const [addingUnitKey, setAddingUnitKey] = useState<string | null>(null);
  const [newUnitName, setNewUnitName] = useState('');
  const [activeIngredientKey, setActiveIngredientKey] = useState<string | null>(null);
  const [ingredientSearchByKey, setIngredientSearchByKey] = useState<Record<string, string>>({});
  const [creatingIngredientKey, setCreatingIngredientKey] = useState<string | null>(null);
  const [newIngredientDraft, setNewIngredientDraft] = useState<NewIngredientDraft | null>(null);
  const [form, setForm] = useState({
    nom: '',
    code: '',
    prix_vente: 0,
    prix_achat: 0,
    unite: 'PIECE',
    type_produit: 'PRODUIT_FINI' as const,
    category_nom: '',
    actif: true,
    afficher_dans_bar: false,
    envoyer_en_cuisine: true,
    couleur: ''
  });

  useEffect(() => {
    if (!isOpen) return;
    setSubmissionError(null);
    setIsNewCategory(false);
    setNewIngredientDraft(null);
    if (editingProduct) {
      setForm({
        nom: editingProduct.nom || '',
        code: editingProduct.code || '',
        prix_vente: editingProduct.prix_vente || 0,
        prix_achat: editingProduct.prix_achat || 0,
        unite: editingProduct.unite || 'PIECE',
        type_produit: (editingProduct.type_produit || 'PRODUIT_FINI') as any,
        category_nom: editingProduct.category?.nom || editingProduct.category_nom || '',
        actif: editingProduct.actif ?? true,
        afficher_dans_bar: editingProduct.afficher_dans_bar ?? false,
        envoyer_en_cuisine: Boolean(Number(editingProduct.envoyer_en_cuisine)),
        couleur: editingProduct.couleur || ''
      });
    } else {
      setForm({
        nom: initialProduct?.nom || '',
        code: '',
        prix_vente: initialProduct?.prix_vente || 0,
        prix_achat: 0,
        unite: 'PIECE',
        type_produit: 'PRODUIT_FINI',
        category_nom: initialProduct?.category?.nom || initialProduct?.category_nom || '',
        actif: true,
        afficher_dans_bar: initialProduct?.afficher_dans_bar ?? false,
        envoyer_en_cuisine: productionMode ? false : Boolean(initialProduct?.envoyer_en_cuisine ?? true),
        couleur: ''
      });
    }
    if (editingProduct) {
      setCodePreviewError(null);
      return;
    }

    let cancelled = false;
    setCodePreviewError(null);
    (productionCatalog?.getNextRestaurantProductCode || restaurantService.getNextRestaurantProductCode)()
      .then((response) => {
        if (!response.success) throw new Error(response.message || 'Aperçu du code produit indisponible.');
        if (!cancelled) setForm((current) => ({ ...current, code: response.data.code }));
      })
      .catch((error) => {
        if (cancelled) return;
        console.error('Erreur aperçu code plat Restaurant:', error);
        setCodePreviewError('Le code sera généré automatiquement à l\'enregistrement.');
      });
    return () => { cancelled = true; };
  }, [isOpen, editingProduct, initialProduct, productionMode, productionCategoryName]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setIngredientsLoading(true);
    setIngredientsLoadError(null);
    setSubmissionError(null);
    Promise.all([
      (productionCatalog?.getRestaurantIngredients || restaurantService.getRestaurantIngredients)(),
      (productionCatalog?.getUnits || restaurantService.getUnits)(),
      editingProduct
        ? (productionCatalog?.getProductRecipe || restaurantService.getProductRecipe)(editingProduct.id)
        : Promise.resolve({
          success: true,
          message: undefined,
          data: [] as Array<{
            ingredient_id: number;
            stock_key: string;
            quantite: number;
            unite: string;
            ingredient_nom: string;
            ingredient_unite: string;
          }>,
        }),
    ])
      .then(([ingredientsResponse, unitsResponse, recipeResponse]) => {
        if (!ingredientsResponse.success) {
          throw new Error(ingredientsResponse.message || 'Impossible de charger les ingrédients disponibles.');
        }
        if (!unitsResponse.success) {
          throw new Error(unitsResponse.message || 'Impossible de charger les unités.');
        }
        if (!recipeResponse.success) {
          throw new Error(recipeResponse.message || 'Impossible de charger les ingrédients de ce plat.');
        }
        if (cancelled) return;
        setAvailableIngredients(ingredientsResponse.data.filter((item) => productionMode
          ? Number(item.location_id) === productionLocationId
          : [8, 9, 12].includes(Number(item.location_id))));
        setUnits(unitsResponse.data);
        setRecipeIngredients(recipeResponse.data.map((ingredient, index) => ({
          key: `${ingredient.stock_key}-${index}`,
          stock_key: ingredient.stock_key,
          nom: ingredient.ingredient_nom,
          unite: matchUnitCode(ingredient.unite, unitsResponse.data),
          quantite: Number(ingredient.quantite),
        })));
      })
      .catch((error) => {
        if (cancelled) return;
        console.error('Erreur chargement des ingrédients du plat:', error);
        const message = error instanceof Error ? error.message : 'Impossible de charger les ingrédients.';
        setIngredientsLoadError(message);
        setSubmissionError(message);
      })
      .finally(() => {
        if (!cancelled) setIngredientsLoading(false);
      });
    return () => { cancelled = true; };
  }, [isOpen, editingProduct?.id, productionMode, productionLocationId, productionCatalog]);

  const createCustomUnit = async (name: string): Promise<restaurantService.RestaurantUnit> => {
    const code = unitCodeFromName(name);
    const existing = units.find((unit) => unit.code === code || normalizeUnitText(unit.nom) === normalizeUnitText(name));
    if (existing) return existing;
    const response = await restaurantService.createUnit({ code, nom: name });
    if (!response.success) throw new Error(response.message || 'Impossible de créer cette unité.');
    setUnits((current) => [...current, response.data]);
    return response.data;
  };

  const handleAddUnit = async (rowKey: string) => {
    try {
      const unit = await createCustomUnit(newUnitName.trim());
      setRecipeIngredients((current) => current.map((row) => (
        row.key === rowKey ? { ...row, unite: unit.code } : row
      )));
      setNewIngredientDraft((current) => current?.rowKey === rowKey
        ? { ...current, unite: unit.code }
        : current);
      setAddingUnitKey(null);
      setNewUnitName('');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Impossible d\'ajouter cette unité.', 'error');
    }
  };

  const handleCreateIngredient = async (draft: NewIngredientDraft, recipeQuantity: number) => {
    const nom = draft.nom.trim();
    if (!nom) {
      showToast('Le nom de l’ingrédient est requis.', 'error');
      return;
    }
    if (!draft.unite.trim()) {
      showToast('Sélectionnez une unité pour le stock de cet ingrédient.', 'error');
      return;
    }
    if (!Number.isFinite(draft.prix_achat) || draft.prix_achat < 0) {
      showToast('Le prix d’achat doit être positif ou nul.', 'error');
      return;
    }
    if (!Number.isFinite(draft.quantite) || draft.quantite <= 0 || draft.quantite < recipeQuantity) {
      showToast(`Le stock initial doit couvrir la recette (${recipeQuantity} ${draft.unite}).`, 'error');
      return;
    }
    const duplicate = availableIngredients.find((ingredient) => (
      normalizeProductName(ingredient.nom) === normalizeProductName(nom)
    ));
    if (duplicate) {
      showToast(`L’ingrédient « ${duplicate.nom} » existe déjà.`, 'error');
      return;
    }

    setCreatingIngredientKey(draft.rowKey);
    try {
      const response = await restaurantService.createRestaurantIngredient({
        nom,
        unite: draft.unite.trim(),
        prix_achat: draft.prix_achat,
        quantite: draft.quantite,
        location_id: draft.location_id,
      });
      if (!response.success || !response.data) {
        throw new Error(response.message || 'Impossible de créer cet ingrédient.');
      }

      const locationName = draft.location_id === 8 ? 'Cuisine RDC' : 'Cuisine Rooftop';
      const createdIngredient = { ...response.data, stock_key: `ING-${response.data.id}-${draft.location_id}`, quantite_stock: draft.quantite, emplacement: locationName, location_id: draft.location_id };
      setAvailableIngredients((current) => [...current, createdIngredient].sort((a, b) => a.nom.localeCompare(b.nom)));
      setRecipeIngredients((current) => current.map((row) => row.key === draft.rowKey
        ? {
          ...row,
          stock_key: `ING-${createdIngredient.id}-${draft.location_id}`,
          nom: createdIngredient.nom,
          unite: row.unite || matchUnitCode(createdIngredient.unite, units),
        }
        : row));
      setIngredientSearchByKey((current) => ({ ...current, [draft.rowKey]: createdIngredient.nom }));
      setActiveIngredientKey(null);
      setNewIngredientDraft(null);
      showToast(`Ingrédient « ${createdIngredient.nom} » ajouté avec son stock initial.`, 'success');
    } catch (error) {
      const apiError = error as {
        response?: { status?: number; data?: { message?: string; error?: { message?: string } } };
      };
      const message = apiError.response?.data?.message || apiError.response?.data?.error?.message;
      if (apiError.response?.status === 409) {
        showToast(message || `L’ingrédient « ${nom} » existe déjà.`, 'error');
      } else {
        showToast(message || (error instanceof Error ? error.message : 'Impossible de créer cet ingrédient.'), 'error');
      }
    } finally {
      setCreatingIngredientKey(null);
    }
  };

  const unitOptionsFor = (currentUnit: string) => {
    const options = units.map((unit) => ({ value: unit.code, label: unit.nom }));
    if (currentUnit && !options.some((option) => option.value === currentUnit)) {
      options.unshift({ value: currentUnit, label: currentUnit });
    }
    return [
      { value: '', label: 'Choisir' },
      ...options,
      ...(!productionCatalog ? [{ value: NEW_UNIT_VALUE, label: '+ Ajouter une unité' }] : []),
    ];
  };

  const ingredientQueryFor = (ingredient: RecipeIngredientDraft) => (
    ingredientSearchByKey[ingredient.key] ?? ingredient.nom
  );
  const ingredientMatchesFor = (query: string) => {
    const normalizedQuery = normalizeProductName(query);
    return availableIngredients.filter((item) => !normalizedQuery
      || normalizeProductName(item.nom).includes(normalizedQuery));
  };
  const hasExactIngredient = (query: string) => availableIngredients.some((item) => (
    normalizeProductName(item.nom) === normalizeProductName(query)
  ));

  const handleSubmit = async () => {
    if (!form.nom.trim()) return;
    if (ingredientsLoading || ingredientsLoadError) return;
    if (form.actif && isAccompanimentCategory(form.category_nom) && Number(form.prix_vente) <= 0) {
      showToast('Renseignez un prix de vente supérieur à 0 avant d’activer cet accompagnement.', 'error');
      return;
    }
    const invalidIngredient = recipeIngredients.some((ingredient) => (
      !(ingredient.quantite > 0)
      || !ingredient.unite.trim()
      || !ingredient.stock_key
    ));
    if (invalidIngredient) {
      showToast('Chaque ingrédient doit être sélectionné dans le stock et avoir une unité et une quantité positive.', 'error');
      return;
    }

    if (!editingProduct) {
      const matches = products.filter((product) =>
        isSimilarProductName(product.nom, form.nom)
      );
      if (matches.length > 0) {
        showToast(`Le produit « ${form.nom.trim()} » est déjà enregistré et ne peut pas être ajouté une deuxième fois.`, 'error');
        return;
      }
    }
    setSubmissionError(null);

    try {
      const payload: Record<string, unknown> = {
        nom: form.nom.trim(),
        ...(productionMode ? { category_nom: productionCategoryName, afficher_dans_bar: true, envoyer_en_cuisine: false } : {}),
        ingredients: recipeIngredients.map((ingredient) => ({
          stock_key: ingredient.stock_key,
          unite: ingredient.unite.trim(),
          quantite: ingredient.quantite
        }))
      };

      if (editingProduct) {
        Object.assign(payload, {
          prix_vente: Number(form.prix_vente),
          category_nom: productionMode ? productionCategoryName : form.category_nom.trim(),
          actif: form.actif,
          afficher_dans_bar: productionMode ? true : form.afficher_dans_bar,
          envoyer_en_cuisine: productionMode || isBeverageCategory(form.category_nom) ? false : form.envoyer_en_cuisine,
        });
      } else {
        Object.assign(payload, {
          code: form.code,
          category_nom: productionMode ? productionCategoryName : form.category_nom.trim(),
          prix_vente: form.prix_vente,
          prix_achat: 0,
          unite: form.unite,
          type_produit: form.type_produit,
          actif: form.actif,
          afficher_dans_bar: productionMode ? true : form.afficher_dans_bar,
          envoyer_en_cuisine: productionMode || isBeverageCategory(form.category_nom) ? false : form.envoyer_en_cuisine,
          couleur: form.couleur,
        });
      }
      await onSubmit(payload);
      onClose();
    } catch (error) {
      const apiError = error as {
        response?: {
          status?: number;
          data?: { message?: string; error?: { message?: string } };
        };
      };
      const responseMessage = apiError.response?.data?.message
        || apiError.response?.data?.error?.message;
      if (apiError.response?.status === 409) {
        showToast(responseMessage || `Conflit lors de l\'ajout du produit « ${form.nom.trim()} ». Vérifiez son nom et son code.`, 'error');
        return;
      }
      setSubmissionError(responseMessage || (error instanceof Error ? error.message : 'Impossible d\'ajouter ce produit. Veuillez réessayer.'));
    }
  };

  return (
    <>
      <Modal isOpen={isOpen} onClose={onClose} title={productionMode ? (editingProduct ? `Modifier ${productionLabel}` : `Créer ${productionLabel}`) : editingProduct ? "Modifier le plat" : initialProduct ? "Convertir en plat" : "Ajouter un plat"} size="lg">
        <div className="space-y-4">
            <Input
              label={productionMode ? 'Nom du plat fini' : 'Nom du plat'}
          value={form.nom}
          onChange={(e) => {
            setForm({ ...form, nom: e.target.value });
            setSubmissionError(null);
          }}
          placeholder="Ex: Burger Deluxe"
        />
        {editingProduct && (
          <p className="text-xs text-muted">Seul le nom du plat est modifié ici ; sa recette est gérée séparément ci-dessous.</p>
        )}
        {submissionError && (
          <p role="alert" className="rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {submissionError}
          </p>
        )}

        {editingProduct && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Prix de vente (MGA)"
              type="number"
              value={form.prix_vente}
              onChange={(e) => setForm({ ...form, prix_vente: Number(e.target.value) })}
              min={0}
              step={1000}
            />
            {!productionMode && <div className="space-y-2">
              {isNewCategory ? (
                <Input label="Nouvelle catégorie" value={form.category_nom} onChange={(event) => setForm({ ...form, category_nom: event.target.value })} placeholder="Ex: Pizza" autoFocus />
              ) : (
                <Select label="Catégorie" value={form.category_nom} onChange={(event) => {
                  const category_nom = event.target.value;
                  setForm({ ...form, category_nom, envoyer_en_cuisine: isBeverageCategory(category_nom) ? false : true });
                }} options={[{ value: '', label: 'Sans catégorie' }, ...categories.map((category) => ({ value: category.nom, label: category.nom }))]} />
              )}
              <button type="button" onClick={() => { setIsNewCategory((current) => !current); setForm((current) => ({ ...current, category_nom: '' })); }} className="text-sm font-medium text-accent hover:underline">
                {isNewCategory ? 'Choisir une catégorie existante' : '+ Nouvelle catégorie'}
              </button>
            </div>}
          </div>
        )}

        {!editingProduct && (
          <>
            <Input
              label="Code du plat"
              value={form.code}
              readOnly
              placeholder="Génération du code..."
            />
            {codePreviewError && <p className="text-xs text-muted">{codePreviewError}</p>}

            <Input
              label="Prix de vente (MGA)"
              type="number"
              value={form.prix_vente}
              onChange={(e) => setForm({ ...form, prix_vente: Number(e.target.value) })}
              placeholder="0"
              min={0}
              step={1000}
            />
            {!productionMode && <div className="space-y-2">
              {isNewCategory ? (
                <Input label="Nouvelle catégorie (facultatif)" value={form.category_nom} onChange={(event) => setForm({ ...form, category_nom: event.target.value })} placeholder="Ex: Pizza" autoFocus />
              ) : (
                <Select label="Catégorie (facultatif)" value={form.category_nom} onChange={(event) => setForm({ ...form, category_nom: event.target.value })} options={[{ value: '', label: 'Sans catégorie' }, ...categories.map((category) => ({ value: category.nom, label: category.nom }))]} />
              )}
              <button type="button" onClick={() => { setIsNewCategory((current) => !current); setForm((current) => ({ ...current, category_nom: '' })); }} className="text-sm font-medium text-accent hover:underline">
                {isNewCategory ? 'Choisir une catégorie existante' : '+ Nouvelle catégorie'}
              </button>
            </div>}
          </>
        )}

        {!productionMode && <label className="flex items-start gap-3 rounded-xl border border-base bg-surface-2 p-3">
          <input
            type="checkbox"
            checked={form.envoyer_en_cuisine}
            disabled={isBeverageCategory(form.category_nom)}
            onChange={(event) => setForm({ ...form, envoyer_en_cuisine: event.target.checked })}
            className="mt-1 h-4 w-4 accent-[var(--color-accent)]"
          />
          <span>
            <span className="block text-sm font-medium text-primary">Envoyer cet article à la cuisine</span>
            <span className="block text-xs text-muted">Les commandes contenant cet article apparaîtront dans la file de préparation.</span>
          </span>
        </label>}

        <section className="space-y-3 rounded-xl border border-base p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
          <h3 className="text-sm font-semibold text-primary">{productionMode ? 'Ingrédients de fabrication' : 'Ingrédients du plat'}</h3>
          <p className="text-xs text-muted">{productionMode
            ? productionConsumesIngredients
              ? `Seuls les articles de ${productionLocationId === 9 ? 'Cuisine Rooftop' : 'Dépôt Production'} sont proposés. À chaque fabrication, leur stock diminue selon la quantité par pièce multipliée par le nombre fabriqué.`
              : 'Les ingrédients proviennent de Cuisine Rooftop et leur stock diminue lors des ventes au Restaurant ou au Bar.'
            : 'Sélectionnez les ingrédients disponibles dans le stock Restaurant et définissez la quantité nécessaire pour chaque ingrédient.'}</p>
            </div>
            <Button
              variant="secondary"
              onClick={() => setRecipeIngredients((current) => [...current, {
                key: `${Date.now()}-${Math.random()}`,
                stock_key: null,
                nom: '',
                unite: '',
                quantite: 0,
              }])}
              disabled={ingredientsLoading}
            >
              <Plus size={15} /> Ajouter
            </Button>
          </div>
          {ingredientsLoading && <p className="text-xs text-muted">Chargement des ingrédients...</p>}
          {ingredientsLoadError && <p role="alert" className="text-sm text-red-400">{ingredientsLoadError}</p>}
          {!ingredientsLoading && recipeIngredients.length === 0 && (
            <p className="text-sm text-muted">Aucun ingrédient associé à ce plat.</p>
          )}
          {recipeIngredients.map((ingredient) => (
            <div key={ingredient.key} className="space-y-3 rounded-lg bg-surface-2 p-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_110px_160px_auto]">
              <div className="relative">
                <Input
                  label="Ingrédient"
                  value={ingredientQueryFor(ingredient)}
                  onFocus={() => setActiveIngredientKey(ingredient.key)}
                  onBlur={() => window.setTimeout(() => setActiveIngredientKey((current) => (
                    current === ingredient.key ? null : current
                  )), 150)}
                  onChange={(event) => {
                    const value = event.target.value;
                    setIngredientSearchByKey((current) => ({ ...current, [ingredient.key]: value }));
                    setActiveIngredientKey(ingredient.key);
                    setRecipeIngredients((current) => current.map((row) => (
                      row.key === ingredient.key ? { ...row, stock_key: null, nom: value } : row
                    )));
                  }}
                  placeholder="Rechercher ou saisir un ingrédient"
                  autoComplete="off"
                  role="combobox"
                  aria-expanded={activeIngredientKey === ingredient.key}
                  aria-autocomplete="list"
                />
                {activeIngredientKey === ingredient.key && (
                  <div role="listbox" className="absolute z-30 mt-1 max-h-52 w-full overflow-y-auto rounded-lg border border-base bg-surface shadow-xl">
                    {ingredientMatchesFor(ingredientQueryFor(ingredient)).map((item) => (
                      <button
                        key={item.stock_key}
                        type="button"
                        role="option"
                        aria-selected={ingredient.stock_key === item.stock_key}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                          setRecipeIngredients((current) => current.map((row) => row.key === ingredient.key
                            ? {
                              ...row,
                              stock_key: item.stock_key,
                              nom: item.nom,
                              unite: matchUnitCode(item.unite, units),
                            }
                            : row));
                          setIngredientSearchByKey((current) => ({ ...current, [ingredient.key]: item.nom }));
                          setActiveIngredientKey(null);
                        }}
                        className="block w-full px-3 py-2 text-left text-sm text-secondary hover:bg-surface-2 hover:text-primary"
                      >
                        <span className="flex items-center justify-between gap-3">
                          <span>{item.nom}</span>
                          <span className="shrink-0 text-xs text-muted">
                            {item.emplacement ? `${item.emplacement} · ` : ''}Stock : {Number(item.quantite_stock || 0)} {item.unite}
                          </span>
                        </span>
                      </button>
                    ))}
                    {!productionMode && ingredientQueryFor(ingredient).trim() && !hasExactIngredient(ingredientQueryFor(ingredient)) && (
                      <button
                        type="button"
                        role="option"
                        aria-selected="false"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                          setNewIngredientDraft({
                            rowKey: ingredient.key,
                            nom: ingredientQueryFor(ingredient).trim(),
                            unite: ingredient.unite,
                            prix_achat: 0,
                            quantite: 0,
                            location_id: 8,
                          });
                          setActiveIngredientKey(null);
                        }}
                        className="block w-full border-t border-base px-3 py-2 text-left text-sm font-semibold text-accent hover:bg-surface-2 disabled:opacity-60"
                      >
                        Créer « {ingredientQueryFor(ingredient).trim()} » avec son stock
                      </button>
                    )}
                    {ingredientMatchesFor(ingredientQueryFor(ingredient)).length === 0 && !ingredientQueryFor(ingredient).trim() && (
                      <p className="px-3 py-2 text-sm text-muted">Aucun ingrédient disponible.</p>
                    )}
                  </div>
                )}
              </div>
              <Input
                label="Quantité"
                type="number"
                min={0.001}
                step={0.001}
                value={ingredient.quantite || ''}
                onChange={(event) => setRecipeIngredients((current) => current.map((row) => (
                  row.key === ingredient.key ? { ...row, quantite: Number(event.target.value) } : row
                )))}
                placeholder="0"
              />
              <Select
                label="Unité"
                value={ingredient.unite}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === NEW_UNIT_VALUE) {
                    setAddingUnitKey(ingredient.key);
                    setNewUnitName('');
                    return;
                  }
                  setRecipeIngredients((current) => current.map((row) => (
                    row.key === ingredient.key ? { ...row, unite: value } : row
                  )));
                }}
                options={unitOptionsFor(ingredient.unite)}
              />
              <button
                type="button"
                onClick={() => setRecipeIngredients((current) => current.filter((row) => row.key !== ingredient.key))}
                className="self-end rounded-lg p-2 text-red-400 hover:bg-red-500/10"
                aria-label="Supprimer cet ingrédient"
              >
                <Trash2 size={17} />
              </button>
            </div>
            {newIngredientDraft?.rowKey === ingredient.key && (
              <div className="space-y-3 rounded-lg border border-accent/30 bg-surface p-3">
                <p className="text-sm font-semibold text-primary">
                  Nouvel ingrédient : {newIngredientDraft.nom}
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Select
                    label="Dépôt de l’ingrédient"
                    value={String(newIngredientDraft.location_id)}
                    onChange={(event) => setNewIngredientDraft((current) => current?.rowKey === ingredient.key
                      ? { ...current, location_id: Number(event.target.value) }
                      : current)}
                    options={[{ value: '8', label: 'Cuisine RDC' }, { value: '9', label: 'Cuisine Rooftop' }, { value: '12', label: 'Dépôt Production' }]}
                  />
                  <Select
                    label="Unité du stock"
                    value={newIngredientDraft.unite}
                    onChange={(event) => {
                      const value = event.target.value;
                      if (value === NEW_UNIT_VALUE) {
                        setAddingUnitKey(ingredient.key);
                        setNewUnitName('');
                        return;
                      }
                      setNewIngredientDraft((current) => current?.rowKey === ingredient.key
                        ? { ...current, unite: value }
                        : current);
                    }}
                    options={unitOptionsFor(newIngredientDraft.unite)}
                  />
                  <Input
                    label="Prix d’achat (MGA)"
                    type="number"
                    min={0}
                    step={1}
                    value={newIngredientDraft.prix_achat}
                    onChange={(event) => setNewIngredientDraft((current) => current?.rowKey === ingredient.key
                      ? { ...current, prix_achat: Number(event.target.value) }
                      : current)}
                  />
                  <Input
                    label={`Stock initial (${newIngredientDraft.unite || 'unité'})`}
                    type="number"
                    min={Math.max(ingredient.quantite, 0.001)}
                    step={0.001}
                    value={newIngredientDraft.quantite}
                    onChange={(event) => setNewIngredientDraft((current) => current?.rowKey === ingredient.key
                      ? { ...current, quantite: Number(event.target.value) }
                      : current)}
                  />
                </div>
                <p className="text-xs text-muted">
                  Le stock initial doit couvrir la quantité utilisée par ce plat.
                </p>
                <div className="flex justify-end gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => setNewIngredientDraft(null)}
                    disabled={creatingIngredientKey === ingredient.key}
                  >
                    Annuler
                  </Button>
                  <Button
                    onClick={() => void handleCreateIngredient(newIngredientDraft, ingredient.quantite)}
                    disabled={creatingIngredientKey === ingredient.key || !newIngredientDraft.unite}
                  >
                    {creatingIngredientKey === ingredient.key ? 'Ajout en cours...' : 'Créer et sélectionner'}
                  </Button>
                </div>
              </div>
            )}
            {addingUnitKey === ingredient.key && (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <Input
                    autoFocus
                    label="Nouvelle unité"
                    value={newUnitName}
                    onChange={(event) => setNewUnitName(event.target.value)}
                    placeholder="Ex. Paquet, Cuillère à thé"
                  />
                </div>
                <Button onClick={() => handleAddUnit(ingredient.key)} disabled={!newUnitName.trim()}>
                  Ajouter l\'unité
                </Button>
                <Button variant="secondary" onClick={() => setAddingUnitKey(null)}>
                  Annuler
                </Button>
              </div>
            )}
            </div>
          ))}
        </section>


        <div className="flex items-center gap-3 pt-1">
            <input
              type="checkbox"
              checked={form.actif}
              onChange={(e) => setForm({ ...form, actif: e.target.checked })}
              className="w-4 h-4 rounded border-base bg-surface-2 text-accent focus:ring-accent/20"
            />
            <label className="text-secondary text-sm">Produit actif (disponible à la vente)</label>
        </div>

        <label className="flex items-center gap-3 pt-1 text-sm text-secondary">
          <input
            type="checkbox"
            checked={form.afficher_dans_bar}
            onChange={(e) => setForm({ ...form, afficher_dans_bar: e.target.checked })}
            className="w-4 h-4 rounded border-base bg-surface-2 text-accent focus:ring-accent/20"
          />
          Afficher ce plat dans Bar &amp; Cocktails
        </label>

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <Button variant="secondary" onClick={onClose} className="flex-1">Annuler</Button>
          <Button onClick={handleSubmit} className="flex-1" disabled={ingredientsLoading || Boolean(ingredientsLoadError) || !form.nom.trim()}>
            {editingProduct ? 'Modifier' : productionMode ? `Créer ${productionLabel}` : initialProduct ? 'Convertir en plat' : 'Ajouter'}
          </Button>
        </div>
      </div>
      </Modal>
    </>
  );
};
