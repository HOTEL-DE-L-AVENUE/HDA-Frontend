import React, { useEffect, useRef, useState } from 'react';
import { Modal, Button, Input, Select } from '../../UI';
import { formatCurrency } from '../../../utils/data';
import { Plus, Search, XCircle, MapPin, Check, Utensils } from 'lucide-react';
import type { TableRestaurant, Product, Client, Category } from '../types';
import type { BarProduct } from '../../../types/bar.type';
import AuthService from '../../../services/authService';
import { getRestaurantTableLabel, isVipRestaurantTable } from '../../../utils/restaurantTables';
import { apiMessage } from '../../../lib/api';
import { reservationService } from '../../../services/reservation.service';
import { applyAccompanimentPricing, hasOrderedNonAccompaniment, isAccompanimentCategory, isAccompanimentMenuCategory } from '../../../utils/accompanimentPricing';
import { getDiscountedOrderTotal, getOrderDiscountAmount, getOrderSubtotal } from '../../../utils/orderItemDiscount';
import { isAdmin, isCashier } from '../../../utils/permissions';
import './OrderModal.css';

const COOKING_LEVELS = ['Bleu', 'Saignant', 'Saignant Plus', 'À point', 'À point Plus', 'Bien cuit'];
const PASTA_TYPES = ['Penne', 'Tagliatelle', 'Rigatoni', 'Spaghetti', 'Macaroni'];
const PASTA_SAUCES = ['Fromage', 'Arrabbiata', 'Blanche', 'Citron', 'Moutarde au miel', 'Forestière', 'Pesto', 'Alfredo', 'Pomodoro', 'Carbonara', 'Crémeuse', 'Bolognaise'];
const DISH_CATEGORIES_WITHOUT_STOCK = new Set(['accompagnements', 'desserts', 'duo del pasta', 'pizza', 'plat du jour', 'plats', 'tapas']);
type SelectedItem = { product_id: number; source_module?: 'RESTAURANT' | 'BAR'; source_product_id?: number; nom: string; quantite: number; prix: number; prix_catalogue?: number; remise_pourcentage?: number; categorie?: string; offert?: boolean; tarif_accompagnement_manuel?: boolean; cuisson?: string; unite_consommation?: string | null };
type OrderDraft = { table: string; client: string; nombrePersonnes: string; moyenPaiement: string; specialPersonName: string; notes: string; selectedItems: SelectedItem[]; remiseGlobalePourcentage: string; selectedLocation?: string };
type IngredientStockDetail = {
  ingredient_id: number;
  nom: string;
  unite: string;
  disponible: number;
  requis: number;
  suffisant: boolean;
  articles: { product_id: number; nom: string; quantite: number; unite: string }[];
};
type ChamberReservationOption = {
  value: string;
  label: string;
  clientId: number;
  reservationId: number;
  roomId: number;
};
interface OrderModalProps { isOpen: boolean; onClose: () => void; tables: TableRestaurant[]; products: Product[]; barDrinks: BarProduct[]; categories: Category[]; clients: Client[]; onSubmit: (data: any) => void | Promise<void>; orderToEdit?: any; initialTableId?: string; initialLocation?: string; }

function getIngredientStockDetails(error: unknown): IngredientStockDetail[] | null {
  const responseData = (error as {
    response?: { data?: { error?: { details?: unknown } } };
  } | null | undefined)?.response?.data;
  const details = responseData?.error?.details;
  if (!Array.isArray(details)) return null;

  const isDetail = (value: unknown): value is IngredientStockDetail => {
    if (!value || typeof value !== 'object') return false;
    const detail = value as Record<string, unknown>;
    return typeof detail.ingredient_id === 'number'
      && typeof detail.nom === 'string'
      && typeof detail.unite === 'string'
      && typeof detail.disponible === 'number'
      && typeof detail.requis === 'number'
      && typeof detail.suffisant === 'boolean'
      && Array.isArray(detail.articles)
      && detail.articles.every((article) => {
        if (!article || typeof article !== 'object') return false;
        const entry = article as Record<string, unknown>;
        return typeof entry.product_id === 'number'
          && typeof entry.nom === 'string'
          && typeof entry.quantite === 'number'
          && typeof entry.unite === 'string';
      });
  };

  return details.length > 0 && details.every(isDetail) ? details : null;
}

function getRestaurantOrderDraftKey(userId: number | string | undefined, table: string, location?: string) {
  if (userId == null) return null;
  const scope = location
    ? `location-${location.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}-table-${table || '0'}`
    : `table-${table || 'unselected'}`;
  return `hda.restaurant.order-draft.v2:${userId}:${scope}`;
}

function hasDraftContent(draft: OrderDraft) {
  return draft.selectedItems.length > 0
    || Boolean(draft.notes.trim() || draft.specialPersonName.trim() || draft.client || draft.nombrePersonnes !== '1' || draft.moyenPaiement !== 'ESPECES');
}

function parseOrderDraft(serialized: string): OrderDraft | null {
  try {
    const value = JSON.parse(serialized);
    if (!value || typeof value !== 'object' || !Array.isArray(value.selectedItems)) return null;
    if (!value.selectedItems.every((item: any) => item && typeof item.nom === 'string' && Number(item.quantite) > 0 && Number.isFinite(Number(item.prix)))) return null;
    return {
      table: String(value.table || ''),
      client: String(value.client || ''),
      nombrePersonnes: String(value.nombrePersonnes || '1'),
      moyenPaiement: String(value.moyenPaiement || 'ESPECES'),
      specialPersonName: String(value.specialPersonName || ''),
      notes: String(value.notes || ''),
      selectedItems: value.selectedItems,
      remiseGlobalePourcentage: String(value.remiseGlobalePourcentage || '0'),
      selectedLocation: typeof value.selectedLocation === 'string' ? value.selectedLocation : undefined,
    };
  } catch {
    return null;
  }
}

function mapOrderItems(items: any[], products: Product[]): SelectedItem[] {
  return items.map((item: any) => {
    const isBarItem = item.source_module === 'BAR';
    const product = products.find((candidate) => candidate.id === Number(item.product_id));
    const savedPrice = Number(item.prix_unitaire ?? item.prix ?? product?.prix_vente ?? 0);
    const catalogPrice = Number(item.prix_catalogue ?? product?.prix_vente ?? savedPrice);
    const category = item.categorie || product?.category_nom || product?.category?.nom;
    return {
      product_id: isBarItem ? 0 : Number(item.product_id),
      source_module: isBarItem ? 'BAR' : 'RESTAURANT',
      source_product_id: isBarItem ? Number(item.source_product_id) : undefined,
      nom: item.product_nom || item.product?.nom || product?.nom || item.nom || `Produit #${item.product_id}`,
      quantite: Number(item.quantite) || 1,
      prix: catalogPrice,
      prix_catalogue: catalogPrice,
      remise_pourcentage: 0,
      categorie: category,
      offert: savedPrice === 0 && isAccompanimentCategory(category),
      tarif_accompagnement_manuel: isAccompanimentCategory(category),
      cuisson: item.cuisson,
      unite_consommation: item.unite_consommation || product?.unite || null,
    };
  });
}

