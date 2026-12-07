import React, { useEffect, useRef, useState } from 'react';
import { Modal, Button, Input, Select } from '../../UI';
import { formatCurrency } from '../../../utils/data';
import { Plus, Search, XCircle, MapPin } from 'lucide-react';
import type { TableRestaurant, Product, Client, Category } from '../types';
import type { BarProduct } from '../../../types/bar.type';
import AuthService from '../../../services/authService';
import { getRestaurantTableLabel, isVipRestaurantTable } from '../../../utils/restaurantTables';
import './OrderModal.css';

const COOKING_LEVELS = ['Bleu', 'Saignant', 'Saignant Plus', 'À point', 'À point Plus', 'Bien cuit'];
type SelectedItem = { product_id: number; source_module?: 'RESTAURANT' | 'BAR'; source_product_id?: number; nom: string; quantite: number; prix: number; cuisson?: string };
type OrderDraft = { table: string; client: string; nombrePersonnes: string; moyenPaiement: string; specialPersonName: string; notes: string; selectedItems: SelectedItem[]; selectedLocation?: string };
interface OrderModalProps { isOpen: boolean; onClose: () => void; tables: TableRestaurant[]; products: Product[]; barDrinks: BarProduct[]; categories: Category[]; clients: Client[]; onSubmit: (data: any) => void | Promise<void>; onNewClient: () => void; orderToEdit?: any; initialTableId?: string; initialLocation?: string; }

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
    return {
      product_id: isBarItem ? 0 : Number(item.product_id),
      source_module: isBarItem ? 'BAR' : 'RESTAURANT',
      source_product_id: isBarItem ? Number(item.source_product_id) : undefined,
      nom: item.product_nom || item.product?.nom || product?.nom || item.nom || `Produit #${item.product_id}`,
      quantite: Number(item.quantite) || 1,
      prix: Number(item.prix_unitaire ?? item.prix) || Number(product?.prix_vente) || 0,
      cuisson: item.cuisson,
    };
  });
}

