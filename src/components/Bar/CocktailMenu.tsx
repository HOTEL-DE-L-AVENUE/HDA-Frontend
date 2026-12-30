// src/components/Bar/CocktailMenu.tsx
import React, { useEffect, useMemo, useState } from 'react';
import { BarProduct } from '../../types/bar.type';
import { Button, Input, Modal, Select } from '../UI';
import { Edit3, Plus, Search, Trash2 } from 'lucide-react';
import barService from '../../services/bar.service';
import { useToast } from '../../context/ToastContext';
import { formatCurrency } from '../../utils/data';
import { ProductModal } from '../Restaurant/Modals/ProductModal';
import * as restaurantService from '../../services/restaurantService';
import type { RestaurantIngredient } from '../../services/restaurantService';
import type { Product as RestaurantProduct, Category } from '../Restaurant/types';

// Normalise un nom d'article pour dÃ©tecter les doublons :
// "J&B (70 cl)" et "JB 70cl" donnent la mÃªme clÃ©, "Gordon's" et "Gordons" aussi.
const FORMAT_REGEX = /(\d+(?:[.,]\d+)?)\s*(cl|ml|l)\b|\b(pm|gm)\b/g;

const normalizeName = (value: string) => value
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/(\d)[.,](\d)/g, '$1Â§$2') // protÃ¨ge les dÃ©cimales (1,5 L = 1.5L)
  .replace(/[&'â€™`Â´.\-_/()[\]]/g, ' ')
  .replace(/Â§/g, '.')
  .replace(/\s+/g, ' ')
  .trim();

const getNameParts = (value: string) => {
  const normalized = normalizeName(value);
  const formats = new Set<string>();
  const base = normalized.replace(FORMAT_REGEX, (_match, qty, unit, size) => {
    formats.add(size ? size : `${String(qty).replace(',', '.')}${unit}`);
    return ' ';
  }).replace(/\s+/g, '');
  return { base, formats };
};

// MÃªme nom de base et formats compatibles (identiques, ou l'un des deux sans format prÃ©cisÃ©)
const isSimilarName = (a: string, b: string) => {
  const pa = getNameParts(a);
  const pb = getNameParts(b);
  if (!pa.base || pa.base !== pb.base) return false;
  if (pa.formats.size === 0 || pb.formats.size === 0) return true;
  return [...pa.formats].some((format) => pb.formats.has(format));
};

export const isFoodBarProduct = (product: BarProduct) => {
  if (product.source_module === 'RESTAURANT') return false;
  const category = normalizeName((product.categorie || '').split(/\s*(?:>|\/|\|)\s*/)[0]);
  const unit = normalizeName(product.unite || '');
  const drinkCategories = ['boisson', 'spiritueux', 'vin', 'biere', 'soft', 'sirop', 'champagne', 'cocktail', 'alcool'];
  if (drinkCategories.some((drinkCategory) => category.includes(drinkCategory))) return false;
  if (['bouteille', 'bouteilles', 'canette', 'canettes', 'verre', 'verres', 'litre', 'litres', 'dose'].includes(unit)) return false;
  const name = normalizeName(product.nom);
  const foodNames = ['burger', 'brochette', 'poulet', 'pizza', 'panier', 'marinara', 'zebu', 'steak', 'salade', 'sandwich', 'poisson'];
  return ['plat', 'plats', 'repas', 'entrée', 'entrées', 'entree', 'entrees', 'dessert', 'desserts', 'pizza', 'pizzas', 'cuisine', 'snack', 'fast food', 'accompagnement', 'accompagnements'].includes(category)
    || ['portion', 'portions', 'assiette', 'assiettes', 'panier', 'paniers', 'piece', 'pieces'].includes(unit)
    || foodNames.some((foodName) => name.includes(foodName));
};

export const deduplicateBarProducts = (
  products: BarProduct[],
  stockMap: Record<number, { quantite: number; unite: string; seuil_minimum?: number }> = {},
) => {
  const activeRestaurantProducts = products.filter((product) => product.source_module === 'RESTAURANT');

  return products.reduce<BarProduct[]>((uniqueProducts, product) => {
    const matchingRestaurantProduct = activeRestaurantProducts.some((restaurantProduct) => (
      isSimilarName(restaurantProduct.nom || '', product.nom || '')
    ));

    // Les anciens plats copiés dans le catalogue Bar restent masqués si le plat
    // n'existe plus dans le menu actif du Restaurant.
    if (product.source_module !== 'RESTAURANT' && isFoodBarProduct(product) && !matchingRestaurantProduct) {
      return uniqueProducts;
    }

    const duplicateIndex = uniqueProducts.findIndex((existing) => (
      isSimilarName(existing.nom || '', product.nom || '')
    ));
    if (duplicateIndex === -1) {
      uniqueProducts.push(product);
      return uniqueProducts;
    }

    const existing = uniqueProducts[duplicateIndex];
    const existingIsRestaurantProduct = existing.source_module === 'RESTAURANT';
    const productIsRestaurantProduct = product.source_module === 'RESTAURANT';
    const existingQuantity = Number(stockMap[existing.id]?.quantite ?? existing.quantite ?? 0);
    const productQuantity = Number(stockMap[product.id]?.quantite ?? product.quantite ?? 0);

    // Une entrée du menu Restaurant est la référence lorsqu'elle existe.
    if (productIsRestaurantProduct && !existingIsRestaurantProduct) {
      uniqueProducts[duplicateIndex] = product;
    } else if (productIsRestaurantProduct === existingIsRestaurantProduct && productQuantity > existingQuantity) {
      uniqueProducts[duplicateIndex] = product;
    }
    return uniqueProducts;
  }, []);
};

const readOptionList = (key: string): string[] => {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) || '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
};

interface DrinkRecipeIngredient { stock_key: string; nom: string; unite: string; quantite: number }

const readDrinkRecipe = (raw?: string): DrinkRecipeIngredient[] => {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.stock_key === 'string').map((item) => ({
      stock_key: item.stock_key, nom: String(item.nom || ''), unite: String(item.unite || ''), quantite: Number(item.quantite) || 0,
    })) : [];
  } catch { return []; }
};

interface Props {
  cocktails: BarProduct[];
  stockMap?: Record<number, { quantite: number; unite: string; seuil_minimum?: number }>;
  onStockUpdate?: () => void;
  onAddToOrder?: (cocktail: BarProduct) => boolean | void | Promise<void>;
  onProductAdded?: (newProduct: BarProduct) => void;
  onProductUpdated?: (updatedProduct: BarProduct) => void;
  onProductDeleted?: (productId: number) => void;
  userIsAdmin?: boolean; // Ajout de la prop
  compact?: boolean;
}

type PendingProductDeletion =
  | { kind: 'single'; product: BarProduct }
  | { kind: 'selected'; productIds: number[] };