export const OrderModal: React.FC<OrderModalProps> = ({ isOpen, onClose, tables, products, barDrinks, categories, clients, onSubmit, orderToEdit, initialTableId, initialLocation }) => {
  const currentUser = AuthService.getCurrentUser();
  const canOnlyAddItems = ['caisse', 'caissier', 'hotesse', 'serveur'].includes(currentUser?.role?.toLowerCase() || '');
  const currentUserId = currentUser?.id_admin ?? currentUser?.id;
  const [table, setTable] = useState('');
  const [client, setClient] = useState('');
  const [nombrePersonnes, setNombrePersonnes] = useState('1');
  const [moyenPaiement, setMoyenPaiement] = useState('ESPECES');
  const [remiseGlobalePourcentage, setRemiseGlobalePourcentage] = useState('0');
  const [specialPersonName, setSpecialPersonName] = useState('');
  const [chamberReservationOptions, setChamberReservationOptions] = useState<ChamberReservationOption[]>([]);
  const [selectedChamberReservation, setSelectedChamberReservation] = useState('');
  const [showChamberSuggestions, setShowChamberSuggestions] = useState(false);
  const [isLoadingChamberReservations, setIsLoadingChamberReservations] = useState(false);
  const [notes, setNotes] = useState('');
  const [showNotes, setShowNotes] = useState(false);
  const [selectedItems, setSelectedItems] = useState<SelectedItem[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [menuCategory, setMenuCategory] = useState('Toutes');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [stockShortageDetails, setStockShortageDetails] = useState<IngredientStockDetail[] | null>(null);
  const [selectedLocation, setSelectedLocation] = useState<string | undefined>(initialLocation);
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [showCookingModal, setShowCookingModal] = useState(false);
  const [selectedProductForCooking, setSelectedProductForCooking] = useState<Product | null>(null);
  const [showPastaChoiceModal, setShowPastaChoiceModal] = useState(false);
  const [selectedProductForPasta, setSelectedProductForPasta] = useState<Product | null>(null);
  const [selectedPasta, setSelectedPasta] = useState<string[]>([]);
  const [selectedPastaSauce, setSelectedPastaSauce] = useState<string[]>([]);
  const [draftRestored, setDraftRestored] = useState(false);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const draftKeyRef = useRef<string | null>(null);
  const skipNextDraftWriteRef = useRef(false);
  const draftBaselineRef = useRef('');
  const productsRef = useRef(products);
  productsRef.current = products;
  const makeDraft = (draftTable = table, draftLocation = selectedLocation): OrderDraft => ({
    table: draftTable,
    client,
    nombrePersonnes,
    moyenPaiement,
    specialPersonName,
    notes,
    selectedItems,
    remiseGlobalePourcentage,
    selectedLocation: draftLocation,
  });
  const persistDraft = (key: string | null, draft: OrderDraft) => {
    if (!key) return false;
    try {
      if (hasDraftContent(draft)) localStorage.setItem(key, JSON.stringify(draft));
      else localStorage.removeItem(key);
      return true;
    } catch {
      setFeedback('Impossible de sauvegarder le brouillon sur cet appareil.');
      return false;
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    skipNextDraftWriteRef.current = true;
    setFeedback(null);
    const initialTable = String(orderToEdit?.table_id || orderToEdit?.table?.id || initialTableId || '');
    const initialLocationValue = orderToEdit?.location_type || initialLocation;
    const draftKey = orderToEdit ? null : getRestaurantOrderDraftKey(currentUserId, initialTable, initialLocationValue);
    draftKeyRef.current = draftKey;
    let restoredDraft: OrderDraft | null = null;
    if (draftKey) {
      try {
        const serialized = localStorage.getItem(draftKey);
        const parsed = serialized ? parseOrderDraft(serialized) : null;
        if (parsed && parsed.table === initialTable && parsed.selectedLocation === initialLocationValue) {
          restoredDraft = parsed;
        } else if (serialized) {
          localStorage.removeItem(draftKey);
        }
      } catch {
        setFeedback('Impossible de récupérer le brouillon sur cet appareil.');
      }
    }

    setTable(restoredDraft?.table ?? initialTable);
    setSelectedLocation(restoredDraft?.selectedLocation ?? initialLocationValue);
    setClient(restoredDraft?.client ?? String(orderToEdit?.client_id || orderToEdit?.client?.id || ''));
    setNombrePersonnes(restoredDraft?.nombrePersonnes ?? String(orderToEdit?.nombre_personnes || 1));
    setMoyenPaiement(restoredDraft?.moyenPaiement ?? orderToEdit?.moyen_paiement ?? orderToEdit?.moyen_paiement_prevu ?? 'ESPECES');
    setRemiseGlobalePourcentage(restoredDraft?.remiseGlobalePourcentage ?? String(orderToEdit?.remise_globale_pourcentage || 0));
    setSpecialPersonName(restoredDraft?.specialPersonName ?? orderToEdit?.special_person_name ?? '');
    setSelectedChamberReservation('');
    setNotes(restoredDraft?.notes ?? orderToEdit?.notes ?? '');
    setShowNotes(Boolean(restoredDraft?.notes || orderToEdit?.notes));
    setSelectedItems(restoredDraft?.selectedItems ?? mapOrderItems(orderToEdit?.items || [], productsRef.current));
    setDraftRestored(Boolean(restoredDraft));
    setDraftNotice(restoredDraft ? 'Brouillon récupéré pour cette table.' : null);
    const initialDraft = restoredDraft || {
      table: initialTable,
      client: String(orderToEdit?.client_id || orderToEdit?.client?.id || ''),
      nombrePersonnes: String(orderToEdit?.nombre_personnes || 1),
      moyenPaiement: orderToEdit?.moyen_paiement || orderToEdit?.moyen_paiement_prevu || 'ESPECES',
      remiseGlobalePourcentage: String(orderToEdit?.remise_globale_pourcentage || 0),
      specialPersonName: orderToEdit?.special_person_name || '',
      notes: orderToEdit?.notes || '',
      selectedItems: mapOrderItems(orderToEdit?.items || [], productsRef.current),
      selectedLocation: initialLocationValue,
    };
    draftBaselineRef.current = JSON.stringify(initialDraft);
    setSearchTerm('');
    setMenuCategory('Toutes');
    setShowCookingModal(false);
    setSelectedProductForCooking(null);
    setShowPastaChoiceModal(false);
    setSelectedProductForPasta(null);
    setSelectedPasta([]);
    setSelectedPastaSauce([]);
  }, [isOpen, orderToEdit, initialTableId, initialLocation, currentUserId]);

  useEffect(() => {
    if (!isOpen || selectedLocation !== 'Chambre') {
      setChamberReservationOptions([]);
      setSelectedChamberReservation('');
      setShowChamberSuggestions(false);
      return;
    }

    let cancelled = false;
    setShowChamberSuggestions(true);
    setIsLoadingChamberReservations(true);
    void (async () => {
      try {
        const activeGuests = await reservationService.getActiveRoomGuests();
        const options = activeGuests
          .flatMap((guest) => {
            const reservationId = Number(guest.reservation_id);
            const roomId = Number(guest.room_id);
            if (!reservationId || !roomId) return [];
            const clientName = [guest.client_prenom, guest.client_nom].filter(Boolean).join(' ').trim();
            const guestName = [guest.guest_prenom, guest.guest_nom].filter(Boolean).join(' ').trim();
            const roomLabel = guest.room_numero ? `Chambre ${guest.room_numero}` : `Chambre ${roomId}`;
            const names = new Set([clientName, guestName].filter(Boolean));
            if (!names.size) names.add(`Client #${guest.client_id || reservationId}`);
            return Array.from(names).map((name) => ({
              value: `${reservationId}:${name}`,
              label: `${name} — ${roomLabel}`,
              clientId: Number(guest.client_id) || 0,
              reservationId,
              roomId,
            }));
          })
          .filter((option, index, list) => list.findIndex((entry) => entry.value === option.value) === index)
          .sort((first, second) => first.label.localeCompare(second.label, 'fr'));

        if (cancelled) return;
        setChamberReservationOptions(options);
        if (orderToEdit) {
          const existingOption = options.find((option) => (
            Number(orderToEdit.hotel_reservation_id) > 0
              ? option.reservationId === Number(orderToEdit.hotel_reservation_id)
              : option.label === orderToEdit.special_person_name
          ));
          if (existingOption) {
            setSelectedChamberReservation(existingOption.value);
            setShowChamberSuggestions(false);
          }
        }
      } catch (error) {
        console.error('Erreur chargement réservations hôtel pour Restaurant:', error);
        if (!cancelled) {
          setChamberReservationOptions([]);
          setFeedback('La liste des clients de réservation n’a pas pu être chargée.');
        }
      } finally {
        if (!cancelled) setIsLoadingChamberReservations(false);
      }
    })();

    return () => { cancelled = true; };
  }, [isOpen, selectedLocation, orderToEdit]);

  useEffect(() => {
    if (!isOpen || orderToEdit) return;
    if (skipNextDraftWriteRef.current) {
      skipNextDraftWriteRef.current = false;
      return;
    }
    const activeDraftKey = draftKeyRef.current;
    if (!activeDraftKey) {
      setFeedback('Le brouillon ne peut pas être sauvegardé : identifiant utilisateur indisponible.');
      return;
    }
    const draft = makeDraft();
    const serializedDraft = JSON.stringify(draft);
    if (serializedDraft === draftBaselineRef.current) return;
    if (persistDraft(activeDraftKey, draft)) draftBaselineRef.current = serializedDraft;
  }, [isOpen, orderToEdit, table, client, nombrePersonnes, moyenPaiement, specialPersonName, notes, selectedItems, remiseGlobalePourcentage, selectedLocation, draftRestored]);

  const handleSelectLocation = (nextTable: string, nextLocation?: string) => {
    if (!orderToEdit) {
      const currentDraftKey = draftKeyRef.current;
      const nextDraftKey = getRestaurantOrderDraftKey(currentUserId, nextTable, nextLocation);
      if (currentDraftKey !== nextDraftKey) {
        if (currentDraftKey && !persistDraft(currentDraftKey, makeDraft())) return;
        let nextDraft: OrderDraft | null = null;
        try {
          const serialized = nextDraftKey ? localStorage.getItem(nextDraftKey) : null;
          const parsed = serialized ? parseOrderDraft(serialized) : null;
          if (parsed && parsed.table === nextTable && parsed.selectedLocation === nextLocation) {
            nextDraft = parsed;
          } else if (serialized && nextDraftKey) {
            localStorage.removeItem(nextDraftKey);
          }
        } catch {
          setFeedback('Impossible de charger le brouillon de cette table.');
          return;
        }

        draftKeyRef.current = nextDraftKey;
        skipNextDraftWriteRef.current = true;
        const draftToRestore: OrderDraft = nextDraft || {
          table: nextTable,
          client: '',
          nombrePersonnes: '1',
          moyenPaiement: 'ESPECES',
          remiseGlobalePourcentage: '0',
          specialPersonName: '',
          notes: '',
          selectedItems: [],
          selectedLocation: nextLocation,
        };
        draftBaselineRef.current = JSON.stringify(draftToRestore);
        setDraftRestored(Boolean(nextDraft));
        setDraftNotice(nextDraft ? 'Brouillon récupéré pour cette table.' : null);
        setClient(draftToRestore.client);
        setNombrePersonnes(draftToRestore.nombrePersonnes);
        setMoyenPaiement(draftToRestore.moyenPaiement);
        setRemiseGlobalePourcentage(draftToRestore.remiseGlobalePourcentage);
        setSpecialPersonName(draftToRestore.specialPersonName);
        setNotes(draftToRestore.notes);
        setShowNotes(Boolean(draftToRestore.notes));
        setSelectedItems(draftToRestore.selectedItems);
      }
    } else {
      setSpecialPersonName('');
    }

    setTable(nextTable);
    setSelectedLocation(nextLocation);
    setShowLocationPicker(false);
    setFeedback(null);
  };

  const closeModal = () => {
    setShowCookingModal(false);
    setShowPastaChoiceModal(false);
    setSelectedProductForPasta(null);
    setStockShortageDetails(null);
    onClose();
  };
  const handleClose = () => {
    const activeDraftKey = draftKeyRef.current;
    if (activeDraftKey) {
      try {
        localStorage.removeItem(activeDraftKey);
      } catch {
        setFeedback('Impossible de supprimer le brouillon sur cet appareil.');
        return;
      }
    }
    closeModal();
  };
  const handleBackdropClose = () => {
    const activeDraftKey = draftKeyRef.current;
    if (activeDraftKey && !persistDraft(activeDraftKey, makeDraft())) return;
    closeModal();
  };
  const handleDiscardDraft = () => {
    const activeDraftKey = draftKeyRef.current;
    if (!activeDraftKey) return;
    try {
      localStorage.removeItem(activeDraftKey);
    } catch {
      setFeedback('Impossible de supprimer le brouillon sauvegardé.');
      return;
    }
    skipNextDraftWriteRef.current = true;
    setDraftRestored(false);
    setDraftNotice(null);
    setFeedback(null);
    setClient('');
    setNombrePersonnes('1');
    setMoyenPaiement('ESPECES');
    setRemiseGlobalePourcentage('0');
    setSpecialPersonName('');
    setNotes('');
    setShowNotes(false);
    setSelectedItems([]);
    draftBaselineRef.current = JSON.stringify({
      table,
      client: '',
      nombrePersonnes: '1',
      moyenPaiement: 'ESPECES',
      remiseGlobalePourcentage: '0',
      specialPersonName: '',
      notes: '',
      selectedItems: [],
      selectedLocation,
    } satisfies OrderDraft);
  };
  const addProductToOrder = (product: Product, cuisson?: string) => setSelectedItems((previous) => {
    const category = product.category_nom || product.category?.nom;
    const isAccompaniment = isAccompanimentCategory(category);
    const offert = isAccompaniment && hasOrderedNonAccompaniment(previous);
    const existing = previous.find((item) => item.source_module !== 'BAR' && item.product_id === product.id && item.cuisson === cuisson && (!isAccompaniment || item.offert === offert));
    if (existing) return applyAccompanimentPricing(previous.map((item) => item === existing ? { ...item, quantite: item.quantite + 1 } : item));
    const price = Number(product.prix_vente) || 0;
    return applyAccompanimentPricing([...previous, { product_id: product.id, source_module: 'RESTAURANT', nom: product.nom, quantite: 1, unite_consommation: product.unite || null, prix: isAccompaniment && offert ? 0 : price, prix_catalogue: price, categorie: category, offert, tarif_accompagnement_manuel: false, cuisson }]);
  });
  const addBarDrinkToOrder = (drink: BarProduct) => setSelectedItems((previous) => applyAccompanimentPricing((() => { const existing = previous.find((item) => item.source_module === 'BAR' && item.source_product_id === drink.id); if (existing) return previous.map((item) => item === existing ? { ...item, quantite: item.quantite + 1 } : item); const price = Number(drink.prix) || 0; return [...previous, { product_id: 0, source_module: 'BAR', source_product_id: drink.id, nom: drink.nom, quantite: 1, prix: price, prix_catalogue: price, categorie: drink.categorie, unite_consommation: drink.unite_consommation || drink.unite || null }]; })()));
  const handleAddItem = (product: Product) => {
    const category = product.category_nom || product.category?.nom || categories.find((entry) => entry.id === product.category_id)?.nom || '';
    if (category.trim().toLocaleLowerCase('fr-FR') === 'duo del pasta') {
      setSelectedProductForPasta(product);
      setSelectedPasta([]);
      setSelectedPastaSauce([]);
      setShowPastaChoiceModal(true);
      return;
    }
    if (product.nom.toLowerCase().includes('zébu') || product.nom.toLowerCase().includes('zebu')) {
      setSelectedProductForCooking(product);
      setShowCookingModal(true);
      return;
    }
    addProductToOrder(product);
  };
  const closePastaChoiceModal = () => {
    setShowPastaChoiceModal(false);
    setSelectedProductForPasta(null);
    setSelectedPasta([]);
    setSelectedPastaSauce([]);
  };
  const confirmPastaChoice = () => {
    if (!selectedProductForPasta || selectedPasta.length !== 2 || selectedPastaSauce.length !== 2) return;
    addProductToOrder(selectedProductForPasta, `Pâtes: ${selectedPasta.join(' + ')} | Sauces: ${selectedPastaSauce.join(' + ')}`);
    closePastaChoiceModal();
  };
  const togglePastaChoice = (pasta: string) => setSelectedPasta((current) => (
    current.includes(pasta)
      ? current.filter((choice) => choice !== pasta)
      : current.length < 2 ? [...current, pasta] : current
  ));
  const togglePastaSauceChoice = (sauce: string) => setSelectedPastaSauce((current) => (
    current.includes(sauce)
      ? current.filter((choice) => choice !== sauce)
      : current.length < 2 ? [...current, sauce] : current
  ));
  const handleUpdateItemQuantity = (index: number, delta: number) => setSelectedItems((previous) => applyAccompanimentPricing(previous.flatMap((item, itemIndex) => { if (itemIndex !== index) return [item]; const quantity = item.quantite + delta; return quantity > 0 ? [{ ...item, quantite: quantity }] : []; })));
  const handleSetItemQuantity = (index: number, value: number) => setSelectedItems((previous) => applyAccompanimentPricing(previous.map((item, itemIndex) => {
    if (itemIndex !== index) return item;
    const quantity = Number.isFinite(value) ? Math.max(1, Math.floor(value)) : 1;
    return { ...item, quantite: quantity };
  })));
  const handleToggleAccompanimentPricing = (index: number) => setSelectedItems((previous) => applyAccompanimentPricing(previous.map((item, itemIndex) => itemIndex === index
    ? { ...item, offert: !item.offert, remise_pourcentage: 0, tarif_accompagnement_manuel: true }
    : item)));
  const canApplyDiscount = isAdmin(currentUser) || isCashier(currentUser);
  const subtotal = getOrderSubtotal(selectedItems);
  const discountRate = Number(remiseGlobalePourcentage) || 0;
  const discountAmount = getOrderDiscountAmount(subtotal, discountRate);
  const total = getDiscountedOrderTotal(subtotal, discountRate);
  const selectedArticleCount = selectedItems.reduce((sum, item) => sum + item.quantite, 0);
  const menuItems = products.filter((product) => {
    const category = product.category_nom || categories.find((entry) => entry.id === product.category_id)?.nom;
    const matchesCategory = menuCategory === 'Toutes'
      || (menuCategory === 'Accompagnements' ? isAccompanimentMenuCategory(category) : category === menuCategory);
    return Number(product.actif) === 1 && matchesCategory
      && (!searchTerm.trim() || product.nom.toLowerCase().includes(searchTerm.trim().toLowerCase()));
  });
  const menuBarDrinks = barDrinks.filter((drink) => (menuCategory === 'Toutes' || (menuCategory === 'Accompagnements' ? isAccompanimentMenuCategory(drink.categorie) : (drink.categorie || 'Boisson') === menuCategory)) && (!searchTerm.trim() || drink.nom.toLowerCase().includes(searchTerm.trim().toLowerCase()) || (drink.categorie || '').toLowerCase().includes(searchTerm.trim().toLowerCase())));
  const orderProductCategories = products
    .filter((product) => Number(product.actif) === 1)
    .map((product) => (product.category_nom || categories.find((entry) => entry.id === product.category_id)?.nom || '').trim())
    .filter(Boolean);
  const orderDrinkCategories = barDrinks.map((drink) => drink.categorie?.trim() || 'Boisson');
  const availableMenuCategories = [...orderProductCategories, ...orderDrinkCategories];
  const menuCategories = [
    'Toutes',
    ...new Set(availableMenuCategories.filter((name) => !isAccompanimentMenuCategory(name))),
    ...(availableMenuCategories.some(isAccompanimentMenuCategory) ? ['Accompagnements'] : []),
  ];
  const selectedTable = tables.find((restaurantTable) => String(restaurantTable.id) === table);
  const selectedLocationLabel = selectedLocation || (selectedTable
    ? `Table ${getRestaurantTableLabel(selectedTable.numero)}${isVipRestaurantTable(selectedTable.numero) ? ' · VIP' : ''}`
    : 'Choisir une table');
  const selectedClient = clients.find((clientItem) => String(clientItem.id) === client);
  const selectedChamberOption = chamberReservationOptions.find((option) => option.value === selectedChamberReservation);
  const chamberReservationId = selectedChamberOption?.reservationId || Number(orderToEdit?.hotel_reservation_id) || null;
  const chamberRoomId = selectedChamberOption?.roomId || Number(orderToEdit?.room_id) || null;
  const isPokerGratuit = ['POKER GRATUIT', 'POCKER GRATUIT', 'GRATUIT POCKER', 'POKER', 'POCKER'].includes(String(selectedLocation || '').trim().toUpperCase());
  const clientInputValue = selectedLocation === 'Chambre' && selectedChamberOption
    ? selectedChamberOption.label
    : selectedClient
    ? `${selectedClient.nom}${selectedClient.prenom ? ` ${selectedClient.prenom}` : ''}`.trim()
    : client;
  const chamberSuggestionSearch = selectedChamberOption ? '' : clientInputValue.trim().toLocaleLowerCase('fr-FR');
  const visibleChamberSuggestions = chamberReservationOptions.filter((option) =>
    !chamberSuggestionSearch || option.label.toLocaleLowerCase('fr-FR').includes(chamberSuggestionSearch)
  );

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    setStockShortageDetails(null);
    if (!table || selectedItems.length === 0) {
      setFeedback('Sélectionnez une table et au moins un article.');
      return;
    }
    if (!Number.isFinite(discountRate) || discountRate < 0 || discountRate > 100) {
      setFeedback('La remise globale doit être comprise entre 0 et 100 %.');
      return;
    }
    if (selectedLocation && !isPokerGratuit && !specialPersonName.trim()) {
      setFeedback('Saisissez le nom de la personne avant de créer la commande.');
      return;
    }
    if (selectedLocation === 'Chambre' && (!chamberReservationId || !chamberRoomId)) {
      setFeedback('Choisissez un client déjà arrivé dans la liste pour rattacher la commande à sa chambre.');
      return;
    }
    try {
      const normalizedClientInput = client.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr-FR');
      const matchedClient = clients.find((clientItem) => (
        String(clientItem.id) === client
        || `${clientItem.nom}${clientItem.prenom ? ` ${clientItem.prenom}` : ''}`.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr-FR') === normalizedClientInput
      ));
      await onSubmit({
        ...(orderToEdit ? { id: orderToEdit.id } : {}),
        table_id: Number(table),
        client_id: matchedClient?.id,
        client_name: matchedClient ? undefined : client.trim() || undefined,
        special_person_name: isPokerGratuit ? undefined : specialPersonName.trim() || undefined,
        location_type: selectedLocation,
        hotel_reservation_id: selectedLocation === 'Chambre' ? chamberReservationId : null,
        room_id: selectedLocation === 'Chambre' ? chamberRoomId : null,
        nombre_personnes: Number(nombrePersonnes) || 1,
        moyen_paiement: moyenPaiement,
        notes,
        montant_total: total,
        remise_globale_pourcentage: discountRate,
        items: selectedItems.map((item) => ({
          product_id: item.product_id || undefined,
          source_module: item.source_module,
          source_product_id: item.source_product_id,
          nom: item.nom,
          quantite: item.quantite,
          prix_unitaire: item.prix,
          prix_catalogue: item.prix_catalogue ?? item.prix,
          remise_pourcentage: 0,
          offert: Boolean(item.offert),
          cuisson: item.cuisson,
        })),
      });
      const activeDraftKey = draftKeyRef.current;
      if (activeDraftKey) {
        try {
          localStorage.removeItem(activeDraftKey);
        } catch {
          setFeedback('Commande enregistrée, mais le brouillon n’a pas pu être supprimé.');
        }
      }
      closeModal();
    } catch (error) {
      console.error('Erreur modification commande restaurant:', error);
      const ingredientDetails = getIngredientStockDetails(error);
      const stockError = /stock(?:\s+cuisine)?\s+(insuffisant|introuvable)/i.test(apiMessage(error) || '');
      const insufficientProductIds = new Set((ingredientDetails || [])
        .filter((ingredient) => !ingredient.suffisant)
        .flatMap((ingredient) => ingredient.articles.map((article) => article.product_id)));
      const stockErrorMessage = apiMessage(error) || '';
      const unavailableName = stockErrorMessage.match(/stock\s+insuffisant\s+pour\s+(.+?)(?:\s*:\s*\d|\.\s*Disponible|$)/i)?.[1]?.trim().replace(/[«»"']/g, '');
      const unavailableId = stockErrorMessage.match(/(?:produit|article)\s+#(\d+)/i)?.[1];
      const retainedItems = selectedItems.filter((item) => {
        const restaurantProductId = Number(item.product_id);
        const unavailableByRecipe = item.source_module !== 'BAR' && insufficientProductIds.has(restaurantProductId);
        const unavailableByError = Boolean(
          (unavailableId && [item.product_id, item.source_product_id].some((id) => String(id) === unavailableId))
          || (unavailableName && item.nom.toLocaleLowerCase('fr-FR').includes(unavailableName.toLocaleLowerCase('fr-FR')))
        );
        return !unavailableByRecipe && !unavailableByError;
      });
      if (!orderToEdit && (ingredientDetails || stockError) && retainedItems.length < selectedItems.length) {
        const activeDraftKey = draftKeyRef.current;
        if (activeDraftKey) {
          try { localStorage.removeItem(activeDraftKey); } catch { /* Le ticket refusé reste vide en mémoire. */ }
        }
        setSelectedItems(retainedItems);
        if (activeDraftKey) persistDraft(activeDraftKey, { ...makeDraft(), selectedItems: retainedItems });
        setDraftRestored(false);
        setDraftNotice(null);
        draftBaselineRef.current = JSON.stringify({
          table,
          client,
          nombrePersonnes,
          moyenPaiement,
          specialPersonName,
          notes,
          selectedItems: retainedItems,
          selectedLocation,
        } satisfies OrderDraft);
      }
      if (ingredientDetails) {
        setStockShortageDetails(ingredientDetails);
      } else {
        setFeedback(apiMessage(error) || 'La commande n’a pas pu être enregistrée. Vérifiez les données puis réessayez.');
      }
    }
  };

  return <><Modal isOpen={isOpen && !showLocationPicker} onClose={handleClose} onBackdropClick={handleBackdropClose} title={orderToEdit ? (canOnlyAddItems ? 'Ajouter au ticket · Restaurant' : 'Modifier la commande · Restaurant') : 'Nouvelle commande · Restaurant'} size="full" panelClassName="restaurant-order-modal" headerClassName="restaurant-order-header" bodyClassName="restaurant-order-body">
    <form onSubmit={handleSubmit} className="restaurant-order-form">
      {feedback && <div role="alert" className="restaurant-order-feedback">{feedback}</div>}
      {draftRestored && draftNotice && <div role="status" className="restaurant-order-draft-notice"><span>{draftNotice}</span><button type="button" onClick={handleDiscardDraft}>Effacer le brouillon</button></div>}
      <div className="restaurant-order-layout">
        <main className="restaurant-order-menu">
          <div className="restaurant-order-menu-toolbar">
            <nav className="restaurant-order-categories" aria-label="Catégories du menu">
              {menuCategories.map((category) => <button key={category} type="button" onClick={() => setMenuCategory(category)} aria-pressed={menuCategory === category} className={`restaurant-order-category ${menuCategory === category ? 'is-active' : ''}`}>{category}</button>)}
            </nav>
            <label className="restaurant-order-search">
              <Search size={16} aria-hidden="true" />
              <Input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Rechercher un article" aria-label="Rechercher un article" />
            </label>
          </div>
          <div className="restaurant-order-products">
            <div className="restaurant-order-product-grid">
              {menuItems.map((product) => {
                const category = product.category_nom || product.category?.nom || categories.find((entry) => entry.id === product.category_id)?.nom || '';
                const categoryKey = category.trim().toLocaleLowerCase('fr-FR');
                const sourceModule = String(product.source_module || '').toUpperCase();
                const isFinishedRestaurantDish = product.type_produit === 'PRODUIT_FINI'
                  && sourceModule === 'RESTAURANT'
                  && !['production', 'consommation 8cl'].includes(categoryKey);
                const hasNoFinishedStock = DISH_CATEGORIES_WITHOUT_STOCK.has(categoryKey)
                  || isFinishedRestaurantDish
                  || (Number(product.stock_suivi_recette) === 1 && categoryKey !== 'production');
                const available = hasNoFinishedStock || product.quantite_stock == null || Number(product.quantite_stock) > 0;
                return <button key={product.id} type="button" disabled={!available} onClick={() => handleAddItem(product)} className={`restaurant-order-product ${!available ? 'is-unavailable' : ''}`}>
                <span className="restaurant-order-product-info"><span className="restaurant-order-product-name">{product.nom}</span>{isAccompanimentCategory(category) && <span className="text-xs text-emerald-700">Accompagnement · offert avec un plat, payant seul</span>}{!hasNoFinishedStock && product.quantite_stock != null ? <span className="restaurant-order-product-stock">Stock : {Number(product.quantite_stock).toLocaleString('fr-FR')} {product.unite || 'unités'}</span> : null}<span className="restaurant-order-product-price">{formatCurrency(product.prix_vente)}</span></span>
                <span className="restaurant-order-add" aria-hidden="true"><Plus size={20} /></span>
              </button>;
              })}
              {menuBarDrinks.map((drink) => {
                const available = drink.quantite == null || Number(drink.quantite) > 0;
                return <button key={`bar-drink-${drink.id}`} type="button" disabled={!available} onClick={() => addBarDrinkToOrder(drink)} className={`restaurant-order-product ${!available ? 'is-unavailable' : ''}`}>
                  <span className="restaurant-order-product-info"><span className="restaurant-order-product-name">{drink.nom}</span><span className="restaurant-order-product-stock">Stock : {drink.quantite ?? 0} {drink.unite || 'unités'}</span><span className="restaurant-order-product-price">{formatCurrency(drink.prix)}</span></span>
                  <span className="restaurant-order-add" aria-hidden="true"><Plus size={20} /></span>
                </button>;
              })}
              {menuItems.length + menuBarDrinks.length === 0 && <p className="restaurant-order-empty-menu">Aucun article disponible.</p>}
            </div>
          </div>
        </main>
        <aside className="restaurant-order-ticket">
          <div className="restaurant-order-location">
            <div className="restaurant-order-location-label"><MapPin size={16} /><span>{selectedLocationLabel}</span></div>
            <button type="button" onClick={() => setShowLocationPicker(true)}>Changer</button>
          </div>
          <div className="restaurant-order-client">
            <Input
              label={selectedLocation === 'Chambre' ? 'Client déjà arrivé à la chambre' : 'Client (facultatif)'}
              value={clientInputValue}
              onChange={(event) => {
                const value = event.target.value;
                const reservationOption = selectedLocation === 'Chambre'
                  ? chamberReservationOptions.find((option) => option.label === value)
                  : undefined;
                setSelectedChamberReservation(reservationOption?.value || '');
                if (reservationOption) {
                  setClient(reservationOption.clientId ? String(reservationOption.clientId) : '');
                  setSpecialPersonName(reservationOption.label);
                } else {
                  setClient(value);
                  if (selectedLocation === 'Chambre') setSpecialPersonName(value);
                }
                if (selectedLocation === 'Chambre') setShowChamberSuggestions(true);
              }}
              onFocus={() => {
                if (selectedLocation === 'Chambre') setShowChamberSuggestions(true);
              }}
              list={selectedLocation === 'Chambre' ? undefined : 'restaurant-order-client-suggestions'}
              disabled={Boolean(orderToEdit && canOnlyAddItems)}
              placeholder={selectedLocation === 'Chambre'
                ? isLoadingChamberReservations ? 'Chargement des clients déjà arrivés…' : 'Choisir un client déjà arrivé'
                : 'Choisir ou saisir un nom ; laisser vide si anonyme'}
            />
            {selectedLocation === 'Chambre' && showChamberSuggestions && (
              <div className="restaurant-order-room-suggestions" role="listbox" aria-label="Clients déjà arrivés à l’hôtel">
                {isLoadingChamberReservations ? (
                  <p className="restaurant-order-room-suggestion-empty">Chargement des clients déjà arrivés…</p>
                ) : chamberReservationOptions.length === 0 ? (
                  <p className="restaurant-order-room-suggestion-empty">Aucun client avec un séjour en cours.</p>
                ) : visibleChamberSuggestions.length === 0 ? (
                  <p className="restaurant-order-room-suggestion-empty">Aucun résultat pour cette recherche.</p>
                ) : visibleChamberSuggestions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={selectedChamberReservation === option.value}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setSelectedChamberReservation(option.value);
                      setClient(option.clientId ? String(option.clientId) : '');
                      setSpecialPersonName(option.label);
                      setShowChamberSuggestions(false);
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <datalist id="restaurant-order-client-suggestions">
            {selectedLocation === 'Chambre'
              ? null
              : clients.map((clientItem) => {
                const clientName = `${clientItem.nom}${clientItem.prenom ? ` ${clientItem.prenom}` : ''}`.trim();
                return <option key={clientItem.id} value={clientName} label={clientItem.code_client ? `${clientName} (${clientItem.code_client})` : clientName} />;
              })}
          </datalist>
          <div className="restaurant-order-fields">
            <Input label="Personnes" type="number" min="1" value={nombrePersonnes} onChange={(event) => setNombrePersonnes(event.target.value)} />
            <Select label="Paiement prévu" value={moyenPaiement} onChange={(event) => setMoyenPaiement(event.target.value)} options={[{ value: 'ESPECES', label: 'Espèces' }, { value: 'CREDIT', label: 'Crédit' }, { value: 'TPE', label: 'TPE' }, { value: 'ORANGE_MONEY', label: 'Orange Money' }, { value: 'MVOLA', label: 'MVola' }, { value: 'GRATUIT', label: 'Gratuit' }]} />
          </div>
          {selectedLocation && selectedLocation !== 'Chambre' && !isPokerGratuit && <div className="restaurant-order-named-field"><Input label="Nom de la personne" value={specialPersonName} onChange={(event) => setSpecialPersonName(event.target.value)} placeholder="Ex. Théophile" /></div>}
          {orderToEdit && selectedLocation && selectedLocation !== 'Chambre' && !isPokerGratuit && <p className="restaurant-order-special-name">{specialPersonName || 'Nom de la personne'}</p>}
          <section className="restaurant-order-summary">
            <div className="restaurant-order-ticket-heading"><h3>TICKET</h3><span>{selectedArticleCount} article{selectedArticleCount > 1 ? 's' : ''}</span></div>
            <div className="restaurant-order-items">
              {selectedItems.length === 0 ? <p className="restaurant-order-empty-ticket">Votre ticket est vide. Ajoutez des articles du menu.</p> : selectedItems.map((item, index) => (
                <div key={`${item.product_id}-${index}`} className="restaurant-order-item">
                  <div className="restaurant-order-item-main">
                    <div className="restaurant-order-item-name">
                      {item.nom}{item.cuisson ? ` (${item.cuisson})` : ''}{item.unite_consommation ? <span className="ml-1 text-xs text-secondary">· {item.unite_consommation}</span> : null}{isAccompanimentCategory(item.categorie) ? <span className="ml-1 text-emerald-600">({item.offert ? 'offert avec le plat' : 'payant seul'})</span> : null}
                    </div>
                    <div className="restaurant-order-item-controls">
                      {!canOnlyAddItems && <button type="button" onClick={() => handleUpdateItemQuantity(index, -1)} aria-label={`Diminuer ${item.nom}`}>−</button>}
                      {canOnlyAddItems ? <span>×{item.quantite}</span> : <input type="number" min="1" value={item.quantite} onChange={(event) => handleSetItemQuantity(index, Number(event.target.value))} aria-label={`Quantité de ${item.nom}`} />}
                      <button type="button" onClick={() => handleUpdateItemQuantity(index, 1)} aria-label={`Ajouter une unité de ${item.nom}`}>+</button>
                      <strong>{formatCurrency((item.offert ? 0 : Number(item.prix_catalogue ?? item.prix)) * item.quantite)}</strong>
                      {isAccompanimentCategory(item.categorie) && Number(item.prix_catalogue ?? item.prix) > 0 && <button type="button" className="restaurant-order-accompaniment-toggle" onClick={() => handleToggleAccompanimentPricing(index)} aria-label={item.offert ? `Facturer ${item.nom}` : `Offrir ${item.nom}`}>{item.offert ? 'Facturer' : 'Offrir'}</button>}
                      {!canOnlyAddItems && <button type="button" className="restaurant-order-remove" onClick={() => setSelectedItems((previous) => applyAccompanimentPricing(previous.filter((_, itemIndex) => itemIndex !== index)))} aria-label={`Retirer ${item.nom}`}><XCircle size={16} /></button>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="restaurant-order-notes">
              <button type="button" aria-expanded={showNotes} aria-controls="restaurant-order-notes-field" onClick={() => setShowNotes((shown) => !shown)}>
                {showNotes ? 'Masquer les informations complémentaires' : 'Ajouter des informations complémentaires'}
              </button>
              <textarea id="restaurant-order-notes-field" hidden={!showNotes} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Ex. Allergie aux noix, sans sauce..." />
            </div>
            {canApplyDiscount && (
              <div className="restaurant-order-discount-panel">
                <div className="restaurant-order-discount-copy">
                  <label htmlFor="restaurant-order-discount-percent">Remise globale</label>
                  <span>Appliquée au total du ticket</span>
                </div>
                <div className="restaurant-order-discount-input">
                  <input
                    id="restaurant-order-discount-percent"
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    value={remiseGlobalePourcentage}
                    onChange={(event) => setRemiseGlobalePourcentage(event.target.value)}
                    aria-describedby="restaurant-order-discount-help"
                  />
                  <span aria-hidden="true">%</span>
                  <span id="restaurant-order-discount-help" className="sr-only">Pourcentage de remise, entre 0 et 100</span>
                </div>
              </div>
            )}
            <div className="restaurant-order-total"><span>Sous-total</span><strong>{formatCurrency(subtotal)}</strong></div>
            {discountRate > 0 && <div className="restaurant-order-total restaurant-order-discount-total"><span>Économie ({discountRate}%)</span><strong>− {formatCurrency(discountAmount)}</strong></div>}
            <div className="restaurant-order-total"><span>Total</span><strong>{formatCurrency(total)}</strong></div>
          </section>
          <div className="restaurant-order-actions">
            <Button variant="secondary" type="button" onClick={handleClose}>Annuler</Button>
            <Button type="submit" disabled={selectedItems.length === 0}><Plus size={16} />{orderToEdit ? (canOnlyAddItems ? 'Ajouter au ticket' : 'Modifier') : 'Créer la commande'}</Button>
          </div>
        </aside>
      </div>
    </form>

    {showCookingModal && selectedProductForCooking && <Modal isOpen={showCookingModal} onClose={() => setShowCookingModal(false)} size="md" title="Niveau de cuisson"><div className="space-y-3"><p className="text-sm text-secondary">Sélectionnez le niveau de cuisson pour <strong>{selectedProductForCooking.nom}</strong>:</p><div className="grid grid-cols-2 gap-2">{COOKING_LEVELS.map((level) => <button key={level} type="button" onClick={() => { addProductToOrder(selectedProductForCooking, level); setShowCookingModal(false); setSelectedProductForCooking(null); }} className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs font-semibold text-primary hover:bg-accent hover:text-black">{level}</button>)}</div><Button type="button" variant="secondary" onClick={() => setShowCookingModal(false)} className="mt-2 w-full">Annuler</Button></div></Modal>}
    {showPastaChoiceModal && selectedProductForPasta && (
      <Modal
        isOpen={showPastaChoiceModal}
        onClose={closePastaChoiceModal}
        size="lg"
        title="Personnaliser le Duo del Pasta"
        panelClassName="duo-pasta-modal"
        headerClassName="duo-pasta-modal-header"
        bodyClassName="duo-pasta-modal-body"
      >
        <div className="duo-pasta-configurator">
          <div className="duo-pasta-intro">
            <div className="duo-pasta-intro-icon" aria-hidden="true"><Utensils size={20} /></div>
            <div className="duo-pasta-intro-copy">
              <span>PERSONNALISATION</span>
              <strong>{selectedProductForPasta.nom}</strong>
              <p>Choisissez deux pâtes et deux sauces pour cette commande.</p>
            </div>
            <div className="duo-pasta-intro-price">{formatCurrency(selectedProductForPasta.prix_vente)}</div>
          </div>

          <div className="duo-pasta-choice-layout">
            <section aria-labelledby="duo-pasta-types-heading" className="duo-pasta-choice-section">
              <div className="duo-pasta-section-heading">
                <span className="duo-pasta-step-number">01</span>
                <div>
                  <h3 id="duo-pasta-types-heading">Choix des pâtes</h3>
                  <p>Choisissez 2 pâtes</p>
                </div>
                <span className={`duo-pasta-step-status ${selectedPasta.length === 2 ? 'is-selected' : ''}`}>{selectedPasta.length}/2</span>
              </div>
              <div className="duo-pasta-options">
                {PASTA_TYPES.map((pasta) => (
                  <button
                    key={pasta}
                    type="button"
                    aria-pressed={selectedPasta.includes(pasta)}
                    disabled={selectedPasta.length === 2 && !selectedPasta.includes(pasta)}
                    onClick={() => togglePastaChoice(pasta)}
                    className={`duo-pasta-option ${selectedPasta.includes(pasta) ? 'is-selected' : ''}`}
                  >
                    <span>{pasta}</span>
                    {selectedPasta.includes(pasta) && <Check size={16} aria-hidden="true" />}
                  </button>
                ))}
              </div>
            </section>

            <section aria-labelledby="duo-pasta-sauces-heading" className="duo-pasta-choice-section">
              <div className="duo-pasta-section-heading">
                <span className="duo-pasta-step-number">02</span>
                <div>
                  <h3 id="duo-pasta-sauces-heading">Choix de la sauce</h3>
                  <p>Choisissez 2 sauces</p>
                </div>
                <span className={`duo-pasta-step-status ${selectedPastaSauce.length === 2 ? 'is-selected' : ''}`}>{selectedPastaSauce.length}/2</span>
              </div>
              <div className="duo-pasta-options">
                {PASTA_SAUCES.map((sauce) => (
                  <button
                    key={sauce}
                    type="button"
                    aria-pressed={selectedPastaSauce.includes(sauce)}
                    disabled={selectedPastaSauce.length === 2 && !selectedPastaSauce.includes(sauce)}
                    onClick={() => togglePastaSauceChoice(sauce)}
                    className={`duo-pasta-option ${selectedPastaSauce.includes(sauce) ? 'is-selected' : ''}`}
                  >
                    <span>{sauce}</span>
                    {selectedPastaSauce.includes(sauce) && <Check size={16} aria-hidden="true" />}
                  </button>
                ))}
              </div>
            </section>
          </div>

          <div className="duo-pasta-modal-footer">
            <p className="duo-pasta-selection-summary">
              {selectedPasta.length === 2 && selectedPastaSauce.length === 2
                ? <><Check size={15} aria-hidden="true" /> {selectedPasta.join(' + ')} · {selectedPastaSauce.join(' + ')}</>
                : `Choisissez 2 pâtes et 2 sauces (${selectedPasta.length}/2 · ${selectedPastaSauce.length}/2).`}
            </p>
            <div className="duo-pasta-modal-actions">
              <Button type="button" variant="secondary" onClick={closePastaChoiceModal}>Annuler</Button>
              <Button type="button" onClick={confirmPastaChoice} disabled={selectedPasta.length !== 2 || selectedPastaSauce.length !== 2}>
                <Plus size={16} /> Ajouter à la commande
              </Button>
            </div>
          </div>
        </div>
      </Modal>
    )}
  </Modal>
  <Modal
    isOpen={isOpen && Boolean(stockShortageDetails)}
    onClose={() => setStockShortageDetails(null)}
    size="md"
    title={stockShortageDetails && stockShortageDetails.length > 1 ? 'Ingrédients manquants' : 'Ingrédient manquant'}
  >
    <div className="space-y-4">
      <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
        {orderToEdit ? 'La commande n’a pas été modifiée.' : 'La commande n’a pas été créée.'} Vérifiez le stock cuisine des ingrédients ci-dessous, puis réessayez.
      </p>
      {!orderToEdit && <p className="text-sm text-secondary">Les articles concernés par la rupture ont été retirés du ticket. Les autres articles sont conservés.</p>}
      <ul className="max-h-72 space-y-2 overflow-y-auto">
        {stockShortageDetails?.map((ingredient) => (
          <li key={ingredient.ingredient_id} className="rounded-lg border border-base bg-surface-2 p-3">
            <div className="flex items-start justify-between gap-3">
              <strong className="text-primary">{ingredient.nom}</strong>
              <span className={`shrink-0 text-xs font-semibold ${ingredient.suffisant ? 'text-emerald-700' : 'text-red-700'}`}>
                {ingredient.suffisant ? 'Stock suffisant' : 'Stock insuffisant'}
              </span>
            </div>
            <p className="mt-1 text-sm text-secondary">
              Stock cuisine : {ingredient.disponible} {ingredient.unite} · Besoin : {ingredient.requis} {ingredient.unite}
            </p>
            <ul className="mt-2 space-y-1 text-xs text-secondary">
              {ingredient.articles.map((article) => (
                <li key={`${ingredient.ingredient_id}-${article.product_id}`}>
                  {article.nom} : {article.quantite} {article.unite}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <p className="text-sm text-secondary">Réapprovisionnez les ingrédients manquants. Votre ticket reste ouvert pour vous permettre de réessayer.</p>
      <div className="flex justify-end">
        <Button type="button" onClick={() => setStockShortageDetails(null)}>Fermer et corriger</Button>
      </div>
    </div>
  </Modal>
  <Modal isOpen={isOpen && showLocationPicker} onClose={() => setShowLocationPicker(false)} size="sm" title="Choisir l'emplacement de la commande">
    <div className="space-y-4">
      <p className="text-sm text-secondary">Sélectionnez une table ou un type de réservation.</p>
      <div className="grid grid-cols-4 gap-2">
        {tables.map((restaurantTable) => {
          const vipTable = isVipRestaurantTable(restaurantTable.numero);
          return (
            <button
              key={restaurantTable.id}
              type="button"
              onClick={() => handleSelectLocation(String(restaurantTable.id))}
              aria-label={`Table ${getRestaurantTableLabel(restaurantTable.numero)}${vipTable ? ', VIP' : ''}`}
              className={`flex min-h-16 flex-col items-center justify-center rounded-lg border px-2 py-2 text-center text-xs font-semibold transition ${vipTable ? 'border-violet-400/40 bg-violet-400/10 text-violet-200 hover:border-violet-300 hover:bg-violet-400/20' : 'border-base bg-surface-2 text-primary hover:border-accent hover:bg-accent/10'}`}
            >
              <span>{getRestaurantTableLabel(restaurantTable.numero)}</span>
              {vipTable && <span className="mt-1 rounded-full bg-violet-300/15 px-1.5 py-0.5 text-[9px] font-bold tracking-wide">VIP</span>}
            </button>
          );
        })}
        {['Gratuit', 'Poker gratuit', 'Chambre'].map((location) => <button key={location} type="button" onClick={() => handleSelectLocation('0', location)} className="flex min-h-16 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-2 text-center text-xs font-semibold text-amber-300 transition hover:border-amber-400 hover:bg-amber-500/20">{location}</button>)}
      </div>
      <Button variant="danger" size="sm" type="button" onClick={() => setShowLocationPicker(false)} className="w-auto self-end rounded-md px-3 py-1.5">Annuler</Button>
    </div>
  </Modal></>;
};