export const OrderModal: React.FC<OrderModalProps> = ({ isOpen, onClose, tables, products, barDrinks, categories, clients, onSubmit, onNewClient, orderToEdit, initialTableId, initialLocation }) => {
  const currentUser = AuthService.getCurrentUser();
  const canOnlyAddItems = ['caisse', 'caissier', 'hotesse', 'serveur'].includes(currentUser?.role?.toLowerCase() || '');
  const currentUserId = currentUser?.id_admin ?? currentUser?.id;
  const draftKey = currentUserId
    ? `hda.restaurant.order-draft.v1:${currentUserId}:${orderToEdit ? `order-${orderToEdit.id}` : 'new'}`
    : null;
  const [table, setTable] = useState('');
  const [client, setClient] = useState('');
  const [nombrePersonnes, setNombrePersonnes] = useState('1');
  const [moyenPaiement, setMoyenPaiement] = useState('ESPECES');
  const [specialPersonName, setSpecialPersonName] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedItems, setSelectedItems] = useState<SelectedItem[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [menuCategory, setMenuCategory] = useState('Toutes');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [selectedLocation, setSelectedLocation] = useState<string | undefined>(initialLocation);
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [showCookingModal, setShowCookingModal] = useState(false);
  const [selectedProductForCooking, setSelectedProductForCooking] = useState<Product | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const skipNextDraftWriteRef = useRef(false);
  const draftBaselineRef = useRef('');
  const productsRef = useRef(products);
  productsRef.current = products;

  useEffect(() => {
    if (!isOpen) return;
    skipNextDraftWriteRef.current = true;
    setDraftRestored(false);
    setDraftNotice(null);
    setFeedback(null);

    let savedDraft: OrderDraft | null = null;
    if (draftKey) {
      try {
        const serialized = localStorage.getItem(draftKey);
        if (serialized) {
          savedDraft = parseOrderDraft(serialized);
          if (!savedDraft) localStorage.removeItem(draftKey);
        }
      } catch {
        setFeedback('La sauvegarde locale du brouillon est inaccessible sur cet appareil.');
      }
    } else {
      setFeedback('Le brouillon ne peut pas être sauvegardé : identifiant utilisateur indisponible.');
    }

    if (savedDraft) {
      draftBaselineRef.current = JSON.stringify(savedDraft);
      setTable(savedDraft.table);
      setSelectedLocation(savedDraft.selectedLocation);
      setClient(savedDraft.client);
      setNombrePersonnes(savedDraft.nombrePersonnes);
      setMoyenPaiement(savedDraft.moyenPaiement);
      setSpecialPersonName(savedDraft.specialPersonName);
      setNotes(savedDraft.notes);
      setSelectedItems(savedDraft.selectedItems);
      setDraftRestored(true);
      setDraftNotice('Brouillon récupéré sur cet appareil.');
    } else {
      const items = orderToEdit?.items || [];
      const initialDraft: OrderDraft = {
        table: String(orderToEdit?.table_id || orderToEdit?.table?.id || initialTableId || ''),
        client: String(orderToEdit?.client_id || orderToEdit?.client?.id || ''),
        nombrePersonnes: String(orderToEdit?.nombre_personnes || 1),
        moyenPaiement: orderToEdit?.moyen_paiement || orderToEdit?.moyen_paiement_prevu || 'ESPECES',
        specialPersonName: orderToEdit?.special_person_name || '',
        notes: orderToEdit?.notes || '',
        selectedItems: mapOrderItems(items, productsRef.current),
        selectedLocation: orderToEdit?.location_type || initialLocation,
      };
      draftBaselineRef.current = JSON.stringify(initialDraft);
      setTable(initialDraft.table);
      setSelectedLocation(initialDraft.selectedLocation);
      setClient(initialDraft.client);
      setNombrePersonnes(initialDraft.nombrePersonnes);
      setMoyenPaiement(initialDraft.moyenPaiement);
      setSpecialPersonName(initialDraft.specialPersonName);
      setNotes(initialDraft.notes);
      setSelectedItems(initialDraft.selectedItems);
    }
    setSearchTerm('');
    setMenuCategory('Toutes');
    setShowCookingModal(false);
    setSelectedProductForCooking(null);
  }, [isOpen, orderToEdit, initialTableId, initialLocation, draftKey]);

  useEffect(() => {
    if (!isOpen) return;
    if (skipNextDraftWriteRef.current) {
      skipNextDraftWriteRef.current = false;
      return;
    }
    if (!draftKey) {
      setFeedback('Le brouillon ne peut pas être sauvegardé : identifiant utilisateur indisponible.');
      return;
    }

    const draft: OrderDraft = { table, client, nombrePersonnes, moyenPaiement, specialPersonName, notes, selectedItems, selectedLocation };
    const serializedDraft = JSON.stringify(draft);
    if (serializedDraft === draftBaselineRef.current) return;
    const hasDraftContent = selectedItems.length > 0 || Boolean(notes.trim() || specialPersonName.trim() || client || nombrePersonnes !== '1' || moyenPaiement !== 'ESPECES');
    try {
      if (!hasDraftContent) {
        localStorage.removeItem(draftKey);
        draftBaselineRef.current = serializedDraft;
        return;
      }
      localStorage.setItem(draftKey, serializedDraft);
      draftBaselineRef.current = serializedDraft;
    } catch {
      setFeedback('Impossible de sauvegarder automatiquement le brouillon sur cet appareil.');
    }
  }, [isOpen, draftKey, table, client, nombrePersonnes, moyenPaiement, specialPersonName, notes, selectedItems, selectedLocation, draftRestored]);

  const handleDiscardDraft = () => {
    if (!draftKey) return;
    try {
      localStorage.removeItem(draftKey);
    } catch {
      setFeedback('Impossible de supprimer le brouillon sauvegardé.');
      return;
    }
    skipNextDraftWriteRef.current = true;
    setDraftRestored(false);
    setDraftNotice(null);
    setFeedback(null);
    setTable(String(orderToEdit?.table_id || orderToEdit?.table?.id || initialTableId || ''));
    setSelectedLocation(orderToEdit?.location_type || initialLocation);
    setClient(String(orderToEdit?.client_id || orderToEdit?.client?.id || ''));
    setNombrePersonnes(String(orderToEdit?.nombre_personnes || 1));
    setMoyenPaiement(orderToEdit?.moyen_paiement || orderToEdit?.moyen_paiement_prevu || 'ESPECES');
    setSpecialPersonName(orderToEdit?.special_person_name || '');
    setNotes(orderToEdit?.notes || '');
    const resetItems = mapOrderItems(orderToEdit?.items || [], productsRef.current);
    setSelectedItems(resetItems);
    draftBaselineRef.current = JSON.stringify({
      table: String(orderToEdit?.table_id || orderToEdit?.table?.id || initialTableId || ''),
      client: String(orderToEdit?.client_id || orderToEdit?.client?.id || ''),
      nombrePersonnes: String(orderToEdit?.nombre_personnes || 1),
      moyenPaiement: orderToEdit?.moyen_paiement || orderToEdit?.moyen_paiement_prevu || 'ESPECES',
      specialPersonName: orderToEdit?.special_person_name || '',
      notes: orderToEdit?.notes || '',
      selectedItems: resetItems,
      selectedLocation: orderToEdit?.location_type || initialLocation,
    } satisfies OrderDraft);
  };

  const handleClose = () => { setShowCookingModal(false); onClose(); };
  const addProductToOrder = (product: Product, cuisson?: string) => setSelectedItems((previous) => { const existing = previous.find((item) => item.source_module !== 'BAR' && item.product_id === product.id && item.cuisson === cuisson); if (existing) return previous.map((item) => item === existing ? { ...item, quantite: item.quantite + 1 } : item); return [...previous, { product_id: product.id, source_module: 'RESTAURANT', nom: product.nom, quantite: 1, prix: product.prix_vente, cuisson }]; });
  const addBarDrinkToOrder = (drink: BarProduct) => setSelectedItems((previous) => { const existing = previous.find((item) => item.source_module === 'BAR' && item.source_product_id === drink.id); if (existing) return previous.map((item) => item === existing ? { ...item, quantite: item.quantite + 1 } : item); return [...previous, { product_id: 0, source_module: 'BAR', source_product_id: drink.id, nom: drink.nom, quantite: 1, prix: Number(drink.prix) || 0 }]; });
  const handleAddItem = (product: Product) => { if (product.nom.toLowerCase().includes('zébu') || product.nom.toLowerCase().includes('zebu')) { setSelectedProductForCooking(product); setShowCookingModal(true); return; } addProductToOrder(product); };
  const handleUpdateItemQuantity = (index: number, delta: number) => setSelectedItems((previous) => previous.flatMap((item, itemIndex) => { if (itemIndex !== index) return [item]; const quantity = item.quantite + delta; return quantity > 0 ? [{ ...item, quantite: quantity }] : []; }));
  const handleSetItemQuantity = (index: number, value: number) => setSelectedItems((previous) => previous.map((item, itemIndex) => itemIndex === index ? { ...item, quantite: Number.isFinite(value) ? Math.max(1, Math.floor(value)) : 1 } : item));
  const total = selectedItems.reduce((sum, item) => sum + item.prix * item.quantite, 0);
  const menuItems = products.filter((product) => product.type_produit === 'PRODUIT_FINI' && product.actif && (menuCategory === 'Toutes' || categories.find((category) => category.id === product.category_id)?.nom === menuCategory) && (!searchTerm.trim() || product.nom.toLowerCase().includes(searchTerm.trim().toLowerCase())));
  const menuBarDrinks = barDrinks.filter((drink) => (menuCategory === 'Toutes' || (drink.categorie || 'Boisson') === menuCategory) && (!searchTerm.trim() || drink.nom.toLowerCase().includes(searchTerm.trim().toLowerCase()) || (drink.categorie || '').toLowerCase().includes(searchTerm.trim().toLowerCase())));
  const menuCategories = ['Toutes', ...new Set([...categories.map((category) => category.nom), ...barDrinks.map((drink) => drink.categorie?.trim() || 'Boisson')])];
  const selectedTable = tables.find((restaurantTable) => String(restaurantTable.id) === table);
  const selectedLocationLabel = selectedLocation || (selectedTable
    ? `Table ${getRestaurantTableLabel(selectedTable.numero)}${isVipRestaurantTable(selectedTable.numero) ? ' · VIP' : ''}`
    : 'Choisir une table');

  const handleSubmit = async (event: React.FormEvent) => { event.preventDefault(); if (!table || selectedItems.length === 0) { setFeedback('Sélectionnez une table et au moins un article.'); return; } if (selectedLocation && !specialPersonName.trim()) { setFeedback('Saisissez le nom de la personne avant de créer la commande.'); return; } try { await onSubmit({ ...(orderToEdit ? { id: orderToEdit.id } : {}), table_id: Number(table), client_id: client ? Number(client) : 0, special_person_name: specialPersonName.trim() || undefined, location_type: selectedLocation, nombre_personnes: Number(nombrePersonnes) || 1, moyen_paiement: moyenPaiement, notes, montant_total: total, items: selectedItems.map((item) => ({ product_id: item.product_id || undefined, source_module: item.source_module, source_product_id: item.source_product_id, nom: item.nom, quantite: item.quantite, prix_unitaire: item.prix, cuisson: item.cuisson })) }); if (draftKey) { try { localStorage.removeItem(draftKey); } catch { setFeedback('Commande enregistrée, mais le brouillon local n’a pas pu être supprimé.'); } } handleClose(); } catch (error) { console.error('Erreur modification commande restaurant:', error); setFeedback('La commande n’a pas pu être enregistrée. Vérifiez les données puis réessayez.'); } };

  return <><Modal isOpen={isOpen && !showLocationPicker} onClose={handleClose} title={orderToEdit ? (canOnlyAddItems ? 'Ajouter au ticket · Restaurant' : 'Modifier la commande · Restaurant') : 'Nouvelle commande · Restaurant'} size="full" panelClassName="restaurant-order-modal" headerClassName="restaurant-order-header" bodyClassName="restaurant-order-body">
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
              {menuItems.map((product) => <button key={product.id} type="button" onClick={() => handleAddItem(product)} className="restaurant-order-product">
                <span className="restaurant-order-product-info"><span className="restaurant-order-product-name">{product.nom}</span><span className="restaurant-order-product-price">{formatCurrency(product.prix_vente)}</span></span>
                <span className="restaurant-order-add" aria-hidden="true"><Plus size={20} /></span>
              </button>)}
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
          <div className="restaurant-order-ticket-heading"><div><h3>Ticket de commande</h3><span>{selectedItems.length} article{selectedItems.length > 1 ? 's' : ''}</span></div><Plus size={19} aria-hidden="true" /></div>
          <div className="flex items-end gap-2">
            <Select
              label="Client (facultatif)"
              value={client}
              onChange={(event) => setClient(event.target.value)}
              disabled={Boolean(orderToEdit && canOnlyAddItems)}
              options={[
                { value: '', label: 'Client anonyme' },
                ...clients.map((clientItem) => ({
                  value: String(clientItem.id),
                  label: `${clientItem.nom}${clientItem.prenom ? ` ${clientItem.prenom}` : ''}${clientItem.code_client ? ` (${clientItem.code_client})` : ''}`,
                })),
              ]}
              className="min-w-0 flex-1"
            />
            <Button
              type="button"
              variant="secondary"
              onClick={onNewClient}
              disabled={Boolean(orderToEdit && canOnlyAddItems)}
              className="shrink-0"
            >
              <Plus size={16} />
              Nouveau client
            </Button>
          </div>
          <div className="restaurant-order-fields">
            <Input label="Personnes" type="number" min="1" value={nombrePersonnes} onChange={(event) => setNombrePersonnes(event.target.value)} />
            <Select label="Paiement prévu" value={moyenPaiement} onChange={(event) => setMoyenPaiement(event.target.value)} options={[{ value: 'ESPECES', label: 'Espèces' }, { value: 'CREDIT', label: 'Crédit' }, { value: 'TPE', label: 'TPE' }, { value: 'ORANGE_MONEY', label: 'Orange Money' }, { value: 'MVOLA', label: 'MVola' }, { value: 'GRATUIT', label: 'Gratuit' }]} />
          </div>
          {selectedLocation && <Input label="Nom de la personne" value={specialPersonName} onChange={(event) => setSpecialPersonName(event.target.value)} placeholder={selectedLocation === 'Chambre' ? 'Ex. Nom du client' : 'Ex. Théophile'} />}
          {orderToEdit && selectedLocation && <p className="restaurant-order-special-name">{specialPersonName || 'Nom de la personne'}</p>}
          <div className="restaurant-order-items">
            {selectedItems.length === 0 ? <p className="restaurant-order-empty-ticket">Votre ticket est vide. Ajoutez des articles du menu.</p> : selectedItems.map((item, index) => (
              <div key={`${item.product_id}-${index}`} className="restaurant-order-item">
                <div className="restaurant-order-item-name">{item.nom}{item.cuisson ? ` (${item.cuisson})` : ''}</div>
                <div className="restaurant-order-item-controls">
                  {!canOnlyAddItems && <button type="button" onClick={() => handleUpdateItemQuantity(index, -1)} aria-label={`Diminuer ${item.nom}`}>−</button>}
                  {canOnlyAddItems ? <span>×{item.quantite}</span> : <input type="number" min="1" value={item.quantite} onChange={(event) => handleSetItemQuantity(index, Number(event.target.value))} aria-label={`Quantité de ${item.nom}`} />}
                  <button type="button" onClick={() => handleUpdateItemQuantity(index, 1)} aria-label={`Ajouter une unité de ${item.nom}`}>+</button>
                  <strong>{formatCurrency(item.prix * item.quantite)}</strong>
                  {!canOnlyAddItems && <button type="button" className="restaurant-order-remove" onClick={() => setSelectedItems((previous) => previous.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Retirer ${item.nom}`}><XCircle size={16} /></button>}
                </div>
              </div>
            ))}
          </div>
          <label className="restaurant-order-notes"><span>Informations complémentaires</span><textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Ex. Allergie aux noix, sans sauce..." /></label>
          <div className="restaurant-order-total"><span>Total</span><strong>{formatCurrency(total)}</strong></div>
          <div className="restaurant-order-actions">
            <Button variant="secondary" type="button" onClick={handleClose}>Annuler</Button>
            <Button type="submit" disabled={selectedItems.length === 0}><Plus size={16} />{orderToEdit ? (canOnlyAddItems ? 'Ajouter au ticket' : 'Modifier') : 'Créer la commande'}</Button>
          </div>
        </aside>
      </div>
    </form>

    {showCookingModal && selectedProductForCooking && <Modal isOpen={showCookingModal} onClose={() => setShowCookingModal(false)} size="md" title="Niveau de cuisson"><div className="space-y-3"><p className="text-sm text-secondary">Sélectionnez le niveau de cuisson pour <strong>{selectedProductForCooking.nom}</strong>:</p><div className="grid grid-cols-2 gap-2">{COOKING_LEVELS.map((level) => <button key={level} type="button" onClick={() => { addProductToOrder(selectedProductForCooking, level); setShowCookingModal(false); setSelectedProductForCooking(null); }} className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs font-semibold text-primary hover:bg-accent hover:text-black">{level}</button>)}</div><Button type="button" variant="secondary" onClick={() => setShowCookingModal(false)} className="mt-2 w-full">Annuler</Button></div></Modal>}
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
              onClick={() => { setTable(String(restaurantTable.id)); setSelectedLocation(undefined); setSpecialPersonName(''); setShowLocationPicker(false); }}
              aria-label={`Table ${getRestaurantTableLabel(restaurantTable.numero)}${vipTable ? ', VIP' : ''}`}
              className={`flex min-h-16 flex-col items-center justify-center rounded-lg border px-2 py-2 text-center text-xs font-semibold transition ${vipTable ? 'border-violet-400/40 bg-violet-400/10 text-violet-200 hover:border-violet-300 hover:bg-violet-400/20' : 'border-base bg-surface-2 text-primary hover:border-accent hover:bg-accent/10'}`}
            >
              <span>{getRestaurantTableLabel(restaurantTable.numero)}</span>
              {vipTable && <span className="mt-1 rounded-full bg-violet-300/15 px-1.5 py-0.5 text-[9px] font-bold tracking-wide">VIP</span>}
            </button>
          );
        })}
        {['Gratuit', 'Pocker gratuit', 'Chambre'].map((location) => <button key={location} type="button" onClick={() => { setTable('0'); setSelectedLocation(location); setSpecialPersonName(''); setShowLocationPicker(false); }} className="flex min-h-16 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-2 text-center text-xs font-semibold text-amber-300 transition hover:border-amber-400 hover:bg-amber-500/20">{location}</button>)}
      </div>
      <Button variant="danger" size="sm" type="button" onClick={() => setShowLocationPicker(false)} className="w-auto self-end rounded-md px-3 py-1.5">Annuler</Button>
    </div>
  </Modal></>;
};