export const CocktailMenu: React.FC<Props> = ({
  cocktails,
  stockMap,
  onStockUpdate,
  onAddToOrder,
  onProductAdded,
  onProductUpdated,
  onProductDeleted,
  userIsAdmin = false,
  compact = false
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Toutes');
  const [selectedSubcategory, setSelectedSubcategory] = useState('Toutes');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [addItemType, setAddItemType] = useState<'boisson' | 'plat'>('boisson');
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [restaurantProducts, setRestaurantProducts] = useState<RestaurantProduct[]>([]);
  const [restaurantCategories, setRestaurantCategories] = useState<Category[]>([]);
  const [editingRestaurantProduct, setEditingRestaurantProduct] = useState<RestaurantProduct | null>(null);
  const [initialRestaurantProduct, setInitialRestaurantProduct] = useState<Partial<RestaurantProduct> | null>(null);
  const [convertingBarProduct, setConvertingBarProduct] = useState<BarProduct | null>(null);
  const { showToast } = useToast();

  useEffect(() => {
    if (!isModalOpen || addItemType !== 'plat') return;
    let cancelled = false;
    Promise.all([restaurantService.getProducts(), restaurantService.getCategories()])
      .then(([productsResponse, categoriesResponse]) => {
        if (cancelled) return;
        if (productsResponse.success) setRestaurantProducts(productsResponse.data as RestaurantProduct[]);
        if (categoriesResponse.success) setRestaurantCategories(categoriesResponse.data as Category[]);
      })
      .catch((error) => console.error('Erreur chargement du catalogue Restaurant:', error));
    return () => { cancelled = true; };
  }, [isModalOpen, addItemType]);

  useEffect(() => {
    if ((!isModalOpen || addItemType !== 'boisson') && !isEditModalOpen) return;
    restaurantService.getRestaurantIngredients()
      .then((response) => {
        if (!response.success) return;
        setStockIngredients((response.data || []).filter((item) => {
          const isProductionStock = Number(item.location_id) === 12;
          const isFrigoBarStock = Number(item.location_id) === 10;
          const isBarAlcoholStock = item.module === 'BAR' && Number(item.quantite_stock) > 0;
          return isProductionStock || isFrigoBarStock || isBarAlcoholStock;
        }));
      })
      .catch((error) => { console.error('Erreur chargement des articles du stock:', error); showToast('Impossible de charger les articles du stock.', 'error'); });
  }, [isModalOpen, addItemType, isEditModalOpen]);

  // Ã‰tats du formulaire d'ajout
  const [nom, setNom] = useState('');
  const [categorie, setCategorie] = useState('Alcools');
  const [newCategorie, setNewCategorie] = useState('');
  const [customCategories, setCustomCategories] = useState<string[]>(() => readOptionList('hda.bar.product.categories.custom'));
  const [removedCategories, setRemovedCategories] = useState<string[]>(() => readOptionList('hda.bar.product.categories.removed'));
  const [sousCategorie, setSousCategorie] = useState('');
  const [prix, setPrix] = useState('');
  const [quantite, setQuantite] = useState('');
  const [seuilMinimum, setSeuilMinimum] = useState('5');
  const [unite, setUnite] = useState('unités');
  const [newUnite, setNewUnite] = useState('');
  const [customUnits, setCustomUnits] = useState<string[]>(() => readOptionList('hda.bar.product.units.custom'));
  const [removedUnits, setRemovedUnits] = useState<string[]>(() => readOptionList('hda.bar.product.units.removed'));
  const [alcool, setAlcool] = useState(true);
  const [stockIngredients, setStockIngredients] = useState<RestaurantIngredient[]>([]);
  const [recipeIngredients, setRecipeIngredients] = useState<DrinkRecipeIngredient[]>([]);
  const [ingredientSearchByKey, setIngredientSearchByKey] = useState<Record<string, string>>({});
  const [activeIngredientKey, setActiveIngredientKey] = useState<string | null>(null);
  const [editRecipeIngredients, setEditRecipeIngredients] = useState<DrinkRecipeIngredient[]>([]);
  const [editIngredientSearchByKey, setEditIngredientSearchByKey] = useState<Record<string, string>>({});
  const [activeEditIngredientKey, setActiveEditIngredientKey] = useState<string | null>(null);

  // Articles similaires dÃ©tectÃ©s avant l'ajout
  const [duplicateMatches, setDuplicateMatches] = useState<BarProduct[]>([]);
  const [selectedProductIds, setSelectedProductIds] = useState<Set<number>>(new Set());
  const [isDeletingSelected, setIsDeletingSelected] = useState(false);
  const [isDeletingProduct, setIsDeletingProduct] = useState(false);
  const [pendingProductDeletion, setPendingProductDeletion] = useState<PendingProductDeletion | null>(null);

  // Ã‰tats du formulaire de modification
  const [editingProduct, setEditingProduct] = useState<BarProduct | null>(null);
  const [editNom, setEditNom] = useState('');
  const [editCategorie, setEditCategorie] = useState('Alcools');
  const [editSousCategorie, setEditSousCategorie] = useState('');
  const [editPrix, setEditPrix] = useState('');
  const [editQuantite, setEditQuantite] = useState('');
  const [editSeuilMinimum, setEditSeuilMinimum] = useState('5');
  const [editUnite, setEditUnite] = useState('unités');
  const [editAlcool, setEditAlcool] = useState(true);
  const uniteOptions = [
    'unités', 'unité', 'bouteilles', 'bouteille', 'canettes', 'canette', 'litres', 'litre',
    'cl', 'ml', 'L', 'pièces', 'pièce', 'portions', 'portion', 'verres', 'verre',
    'doses', 'dose', 'caisses', 'caisse', 'packs', 'pack', 'paquets', 'paquet',
    'sachets', 'sachet', 'boîtes', 'boîte', 'fûts', 'fût', 'kg', 'g',
  ];
  const categoryOptions = [...new Set([
    'Alcools', 'Spiritueux', 'Vins', 'Bières & Soft', 'Bières', 'Soft', 'Sirop',
    'Champagne', 'Cocktails', 'Autre', 'Autres',
    ...cocktails.map((product) => (product.categorie || '').split(/\s*(?:>|\/|\|)\s*/)[0].trim()).filter(Boolean),
    ...customCategories,
  ])].filter((value) => !removedCategories.some((removed) => removed.toLocaleLowerCase() === value.toLocaleLowerCase()));
  const availableUnitOptions = [...new Set([
    ...uniteOptions,
    ...Object.values(stockMap || {}).map((stock) => stock.unite).filter(Boolean),
    ...customUnits,
  ])].filter((value) => !removedUnits.some((removed) => removed.toLocaleLowerCase() === value.toLocaleLowerCase()));

  const addManagedOption = (kind: 'category' | 'unit', target: 'add' | 'edit' = 'add') => {
    const raw = kind === 'category' ? newCategorie : newUnite;
    const value = raw.trim();
    if (!value) return;
    if (kind === 'category') {
      const next = [...new Set([...customCategories, value])];
      const removed = removedCategories.filter((item) => item.toLocaleLowerCase() !== value.toLocaleLowerCase());
      setCustomCategories(next);
      setRemovedCategories(removed);
      window.localStorage.setItem('hda.bar.product.categories.custom', JSON.stringify(next));
      window.localStorage.setItem('hda.bar.product.categories.removed', JSON.stringify(removed));
      if (target === 'edit') {
        setEditCategorie(value);
        setEditSousCategorie('');
      } else {
        setCategorie(value);
        setSousCategorie('');
      }
      setNewCategorie('');
    } else {
      const next = [...new Set([...customUnits, value])];
      const removed = removedUnits.filter((item) => item.toLocaleLowerCase() !== value.toLocaleLowerCase());
      setCustomUnits(next);
      setRemovedUnits(removed);
      window.localStorage.setItem('hda.bar.product.units.custom', JSON.stringify(next));
      window.localStorage.setItem('hda.bar.product.units.removed', JSON.stringify(removed));
      if (target === 'edit') setEditUnite(value);
      else setUnite(value);
      setNewUnite('');
    }
  };

  const removeManagedOption = (kind: 'category' | 'unit', value: string) => {
    if (!value) return;
    if (kind === 'category') {
      const next = [...new Set([...removedCategories, value])];
      setRemovedCategories(next);
      window.localStorage.setItem('hda.bar.product.categories.removed', JSON.stringify(next));
      if (categorie.toLocaleLowerCase() === value.toLocaleLowerCase()) {
        setCategorie('');
        setSousCategorie('');
      }
      if (editCategorie.toLocaleLowerCase() === value.toLocaleLowerCase()) setEditCategorie('');
    } else {
      const next = [...new Set([...removedUnits, value])];
      setRemovedUnits(next);
      window.localStorage.setItem('hda.bar.product.units.removed', JSON.stringify(next));
      if (unite.toLocaleLowerCase() === value.toLocaleLowerCase()) setUnite('');
      if (editUnite.toLocaleLowerCase() === value.toLocaleLowerCase()) setEditUnite('');
    }
  };

  const handleOpenModal = () => {
    setAddItemType('boisson');
    setNom('');
    setCategorie('Alcools');
    setSousCategorie('');
    setPrix('');
    setQuantite('');
    setSeuilMinimum('5');
    setUnite('unités');
    setAlcool(true);
    setRecipeIngredients([]);
    setIngredientSearchByKey({});
    setIsModalOpen(true);
  };

  const handleCreateRestaurantProduct = async (formData: Record<string, any>) => {
    const { ingredients = [], category_nom, ...productData } = formData;
    let category: Category | null = null;
    if (typeof category_nom === 'string' && category_nom.trim()) {
      category = restaurantCategories.find((item) => item.nom.trim().toLocaleLowerCase() === category_nom.trim().toLocaleLowerCase()) || null;
      if (!category) {
        const response = await restaurantService.createCategory({ nom: category_nom.trim() });
        if (!response.success || !response.data) throw new Error(response.message || 'CrÃ©ation de la catÃ©gorie impossible.');
        category = response.data as Category;
        setRestaurantCategories((current) => [...current, category as Category]);
      }
    }

    const response = await restaurantService.createProduct({
      ...productData,
      category_id: category?.id ?? null,
      prix_achat: 0,
      ingredients,
    });
    if (!response.success) throw new Error(response.message || 'Unable to create restaurant dish.');
    if (convertingBarProduct) await barService.archiveBarProduct(convertingBarProduct.id);
    onStockUpdate?.();
    if (!response.success) throw new Error(response.message || 'CrÃ©ation du plat impossible.');
    showToast('Plat ajoutÃ© avec succÃ¨s au menu du Restaurant.', 'success');
    setIsModalOpen(false);
    setAddItemType('boisson');
  };

  const handleUpdateRestaurantProduct = async (formData: Record<string, any>) => {
    if (!editingRestaurantProduct) return;
    const { ingredients = [], category_nom, ...productData } = formData;
    let category: Category | null = null;
    if (typeof category_nom === 'string' && category_nom.trim()) {
      category = restaurantCategories.find((item) => item.nom.trim().toLowerCase() === category_nom.trim().toLowerCase()) || null;
      if (!category) {
        const response = await restaurantService.createCategory({ nom: category_nom.trim() });
        if (!response.success || !response.data) throw new Error(response.message || 'Category creation failed.');
        category = response.data as Category;
        setRestaurantCategories((current) => [...current, category as Category]);
      }
    }
    const response = await restaurantService.updateProduct(editingRestaurantProduct.id, {
      ...productData,
      category_id: category?.id ?? null,
      ...(convertingBarProduct ? { afficher_dans_bar: true, envoyer_en_cuisine: true } : {}),
    });
    if (!response.success) throw new Error(response.message || 'Product update failed.');
    await restaurantService.saveProductRecipe(editingRestaurantProduct.id, ingredients);
    if (convertingBarProduct) await barService.archiveBarProduct(convertingBarProduct.id);
    setEditingRestaurantProduct(null);
    setIsModalOpen(false);
    setAddItemType('boisson');
    showToast('Plat et recette modifiÃ©s avec succÃ¨s.', 'success');
    onStockUpdate?.();
  };

  const handleOpenEditRestaurantProduct = async (cocktail: BarProduct) => {
    const productId = Number((cocktail as BarProduct & { restaurant_product_id?: number }).restaurant_product_id)
      || Math.abs(Number(cocktail.id));
    try {
      const [productsResponse, categoriesResponse] = await Promise.all([
        restaurantService.getProducts(),
        restaurantService.getCategories(),
      ]);
      if (!productsResponse.success || !categoriesResponse.success) throw new Error('Impossible de charger le plat.');
      const product = (productsResponse.data as RestaurantProduct[]).find((item) => item.id === productId);
      if (!product) throw new Error('Plat Restaurant introuvable.');
      setRestaurantProducts(productsResponse.data as RestaurantProduct[]);
      setRestaurantCategories(categoriesResponse.data as Category[]);
      setEditingRestaurantProduct(product);
      setAddItemType('plat');
      setIsModalOpen(true);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Impossible de modifier ce plat.', 'error');
    }
  };

  const handleConvertBarDish = async (cocktail: BarProduct) => {
    try {
      const [productsResponse, categoriesResponse] = await Promise.all([
        restaurantService.getProducts(),
        restaurantService.getCategories(),
      ]);
      if (!productsResponse.success || !categoriesResponse.success) throw new Error('Impossible de charger le catalogue Restaurant.');
      const products = productsResponse.data as RestaurantProduct[];
      const categories = categoriesResponse.data as Category[];
      setRestaurantProducts(products);
      setRestaurantCategories(categories);
      const normalizedName = normalizeName(cocktail.nom);
      const existing = products.find((product) => normalizeName(product.nom) === normalizedName) || null;
      setConvertingBarProduct(cocktail);
      setEditingRestaurantProduct(existing);
      setInitialRestaurantProduct(existing ? null : {
        nom: cocktail.nom,
        prix_vente: Number(cocktail.prix || 0),
        category_nom: 'Plats',
        afficher_dans_bar: true,
        envoyer_en_cuisine: true,
        type_produit: 'PRODUIT_FINI',
      });
      setAddItemType('plat');
      setIsModalOpen(true);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Impossible de convertir cet article en plat.', 'error');
    }
  };

  const handleOpenEditModal = (cocktail: BarProduct) => {
    if (isFoodBarProduct(cocktail)) {
      void handleConvertBarDish(cocktail);
      return;
    }
    setEditingProduct(cocktail);
    setEditNom(cocktail.nom || '');
    const [productCategory, productSubcategory = ''] = (cocktail.categorie || '').split(/\s*(?:>|\/|\|)\s*/);
    setEditCategorie(productCategory);
    setEditSousCategorie(productSubcategory);
    setEditPrix(String(cocktail.prix ?? ''));
    setEditAlcool(Boolean(cocktail.alcool));

    const currentStock = stockMap?.[cocktail.id];
    setEditQuantite(currentStock ? String(currentStock.quantite) : '0');
    setEditUnite(currentStock?.unite ?? 'unités');
    setEditSeuilMinimum(currentStock?.seuil_minimum ? String(currentStock.seuil_minimum) : '5');
    const currentRecipe = readDrinkRecipe(cocktail.ingredients);
    setEditRecipeIngredients(currentRecipe);
    setEditIngredientSearchByKey(Object.fromEntries(currentRecipe.map((item) => [item.stock_key, item.nom])));

    setIsEditModalOpen(true);
  };

  const getSubcategories = (category: string) => {
    if (category === 'Cocktails') return ['Avec alcool', 'Sans alcool'];
    if (category === 'BiÃ¨res & Soft') return ['PM', 'GM'];
    return [];
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    await createProduct();
  };

  // Ouvre la modification de l'article dÃ©jÃ  inscrit Ã  la place d'un nouvel ajout
  const handleEditExisting = (product: BarProduct) => {
    setDuplicateMatches([]);
    setIsModalOpen(false);
    handleOpenEditModal(product);
  };

  const createProduct = async () => {
    const trimmedNom = nom.trim();
    const parsedPrix = Number(prix.toString().replace(',', '.'));
    const parsedQuantite = Number(quantite);
    const parsedSeuil = Number(seuilMinimum);

    if (!trimmedNom || Number.isNaN(parsedPrix) || parsedPrix < 0) {
      showToast('Veuillez renseigner un nom et un prix valide.', 'error');
      return;
    }

    if (Number.isNaN(parsedQuantite) || parsedQuantite < 0) {
      showToast('Veuillez renseigner un stock initial valide.', 'error');
      return;
    }

    const matches = cocktails.filter((product) => isSimilarName(product.nom || '', trimmedNom));
    if (matches.length > 0) {
      setDuplicateMatches(matches);
      return;
    }

    try {
      setIsSaving(true);
      setDuplicateMatches([]);
      const payload = {
        nom: trimmedNom,
        categorie: sousCategorie ? `${categorie} > ${sousCategorie}` : categorie,
        prix: parsedPrix,
        alcool,
        quantite: parsedQuantite,
        seuil_minimum: parsedSeuil,
        unite: unite.trim(),
        ingredients: JSON.stringify(recipeIngredients.filter((item) => item.stock_key && item.quantite > 0)),
      };

      const created = await barService.createBarProduct(payload);

      showToast('Boisson et stock ajoutÃ©s avec succÃ¨s', 'success');
      if (onProductAdded) {
        onProductAdded(created);
      }
      if (onStockUpdate) {
        onStockUpdate();
      }
      setIsModalOpen(false);
    } catch (err) {
      const error = err as any;
      const message = error?.response?.data?.error?.message
        || error?.response?.data?.message
        || error?.message
        || "Erreur lors de la crÃ©ation de la boisson";
      showToast(message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;

    const trimmedNom = editNom.trim();
    const parsedPrix = Number(editPrix.toString().replace(',', '.'));
    const parsedQuantite = Number(editQuantite);
    const parsedSeuil = Number(editSeuilMinimum);

    if (!trimmedNom || Number.isNaN(parsedPrix) || parsedPrix < 0) {
      showToast('Veuillez renseigner un nom et un prix valide.', 'error');
      return;
    }

    try {
      setIsSaving(true);

      const payload = {
        nom: trimmedNom,
        categorie: editCategorie.trim() ? (editSousCategorie ? `${editCategorie} > ${editSousCategorie}` : editCategorie) : '',
        prix: parsedPrix,
        alcool: editAlcool,
        quantite: Number.isNaN(parsedQuantite) ? 0 : parsedQuantite,
        seuil_minimum: Number.isNaN(parsedSeuil) ? 5 : parsedSeuil,
        unite: editUnite.trim(),
        ingredients: JSON.stringify(editRecipeIngredients.filter((item) => item.stock_key && item.quantite > 0)),
      };

      const updated = await barService.updateBarProduct(editingProduct.id, payload);

      showToast('Boisson modifiÃ©e avec succÃ¨s', 'success');

      if (onProductUpdated) {
        onProductUpdated({
          ...editingProduct,
          ...(typeof updated === 'object' && updated !== null ? updated : {}),
          nom: trimmedNom,
          categorie: editCategorie.trim() ? (editSousCategorie ? `${editCategorie} > ${editSousCategorie}` : editCategorie) : '',
          prix: parsedPrix,
          alcool: editAlcool,
        });
      }

      if (onStockUpdate) {
        onStockUpdate();
      }
      setIsEditModalOpen(false);
    } catch (err) {
      showToast("Erreur lors de la modification de la boisson", 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const requestDeleteProduct = (product: BarProduct) => setPendingProductDeletion({ kind: 'single', product });

  const handleDeleteProduct = async (product: BarProduct) => {
    if (isDeletingProduct) return;
    const isRestaurantProduct = product.source_module === 'RESTAURANT';
    const restaurantProductId = Number((product as BarProduct & { restaurant_product_id?: number }).restaurant_product_id)
      || Math.abs(Number(product.id));
    const productId = isRestaurantProduct ? restaurantProductId : Number(product.id);
    if (!Number.isSafeInteger(productId) || productId <= 0) return;

    setIsDeletingProduct(true);
    try {
      if (isRestaurantProduct) await restaurantService.updateProduct(productId, { afficher_dans_bar: false });
      else await barService.deleteBarProduct(productId);
      setSelectedProductIds((current) => {
        const next = new Set(current);
        next.delete(product.id);
        return next;
      });
      showToast(isRestaurantProduct ? 'Article retiré du Bar avec succès' : 'Article supprimé du catalogue Bar', 'success');
      if (onProductDeleted) {
        onProductDeleted(product.id);
      }
      if (onStockUpdate) {
        onStockUpdate();
      }
    } catch (err: any) {
      const message = err?.response?.data?.message
        || err?.response?.data?.error?.message
        || err?.message
        || "Erreur lors de la suppression de l'article.";
      showToast(message, 'error');
    } finally {
      setPendingProductDeletion(null);
      setIsDeletingProduct(false);
    }
  };

  const getCategoryParts = (cocktail: BarProduct) => {
    const [category, subcategory] = (cocktail.categorie || 'Autres')
      .split(/\s*(?:>|\/|\|)\s*/)
      .map((part) => part.trim())
      .filter(Boolean);
    return { category: category || 'Autres', subcategory: subcategory || '' };
  };

  const isSelectableBarProduct = (product: BarProduct) => (
    product.source_module !== 'RESTAURANT' && !isFoodBarProduct(product)
  );
  const displayedCocktails = useMemo(
    () => deduplicateBarProducts(cocktails, stockMap),
    [cocktails, stockMap],
  );

  useEffect(() => {
    const displayedIds = new Set(displayedCocktails.filter(isSelectableBarProduct).map((product) => product.id));
    setSelectedProductIds((current) => {
      const next = new Set([...current].filter((id) => displayedIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [displayedCocktails]);

  const categoryNames = useMemo(() => ['Toutes', ...Array.from(new Set([
    ...displayedCocktails.map((cocktail) => getCategoryParts(cocktail).category),
    'Accompagnements',
  ]))], [displayedCocktails]);
  const editCategoryOptions = [...new Set(['', ...categoryOptions])];
  const subcategoryNames = useMemo(() => ['Toutes', ...Array.from(new Set(
    displayedCocktails
      .filter((cocktail) => selectedCategory === 'Toutes' || getCategoryParts(cocktail).category === selectedCategory)
      .map((cocktail) => getCategoryParts(cocktail).subcategory)
      .filter(Boolean)
  ))], [displayedCocktails, selectedCategory]);

  // Filtrer les articles selon la recherche et la navigation du terminal.
  const filteredCocktails = useMemo(() => displayedCocktails.filter((cocktail) => {
    const query = searchTerm.trim().toLowerCase();
    const parts = getCategoryParts(cocktail);
    const matchesSearch = !query || cocktail.nom.toLowerCase().includes(query) || cocktail.categorie.toLowerCase().includes(query);
    const matchesCategory = selectedCategory === 'Toutes' || parts.category === selectedCategory;
    const matchesSubcategory = selectedSubcategory === 'Toutes' || parts.subcategory === selectedSubcategory;
    return matchesSearch && matchesCategory && matchesSubcategory;
  }), [displayedCocktails, searchTerm, selectedCategory, selectedSubcategory]);

  const selectCategory = (category: string) => {
    setSelectedCategory(category);
    setSelectedSubcategory('Toutes');
    setSearchTerm('');
  };

  const handleAddArticle = async (cocktail: BarProduct) => {
    const isRestaurantMenuItem = cocktail.source_module === 'RESTAURANT' || isFoodBarProduct(cocktail);
    const stock = stockMap?.[cocktail.id] ?? (cocktail.quantite != null
      ? { quantite: Number(cocktail.quantite), unite: cocktail.unite || 'unités' }
      : undefined);
    // Les plats du Restaurant sont gérés par leurs recettes et n'ont pas
    // forcément de quantité directe dans le stock du Bar.
    if (!isRestaurantMenuItem && (!stock || Number(stock.quantite) <= 0)) {
      showToast('Rupture de stock', 'error');
      return;
    }

    try {
      const added = await onAddToOrder?.(cocktail);
      if (added === false) {
        showToast("CrÃ©ez d'abord une commande", 'error');
        return;
      }
      showToast(`${cocktail.nom} ajoutÃ©`, 'success');
    } catch {
      showToast("Erreur lors de l'ajout", 'error');
    }
  };

  const menuItems = filteredCocktails;
  const hasRestaurantMenuItems = filteredCocktails.some((cocktail) => cocktail.source_module === 'RESTAURANT');
  const selectableMenuItems = menuItems.filter(isSelectableBarProduct);
  const allVisibleSelected = selectableMenuItems.length > 0
    && selectableMenuItems.every((product) => selectedProductIds.has(product.id));

  const toggleProductSelection = (productId: number) => {
    setSelectedProductIds((current) => {
      const next = new Set(current);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  };

  const toggleVisibleSelection = () => {
    setSelectedProductIds((current) => {
      const next = new Set(current);
      if (allVisibleSelected) selectableMenuItems.forEach((product) => next.delete(product.id));
      else selectableMenuItems.forEach((product) => next.add(product.id));
      return next;
    });
  };

  const requestDeleteSelected = () => {
    const selectableIds = new Set(displayedCocktails.filter(isSelectableBarProduct).map((product) => product.id));
    const selectedIds = [...selectedProductIds].filter((id) => selectableIds.has(id));
    if (selectedIds.length === 0 || isDeletingSelected) return;
    setPendingProductDeletion({ kind: 'selected', productIds: selectedIds });
  };

  const handleDeleteSelected = async (requestedIds: number[]) => {
    if (isDeletingSelected) return;
    const selectableIds = new Set(displayedCocktails.filter(isSelectableBarProduct).map((product) => product.id));
    const selectedIds = requestedIds.filter((id) => selectableIds.has(id));
    if (selectedIds.length === 0) {
      setPendingProductDeletion(null);
      return;
    }
    setIsDeletingSelected(true);
    const deletedIds: number[] = [];
    const failedIds: number[] = [];
    try {
      for (const productId of selectedIds) {
        try {
          await barService.deleteBarProduct(productId);
          deletedIds.push(productId);
        } catch (error) {
          console.error(`Erreur lors de la suppression de la boisson #${productId}:`, error);
          failedIds.push(productId);
        }
      }
      deletedIds.forEach((productId) => onProductDeleted?.(productId));
      setSelectedProductIds((current) => {
        const next = new Set(current);
        deletedIds.forEach((productId) => next.delete(productId));
        return next;
      });
      if (deletedIds.length > 0) onStockUpdate?.();
      if (failedIds.length === 0) showToast(`${deletedIds.length} boisson(s) supprimée(s)`, 'success');
      else showToast(`${deletedIds.length} supprimée(s), ${failedIds.length} échec(s). Réessayez pour les articles restants.`, 'error');
    } finally {
      setIsDeletingSelected(false);
      setPendingProductDeletion(null);
    }
  };

  const confirmPendingProductDeletion = async () => {
    if (!pendingProductDeletion || isDeletingSelected || isDeletingProduct) return;
    if (pendingProductDeletion.kind === 'single') {
      await handleDeleteProduct(pendingProductDeletion.product);
    } else {
      await handleDeleteSelected(pendingProductDeletion.productIds);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className={`flex flex-col rounded-xl border border-base bg-surface shadow-sm sm:flex-row sm:items-center sm:justify-between ${compact ? 'gap-2 p-2 sm:gap-3' : 'gap-4 p-4'}`}>
        <div>
          {!compact && <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-accent">Bar & Lounge</p>}
          <h2 className={`font-bold text-primary ${compact ? 'text-lg sm:text-xl' : 'text-xl sm:text-2xl'}`}>
            {hasRestaurantMenuItems ? 'Plats et boissons disponibles' : 'Les boissons disponibles'}
          </h2>
        </div>

        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <Input value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="Rechercher un article" className="w-full pl-9 text-xs sm:text-sm" />
          </div>
          {userIsAdmin && (
            <div className="flex items-center gap-2">
              {selectedProductIds.size > 0 && (
                <Button
                  type="button"
                  icon={<Trash2 size={16} />}
                  onClick={requestDeleteSelected}
                  disabled={isDeletingSelected}
                  className="whitespace-nowrap"
                >
                  {isDeletingSelected ? 'Suppression...' : `Supprimer (${selectedProductIds.size})`}
                </Button>
              )}
              <Button icon={<Plus size={18} />} onClick={handleOpenModal} className="whitespace-nowrap">
                Ajouter une boisson
              </Button>
            </div>
          )}
        </div>
      </div>

      {filteredCocktails.length === 0 ? (
        <div className="rounded-xl border border-base bg-surface py-12 text-center text-sm text-slate-500 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          Aucune boisson trouvée.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2 shadow-md lg:grid-cols-[160px_minmax(0,1fr)]">
          <aside className="sticky top-0 z-20 self-start border-b border-slate-200 bg-white pb-2 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:border-b-0 lg:border-r lg:pb-0">
            <div className="flex gap-2 overflow-x-auto p-1 lg:flex-col lg:gap-1">
              {categoryNames.map((category) => {
                const active = selectedCategory === category;
                return (
                  <button key={category} type="button" aria-pressed={active} onClick={() => selectCategory(category)} className={`flex min-h-11 shrink-0 items-center rounded-lg px-3 py-3 text-left text-xs font-semibold transition lg:w-full ${active ? 'bg-red-500 text-white shadow-lg shadow-red-950/30' : 'bg-transparent text-slate-700 hover:bg-slate-100'}`}>
                    <span>{category}</span>
                  </button>
                );
              })}
            </div>
          </aside>

          <section className="flex min-w-0 flex-col">
            {userIsAdmin && selectableMenuItems.length > 0 && (
              <label className="mb-3 flex min-h-11 items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleVisibleSelection}
                  aria-label="Sélectionner toutes les boissons affichées"
                  className="h-4 w-4 accent-red-600"
                />
                Sélectionner toutes les boissons affichées
              </label>
            )}
            {subcategoryNames.length > 1 && (
              <div className="mb-3 flex shrink-0 gap-2 overflow-x-auto border-b border-slate-200 pb-3">
                {subcategoryNames.map((subcategory) => (
                  <button key={subcategory} type="button" aria-pressed={selectedSubcategory === subcategory} onClick={() => setSelectedSubcategory(subcategory)} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold transition ${selectedSubcategory === subcategory ? 'bg-sky-500 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'}`}>
                    {subcategory}
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 content-start gap-3 pr-1 lg:grid-cols-4">
              {menuItems.map((cocktail) => {
                // Les plats proposés au bar ne sont pas des articles de stock bar.
                // Certains plats historiques sont encore marqués source_module=BAR;
                // on les reconnaît par leur catégorie/unité/nom.
                const isRestaurantMenuItem = cocktail.source_module === 'RESTAURANT' || isFoodBarProduct(cocktail);
                const stock = stockMap?.[cocktail.id] ?? (cocktail.quantite != null
                  ? { quantite: Number(cocktail.quantite), unite: cocktail.unite || 'unités' }
                  : undefined);
                const isOutOfStock = !isRestaurantMenuItem && (!stock || Number(stock.quantite) <= 0);
                return (
                  <div key={cocktail.id} className={`group relative min-h-[112px] rounded-xl border p-3 text-left transition hover:-translate-y-0.5 ${isOutOfStock ? 'border-red-800 bg-red-600 hover:bg-red-600' : 'border-emerald-700/40 bg-[#00bd83] hover:bg-[#00ca8c]'}`}>
                    {userIsAdmin && !isRestaurantMenuItem && (
                      <input
                        type="checkbox"
                        checked={selectedProductIds.has(cocktail.id)}
                        onChange={() => toggleProductSelection(cocktail.id)}
                        onClick={(event) => event.stopPropagation()}
                        aria-label={`Sélectionner ${cocktail.nom}`}
                        className="absolute left-2 top-2 z-10 h-4 w-4 accent-red-600"
                      />
                    )}
                    {onAddToOrder ? (
                      <button type="button" disabled={isOutOfStock} onClick={() => void handleAddArticle(cocktail)} className="flex h-full w-full flex-col items-center justify-center gap-2 text-center text-white disabled:cursor-not-allowed">
                        <span className="text-sm font-bold leading-tight">{cocktail.nom}</span>
                        <span className="text-xs font-semibold text-emerald-950">{formatCurrency(cocktail.prix)}</span>
                        {!isRestaurantMenuItem && (
                          <span className={`text-[11px] font-semibold ${isOutOfStock ? 'text-white' : 'text-emerald-950'}`}>
                            Stock : {stock?.quantite ?? 0} {stock?.unite || 'unités'}
                          </span>
                        )}
                      </button>
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-center text-white">
                        <span className="text-sm font-bold leading-tight">{cocktail.nom}</span>
                        <span className="text-xs font-semibold text-emerald-950">{formatCurrency(cocktail.prix)}</span>
                        {!isRestaurantMenuItem && (
                          <span className={`text-[11px] font-semibold ${isOutOfStock ? 'text-white' : 'text-emerald-950'}`}>
                            Stock : {stock?.quantite ?? 0} {stock?.unite || 'unités'}
                          </span>
                        )}
                      </div>
                    )}
                    {userIsAdmin && (
                      <div className="absolute right-1.5 top-1.5 hidden gap-1 group-hover:flex group-focus-within:flex [@media(hover:none)]:flex" onClick={(event) => event.stopPropagation()}>
                        <button type="button" onClick={() => isRestaurantMenuItem ? void handleOpenEditRestaurantProduct(cocktail) : handleOpenEditModal(cocktail)} className="rounded bg-black/20 p-1 text-white" title="Modifier" aria-label={`Modifier ${cocktail.nom}`}><Edit3 size={13} /></button>
                        <button type="button" onClick={() => requestDeleteProduct(cocktail)} className="rounded bg-black/20 p-1 text-white" title={isRestaurantMenuItem ? 'Retirer du Bar' : 'Supprimer'} aria-label={isRestaurantMenuItem ? `Retirer ${cocktail.nom} du Bar` : `Supprimer ${cocktail.nom}`}><Trash2 size={13} /></button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      <Modal
        isOpen={pendingProductDeletion !== null}
        onClose={() => {
          if (!isDeletingSelected && !isDeletingProduct) setPendingProductDeletion(null);
        }}
        title="Confirmer la suppression"
        size="sm"
      >
        <div className="space-y-4">
          {pendingProductDeletion?.kind === 'selected' ? (
            <>
              <p className="text-sm text-primary">
                Supprimer les {pendingProductDeletion.productIds.length} boissons sélectionnées ?
              </p>
              <p className="text-sm text-secondary">
                Les articles ayant un historique de ventes seront archivés pour le conserver.
              </p>
            </>
          ) : pendingProductDeletion?.kind === 'single' && pendingProductDeletion.product.source_module === 'RESTAURANT' ? (
            <p className="text-sm text-primary">
              Retirer « {pendingProductDeletion.product.nom} » du Bar ? Il restera disponible dans le menu Restaurant.
            </p>
          ) : pendingProductDeletion?.kind === 'single' ? (
            <p className="text-sm text-primary">
              Supprimer « {pendingProductDeletion.product.nom} » du catalogue Bar ? Les articles ayant un historique de ventes seront archivés.
            </p>
          ) : null}
          <div className="flex justify-end gap-2 border-t border-base pt-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setPendingProductDeletion(null)}
              disabled={isDeletingSelected || isDeletingProduct}
            >
              Annuler
            </Button>
            <Button
              type="button"
              variant="danger"
              icon={<Trash2 size={15} />}
              onClick={() => void confirmPendingProductDeletion()}
              disabled={pendingProductDeletion === null || isDeletingSelected || isDeletingProduct}
            >
              {isDeletingSelected || isDeletingProduct ? 'Suppression...' : 'Confirmer'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal d'ajout de boisson */}
      <Modal isOpen={isModalOpen && addItemType === 'boisson'} onClose={() => setIsModalOpen(false)} title="Ajouter une nouvelle boisson" size="xl">
        <form onSubmit={handleCreateProduct} className="space-y-4 sm:space-y-5">
          <section className="rounded-2xl border border-base bg-surface-2 p-3 sm:p-4">
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-surface p-1">
              {([
                { value: 'boisson', label: 'Boisson' },
                { value: 'plat', label: 'Plat' },
              ] as const).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={addItemType === option.value}
                  onClick={() => setAddItemType(option.value)}
                  className={`min-h-11 rounded-lg px-4 py-2.5 text-sm font-semibold transition ${addItemType === option.value
                    ? 'bg-accent text-white shadow-sm'
                    : 'text-secondary hover:bg-surface-2'}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </section>
          <section className="space-y-3 rounded-2xl border border-base bg-surface p-3 sm:p-4">
            <h3 className="text-sm font-semibold text-primary">Informations de la boisson</h3>
            <Input label="Nom de la boisson" value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Ex. Mojito, Whisky" />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select label="Catégorie" value={categorie} onChange={(e) => { setCategorie(e.target.value); setSousCategorie(''); }} options={[{ value: '', label: 'Aucune catégorie' }, ...categoryOptions.map((value) => ({ value, label: value }))]} />
              <Input label="Prix (MGA)" type="number" value={prix} onChange={(e) => setPrix(e.target.value)} placeholder="Ex. 4 000" />
            </div>
          </section>
          {userIsAdmin && <details className="rounded-xl border border-base px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium text-secondary">Gérer les catégories</summary>
            <div className="mt-3 space-y-3">
            {userIsAdmin && categorie && (
              <Button type="button" size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={() => removeManagedOption('category', categorie)}>
                Supprimer cette catégorie
              </Button>
            )}
            {userIsAdmin && (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="min-w-0 flex-1"><Input label="Nouvelle catégorie" value={newCategorie} onChange={(e) => setNewCategorie(e.target.value)} placeholder="Ex. Boissons fraîches" /></div>
                <Button type="button" size="sm" icon={<Plus size={16} />} onClick={() => addManagedOption('category')} className="min-h-11 w-full shrink-0 sm:w-auto">Ajouter</Button>
              </div>
            )}
            </div>
          </details>}
          {getSubcategories(categorie).length > 0 && (
            <Select
              label="Sous-catégorie"
              value={sousCategorie}
              onChange={(e) => setSousCategorie(e.target.value)}
              options={[{ value: '', label: 'Sélectionner une sous-catégorie' }, ...getSubcategories(categorie).map((value) => ({ value, label: value }))]}
            />
          )}
          <section className="space-y-3 rounded-2xl border border-base bg-surface p-3 sm:p-4">
            <h3 className="text-sm font-semibold text-primary">Stock initial</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Quantité initiale au dépôt principal Bar"
              type="number"
              value={quantite}
              onChange={(e) => setQuantite(e.target.value)}
              placeholder="Ex: 50"
            />
            <Input
              label="Seuil d'alerte min."
              type="number"
              value={seuilMinimum}
              onChange={(e) => setSeuilMinimum(e.target.value)}
              placeholder="Ex: 5"
            />
          </div>
          </section>

          <section className="space-y-3 rounded-2xl border border-base bg-surface p-3 sm:p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-primary">Ingrédients de la boisson</h3>
                <p className="text-xs text-muted">Ajoutez les ingrédients de la recette, comme pour un plat.</p>
              </div>
              <Button type="button" variant="secondary" onClick={() => setRecipeIngredients((items) => [...items, { stock_key: '', nom: '', unite: '', quantite: 0 }])} className="min-h-11 shrink-0">
                <Plus size={16} /> Ajouter
              </Button>
            </div>
            <p className="text-xs text-muted">Recherchez un article des dépôts principaux Bar ou Cuisine, ou un produit fabriqué, puis indiquez la quantité utilisée.</p>
            {recipeIngredients.length === 0 && <p className="text-sm text-muted">Aucun ingrédient ajouté.</p>}
            {recipeIngredients.map((ingredient, index) => {
              const rowKey = `drink-${index}`;
              const query = ingredientSearchByKey[rowKey] ?? ingredient.nom;
              const matches = stockIngredients.filter((item) => `${item.nom} ${item.emplacement || ''}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())).slice(0, 30);
              return (
              <div key={`${ingredient.stock_key}-${index}`} className="rounded-lg bg-surface p-3">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_110px_130px_auto]">
                <div className="relative">
                  <Input label="Article du stock" value={query} onFocus={() => setActiveIngredientKey(rowKey)} onBlur={() => window.setTimeout(() => setActiveIngredientKey((current) => current === rowKey ? null : current), 150)} onChange={(event) => { const value = event.target.value; setIngredientSearchByKey((current) => ({ ...current, [rowKey]: value })); setRecipeIngredients((current) => current.map((row, i) => i === index ? { ...row, stock_key: '', nom: value } : row)); setActiveIngredientKey(rowKey); }} placeholder="Rechercher un article du stock" autoComplete="off" />
                  {activeIngredientKey === rowKey && <div className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-base bg-surface shadow-xl">
                    {matches.map((item) => <button key={item.stock_key} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { setRecipeIngredients((current) => current.map((row, i) => i === index ? { ...row, stock_key: item.stock_key, nom: item.nom, unite: item.unite } : row)); setIngredientSearchByKey((current) => ({ ...current, [rowKey]: item.nom })); setActiveIngredientKey(null); }} className="block w-full px-3 py-2 text-left text-sm text-secondary hover:bg-surface-2"><span className="flex justify-between gap-2"><span>{item.nom}</span><span className="shrink-0 text-xs text-muted">{item.emplacement ? `${item.emplacement} · ` : ''}Stock : {Number(item.quantite_stock || 0)} {item.unite}</span></span></button>)}
                    {matches.length === 0 && <p className="px-3 py-2 text-sm text-muted">Aucun article trouvé.</p>}
                  </div>}
                </div>
                <Input label="Quantité" type="number" min={0.001} step={0.001} value={ingredient.quantite || ''} onChange={(event) => setRecipeIngredients((current) => current.map((row, i) => i === index ? { ...row, quantite: Number(event.target.value) } : row))} placeholder="0" />
                <Input label="Unité" value={ingredient.unite} onChange={(event) => setRecipeIngredients((current) => current.map((row, i) => i === index ? { ...row, unite: event.target.value } : row))} placeholder="Unité du stock" />
                <button type="button" onClick={() => { setRecipeIngredients((items) => items.filter((_, i) => i !== index)); setIngredientSearchByKey((current) => { const next = { ...current }; delete next[rowKey]; return next; }); }} className="min-h-11 min-w-11 self-end rounded-lg text-red-600 hover:bg-red-50" aria-label={`Supprimer l'ingrédient ${index + 1}`}><Trash2 size={18} /></button>
                </div>
              </div>
            );})}
          </section>

          <section className="space-y-3 rounded-2xl border border-base bg-surface p-3 sm:p-4">
            <h3 className="text-sm font-semibold text-primary">Paramètres</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Unité (ex. bouteilles, portions, verres)"
              value={unite}
              onChange={(e) => setUnite(e.target.value)}
              options={[{ value: '', label: 'Aucune unité' }, ...availableUnitOptions.map((value) => ({ value, label: value }))]}
            />
            {userIsAdmin && (
              <details className="self-center text-sm">
                <summary className="cursor-pointer font-medium text-secondary">Gérer les unités</summary>
                <div className="mt-2 space-y-2">
                  {unite && <Button type="button" size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={() => removeManagedOption('unit', unite)}>Supprimer « {unite} »</Button>}
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end"><div className="min-w-0 flex-1"><Input label="Nouvelle unité" value={newUnite} onChange={(e) => setNewUnite(e.target.value)} placeholder="Ex. bouteilles" /></div><Button type="button" size="sm" icon={<Plus size={16} />} onClick={() => addManagedOption('unit')} className="min-h-11 w-full shrink-0 sm:w-auto">Ajouter</Button></div>
                </div>
              </details>
            )}
          </div>

          <Select
            label="Contient de l'alcool ?"
            value={alcool ? 'oui' : 'non'}
            onChange={(e) => setAlcool(e.target.value === 'oui')}
            options={[
              { value: 'oui', label: 'Oui' },
              { value: 'non', label: 'Non' },
            ]}
          />
          </section>

          <div className="sticky bottom-0 flex gap-3 border-t border-base bg-surface py-3 pt-4">
            <Button variant="secondary" type="button" onClick={() => setIsModalOpen(false)} className="min-h-12 flex-1">
              Annuler
            </Button>
            <Button type="submit" className="min-h-12 flex-1" disabled={isSaving}>
              {isSaving ? 'Enregistrement...' : 'Enregistrer'}
            </Button>
          </div>
        </form>
      </Modal>
      <ProductModal
        isOpen={isModalOpen && addItemType === 'plat'}
        onClose={() => {
          setIsModalOpen(false);
          setAddItemType('boisson');
          setEditingRestaurantProduct(null);
          setInitialRestaurantProduct(null);
          setConvertingBarProduct(null);
        }}
        onSubmit={editingRestaurantProduct ? handleUpdateRestaurantProduct : handleCreateRestaurantProduct}
        products={restaurantProducts}
        categories={restaurantCategories}
        editingProduct={editingRestaurantProduct}
        initialProduct={initialRestaurantProduct}
      />

      {/* Avertissement : article dÃ©jÃ  inscrit */}
      <Modal isOpen={duplicateMatches.length > 0} onClose={() => setDuplicateMatches([])} title="Article dÃ©jÃ  inscrit" size="md">
        <div className="space-y-4">
          <p className="text-sm text-secondary">
            Â« <span className="font-semibold text-primary">{nom.trim()}</span> Â» ressemble Ã  {duplicateMatches.length > 1 ? 'des articles dÃ©jÃ  inscrits' : 'un article dÃ©jÃ  inscrit'}.
            Voulez-vous modifier l'article existant plutÃ´t que d'en crÃ©er un nouveau ?
          </p>

          <div className="space-y-2">
            {duplicateMatches.map((product) => {
              const stock = stockMap?.[product.id];
              return (
                <div key={product.id} className="flex items-center justify-between gap-3 rounded-lg border border-base bg-surface-2 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-primary">{product.nom}</p>
                    <p className="text-xs text-muted">
                      {product.categorie || 'Sans catégorie'} · {formatCurrency(product.prix)}
                      {stock ? ` Â· Stock : ${stock.quantite} ${stock.unite}` : ''}
                    </p>
                  </div>
                  <Button type="button" icon={<Edit3 size={14} />} onClick={() => handleEditExisting(product)} className="shrink-0">
                    Modifier
                  </Button>
                </div>
              );
            })}
          </div>

          <div className="flex gap-3 pt-2">
            <Button variant="secondary" type="button" onClick={() => setDuplicateMatches([])} className="flex-1">
              Fermer
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal de modification de boisson */}
      <Modal isOpen={isEditModalOpen} onClose={() => setIsEditModalOpen(false)} title="Modifier la boisson" size="md">
        <form onSubmit={handleUpdateProduct} className="space-y-4">
          <Input
            label="Nom de la boisson"
            value={editNom}
            onChange={(e) => setEditNom(e.target.value)}
            placeholder="Ex: Mojito, Whisky..."
          />
          <div className="space-y-2">
            <Select
              label="Catégorie"
              value={editCategorie}
              onChange={(e) => { setEditCategorie(e.target.value); setEditSousCategorie(''); }}
              options={editCategoryOptions.map((category) => ({ value: category, label: category || 'Aucune catégorie' }))}
            />
            {userIsAdmin && editCategorie && (
              <Button type="button" size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={() => removeManagedOption('category', editCategorie)}>
                Supprimer cette catégorie
              </Button>
            )}
            {userIsAdmin && (
              <div className="flex gap-2">
                <Input label="Ajouter une catégorie" value={newCategorie} onChange={(e) => setNewCategorie(e.target.value)} placeholder="Ex. Boissons fraîches" />
                <Button type="button" size="sm" icon={<Plus size={14} />} onClick={() => addManagedOption('category', 'edit')}>Ajouter</Button>
              </div>
            )}
          </div>
          {getSubcategories(editCategorie).length > 0 && (
            <Select
              label="Sous-catégorie"
              value={editSousCategorie}
              onChange={(e) => setEditSousCategorie(e.target.value)}
              options={[{ value: '', label: 'Sélectionner une sous-catégorie' }, ...getSubcategories(editCategorie).map((value) => ({ value, label: value }))]}
            />
          )}
          <Input
            label="Prix (MGA)"
            type="number"
            value={editPrix}
            onChange={(e) => setEditPrix(e.target.value)}
            placeholder="Ex: 4000"
          />

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Stock actuel"
              type="number"
              value={editQuantite}
              onChange={(e) => setEditQuantite(e.target.value)}
              placeholder="Ex: 50"
            />
            <Input
              label="Seuil d'alerte min."
              type="number"
              value={editSeuilMinimum}
              onChange={(e) => setEditSeuilMinimum(e.target.value)}
              placeholder="Ex: 5"
            />
          </div>

          <div className="space-y-2">
            <Select
              label="Unité (ex. bouteilles, portions, verres)"
              value={editUnite}
              onChange={(e) => setEditUnite(e.target.value)}
              options={[{ value: '', label: 'Aucune unité' }, ...availableUnitOptions.map((value) => ({ value, label: value }))]}
            />
            {userIsAdmin && editUnite && (
              <Button type="button" size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={() => removeManagedOption('unit', editUnite)}>
                Supprimer cette unité
              </Button>
            )}
            {userIsAdmin && (
              <div className="flex gap-2">
                <Input label="Ajouter une unité" value={newUnite} onChange={(e) => setNewUnite(e.target.value)} placeholder="Ex. bouteilles" />
                <Button type="button" size="sm" icon={<Plus size={14} />} onClick={() => addManagedOption('unit', 'edit')}>Ajouter</Button>
              </div>
            )}
          </div>

          <section className="space-y-3 rounded-xl border border-base bg-surface-2 p-3">
            <div className="flex items-center justify-between gap-2">
              <div><h3 className="text-sm font-semibold text-primary">Ingrédients de la boisson</h3><p className="text-xs text-muted">Recherchez un article des dépôts principaux ou un produit fabriqué, puis indiquez sa quantité.</p></div>
              <Button type="button" variant="secondary" className="min-h-11 shrink-0" onClick={() => setEditRecipeIngredients((items) => [...items, { stock_key: '', nom: '', unite: '', quantite: 0 }])}><Plus size={16} /> Ajouter</Button>
            </div>
            {editRecipeIngredients.map((ingredient, index) => {
              const rowKey = `edit-drink-${index}`;
              const query = editIngredientSearchByKey[rowKey] ?? ingredient.nom;
              const matches = stockIngredients.filter((item) => `${item.nom} ${item.emplacement || ''}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())).slice(0, 30);
              return <div key={`${ingredient.stock_key}-${index}`} className="grid grid-cols-1 gap-3 rounded-lg bg-surface p-3 md:grid-cols-[minmax(0,1fr)_100px_120px_auto]">
                <div className="relative"><Input label="Article du stock" value={query} onFocus={() => setActiveEditIngredientKey(rowKey)} onBlur={() => window.setTimeout(() => setActiveEditIngredientKey((current) => current === rowKey ? null : current), 150)} onChange={(event) => { const value = event.target.value; setEditIngredientSearchByKey((current) => ({ ...current, [rowKey]: value })); setEditRecipeIngredients((current) => current.map((row, i) => i === index ? { ...row, stock_key: '', nom: value } : row)); setActiveEditIngredientKey(rowKey); }} placeholder="Rechercher un article du stock" autoComplete="off" />
                  {activeEditIngredientKey === rowKey && <div className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-base bg-surface shadow-xl">{matches.map((item) => <button key={item.stock_key} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { setEditRecipeIngredients((current) => current.map((row, i) => i === index ? { ...row, stock_key: item.stock_key, nom: item.nom, unite: item.unite } : row)); setEditIngredientSearchByKey((current) => ({ ...current, [rowKey]: item.nom })); setActiveEditIngredientKey(null); }} className="block w-full px-3 py-2 text-left text-sm text-secondary hover:bg-surface-2"><span className="flex justify-between gap-2"><span>{item.nom}</span><span className="shrink-0 text-xs text-muted">{item.emplacement ? `${item.emplacement} · ` : ''}Stock : {Number(item.quantite_stock || 0)} {item.unite}</span></span></button>)}{matches.length === 0 && <p className="px-3 py-2 text-sm text-muted">Aucun article trouvé.</p>}</div>}
                </div>
                <Input label="Quantité" type="number" min={0.001} step={0.001} value={ingredient.quantite || ''} onChange={(event) => setEditRecipeIngredients((current) => current.map((row, i) => i === index ? { ...row, quantite: Number(event.target.value) } : row))} placeholder="0" />
                <Input label="Unité" value={ingredient.unite} onChange={(event) => setEditRecipeIngredients((current) => current.map((row, i) => i === index ? { ...row, unite: event.target.value } : row))} placeholder="Unité du stock" />
                <button type="button" onClick={() => setEditRecipeIngredients((items) => items.filter((_, i) => i !== index))} className="min-h-11 min-w-11 self-end rounded-lg text-red-600 hover:bg-red-50" aria-label={`Supprimer l'ingrédient ${index + 1}`}><Trash2 size={18} /></button>
              </div>;
            })}
            {editRecipeIngredients.length === 0 && <p className="text-sm text-muted">Aucun ingrédient ajouté.</p>}
          </section>

          <Select
            label="Contient de l'alcool ?"
            value={editAlcool ? 'oui' : 'non'}
            onChange={(e) => setEditAlcool(e.target.value === 'oui')}
            options={[
              { value: 'oui', label: 'Oui' },
              { value: 'non', label: 'Non' },
            ]}
          />

          <div className="flex gap-3 pt-2">
            <Button variant="secondary" type="button" onClick={() => setIsEditModalOpen(false)} className="flex-1">
              Annuler
            </Button>
            <Button type="submit" className="flex-1" disabled={isSaving}>
              {isSaving ? 'Modification...' : 'Enregistrer les modifications'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
