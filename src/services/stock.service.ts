// src/services/stock.service.ts
import api from '../lib/api';

export interface StockLocation {
  id: number;
  nom: string;
}

export interface StockCategory {
  id: number;
  nom: string;
}

export interface StockUnit {
  id: number;
  code: string;
  nom: string;
}

export interface StockItem {
  id: number;
  product_id: number;
  location_id: number;
  quantite: number;
  product?: {
    id: number;
    nom: string;
    code?: string;
    prix_vente?: number;
  };
  location?: StockLocation;
}

export type StockStatus = 'ok' | 'faible' | 'eleve' | 'rupture';

export type StockModule = 'BAR' | 'RESTAURANT' | 'HOTEL' | 'HEBERGEMENT' | 'CASINO' | 'STOCK';
export type StockItemType = 'PRODUCT' | 'INGREDIENT' | 'BAR_PRODUCT';
export type StockMovementType = 'ENTREE' | 'SORTIE' | 'AJUSTEMENT';

// Ligne de la vue consolidée du stock (tous modules confondus)
export interface StockOverviewItem {
  cle: string;
  module: string;
  emplacement: string;
  product_id: number | null;
  ingredient_id?: number | null;
  item_type?: StockItemType;
  location_id?: number | null;
  nom: string;
  code: string | null;
  categorie: string | null;
  prix_achat?: number | null;
  prix_vente?: number | null;
  description?: string | null;
  quantite: number;
  seuil_minimum: number;
  seuil_maximum?: number | null;
  stock_initial?: number | null;
  stock_debut_mois?: number | null;
  entree_mensuel?: number | null;
  sortie_mensuel?: number | null;
  vente_mensuel?: number | null;
  stock_reel?: number | null;
  ecart?: number | null;
  unite: string | null;
  updated_at: string | null;
  statut?: StockStatus;
}

export interface StockMovement {
  id: number;
  source?: string;
  created_at: string;
  date_operation?: string | null;
  type_mouvement: StockMovementType;
  quantite: number;
  stock_after: number | null;
  est_vente?: boolean;
  reference_externe?: string | null;
  commentaire?: string | null;
  motif: string | null;
  user_nom: string | null;
}

export interface StockItemDetails {
  item: StockOverviewItem & {
    prix_vente: number | null;
    prix_achat: number | null;
    type_produit: string | null;
  };
  history: StockMovement[];
}

export interface DailyFridgeInventoryItem {
  cle: string;
  product_id: number;
  location_id: number;
  nom: string;
  unite: string | null;
  stock_theorique: number;
  ventes_depuis_comptage: number;
  transferts_depuis_comptage: number;
  reste_prevu: number;
}

// Ligne d'historique consolidée (bar, stock produits, ingrédients restaurant)
export interface StockHistoryEntry {
  module: string;
  item_type: StockItemType;
  item_id: number;
  location_id: number | null;
  article_nom: string;
  unite: string | null;
  id: number;
  source: string;
  date_operation: string | null;
  created_at: string;
  type_mouvement: StockMovementType;
  quantite: number;
  stock_after: number | null;
  motif: string | null;
  reference_externe: string | null;
  commentaire: string | null;
  user_nom: string | null;
  est_vente: boolean;
}

export interface StockInventory {
  id: number;
  item_type: 'BAR_PRODUCT' | 'PRODUCT' | 'INGREDIENT';
  product_id: number | null;
  ingredient_id: number | null;
  location_id: number | null;
  inventory_date: string;
  stock_theorique: number;
  stock_reel: number;
  ecart: number;
  motif: string | null;
  commentaire: string | null;
  user_id?: number | null;
  regularise: boolean;
  movement_id: number | null;
  article_nom: string;
  user_nom: string | null;
}

export interface StockTransfer {
  id: number;
  product_id?: number;
  item_type?: 'PRODUCT' | 'BAR_PRODUCT' | 'INGREDIENT';
  item_id?: number;
  article_nom: string;
  unite: string | null;
  source_location_id: number;
  source_nom: string;
  destination_location_id: number;
  destination_nom: string;
  quantite: number;
  motif: string | null;
  commentaire: string | null;
  user_id: number | null;
  statut?: 'EN_ATTENTE' | 'APPROUVE' | 'REFUSE';
  demandeur_nom?: string | null;
  responsable_nom?: string | null;
  review_comment?: string | null;
  user_nom?: string | null;
  created_at?: string;
  sortie_movement_id?: number | null;
  entree_movement_id?: number | null;
}

export interface CentralDepotItem {
  item_type: 'PRODUCT' | 'BAR_PRODUCT' | 'INGREDIENT';
  item_id: number;
  nom: string;
  categorie: string | null;
  unite: string | null;
  depot_location_id: number;
  depot_nom: string;
  fournisseur_nom?: string | null;
  fournisseur_id?: number | null;
  quantite: number;
  prix_achat?: number | null;
  prix_vente?: number | null;
  description?: string | null;
  seuil_minimum?: number | null;
  seuil_maximum?: number | null;
}

export interface StockArticleInput {
  module: StockModule;
  nom: string;
  categorie?: string;
  unite?: string;
  quantite?: number;
  seuil_minimum?: number;
  seuil_maximum?: number | null;
  prix_achat?: number;
  prix_vente?: number;
  description?: string;
  supplier_id?: number;
  code?: string;
  location_id?: number;
  alcool?: boolean;
}

export interface StockMovementInput {
  type: 'ENTREE' | 'SORTIE';
  quantite: number;
  motif?: string;
  date_operation?: string;
  reference_externe?: string;
  commentaire?: string;
}

export interface StockInventoryInput {
  stock_reel: number;
  regularise?: boolean;
  motif?: string;
  commentaire?: string;
  inventory_date?: string;
}

const unwrap = <T,>(response: { data?: any }): T => response.data?.data ?? response.data;

const getAllCrudRows = async <T,>(path: string): Promise<T[]> => {
  const params = { limit: 100, page: 1, sort: 'nom', order: 'ASC' };
  const firstResponse = await api.get(path, { params });
  const firstPage = unwrap<T[]>(firstResponse) || [];
  const totalPages = Math.max(1, Number(firstResponse.data?.meta?.totalPages) || 1);
  if (totalPages === 1) return firstPage;

  const remainingPages = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, index) =>
      api.get(path, { params: { ...params, page: index + 2 } })
    )
  );
  return firstPage.concat(...remainingPages.map(response => unwrap<T[]>(response) || []));
};

export const stockService = {
  async getCategories(): Promise<StockCategory[]> {
    return getAllCrudRows<StockCategory>('/api/stock/categories');
  },

  async getUnits(): Promise<StockUnit[]> {
    return getAllCrudRows<StockUnit>('/api/stock/units');
  },

  async createCategory(nom: string): Promise<StockCategory> {
    const response = await api.post('/api/stock/categories', { nom });
    return unwrap<StockCategory>(response);
  },

  async deleteCategory(id: number): Promise<void> {
    await api.delete(`/api/stock/categories/${id}`);
  },

  // Tous les articles du bar, du restaurant et de l'hôtel avec leur quantité restante.
  // `month` (AAAA-MM) alimente les colonnes mensuelles (début de mois, entrées, sorties, ventes).
  async getOverview(month?: string | null, businessModule?: 'vip'): Promise<StockOverviewItem[]> {
    const response = await api.get('/api/stock/overview', {
      params: {
        ...(month ? { month } : {}),
        ...(businessModule ? { business_module: businessModule } : {}),
      },
    });
    return unwrap<StockOverviewItem[]>(response) || [];
  },

  async clearDepartmentStocks(): Promise<{ stocksBarSupprimes: number; stocksProduitsSupprimes: number; stocksProduitsMenusConserves: number; stocksIngredientsSupprimes: number; stocksSansDepotPrincipal: number }> {
    const response = await api.delete('/api/stock/overview/department-stocks');
    return unwrap(response);
  },

  // Détail d'un article de la vue consolidée et ses derniers mouvements
  async getOverviewItem(cle: string, month?: string | null, businessModule?: 'vip'): Promise<StockItemDetails> {
    const response = await api.get(`/api/stock/overview/${encodeURIComponent(cle)}`, {
      params: {
        ...(month ? { month } : {}),
        ...(businessModule ? { business_module: businessModule } : {}),
      },
    });
    return unwrap<StockItemDetails>(response);
  },

  async createArticle(data: StockArticleInput): Promise<{ cle: string }> {
    const response = await api.post('/api/stock/overview/articles', data);
    return unwrap<{ cle: string }>(response);
  },

  // Entrée ou sortie manuelle sur une ligne (article bar, produit ou ingrédient)
  async recordItemMovement(cle: string, data: StockMovementInput, businessModule?: 'vip') {
    const response = await api.post(`/api/stock/overview/${encodeURIComponent(cle)}/movements`, {
      ...data,
      ...(businessModule ? { business_module: businessModule } : {}),
    });
    return unwrap<{ cle: string; movement: StockMovement }>(response);
  },

  // Inventaire physique : stock théorique, stock réel et écart, avec régularisation optionnelle
  async createInventory(cle: string, data: StockInventoryInput, businessModule?: 'vip') {
    const response = await api.post(`/api/stock/overview/${encodeURIComponent(cle)}/inventories`, {
      ...data,
      ...(businessModule ? { business_module: businessModule } : {}),
    });
    return unwrap<{
      inventory: StockInventory;
      theoretical: number;
      difference: number;
      regularise: boolean;
      movement: StockMovement | null;
    }>(response);
  },

  async getDailyFridgeInventory(): Promise<DailyFridgeInventoryItem[]> {
    const response = await api.get('/api/stock/fridge-inventory/daily');
    return unwrap<DailyFridgeInventoryItem[]>(response) || [];
  },

  async getInventories(filters?: { month?: string; cle?: string; limit?: number; offset?: number }): Promise<StockInventory[]> {
    const response = await api.get('/api/stock/inventories', { params: filters });
    return unwrap<StockInventory[]>(response) || [];
  },

  async getTransfers(filters?: { limit?: number; offset?: number }): Promise<StockTransfer[]> {
    const response = await api.get('/api/stock/transfers', { params: filters });
    return unwrap<StockTransfer[]>(response) || [];
  },

  async getCentralDepotItems(businessModule?: 'vip'): Promise<CentralDepotItem[]> {
    const response = await api.get('/api/stock/central-depots/items', {
      params: businessModule ? { business_module: businessModule } : undefined,
    });
    return unwrap<CentralDepotItem[]>(response) || [];
  },

  async produceProductBatch(productId: number, quantite: number) {
    const response = await api.post(`/api/stock/production/${productId}/batches`, { quantite });
    return unwrap<{ product_id: number; nom: string; quantite_produite: number; stock_disponible: number; unite: string }>(response);
  },

  async updateCentralDepotItem(item: CentralDepotItem, quantite: number, movement?: {
    date_operation?: string; motif?: string; reference_externe?: string; commentaire?: string;
    nom?: string; categorie?: string; unite?: string; seuil_minimum?: number;
    seuil_maximum?: number | null; prix_achat?: number; prix_vente?: number; description?: string;
    supplier_id?: number | null;
  }) {
    const response = await api.put(
      `/api/stock/central-depots/items/${item.item_type}/${item.item_id}`,
      {
        depot_location_id: item.depot_location_id,
        quantite,
        ...movement,
        ...(Number(item.depot_location_id) === 13 ? { business_module: 'vip' } : {}),
      }
    );
    return unwrap(response);
  },

  async deleteCentralDepotItem(item: CentralDepotItem) {
    const response = await api.delete(
      `/api/stock/central-depots/items/${item.item_type}/${item.item_id}`,
      {
        params: {
          depot_location_id: item.depot_location_id,
          ...(Number(item.depot_location_id) === 13 ? { business_module: 'vip' } : {}),
        },
      }
    );
    return unwrap(response);
  },

  async getSuppliers(): Promise<Array<{ id: number; nom: string }>> {
    return getAllCrudRows<{ id: number; nom: string }>('/api/stock/suppliers');
  },

  async createSupplier(data: { nom: string; telephone?: string; email?: string }): Promise<{ id: number; nom: string }> {
    const response = await api.post('/api/stock/suppliers', data);
    return unwrap<{ id: number; nom: string }>(response);
  },

  async deleteSupplier(id: number): Promise<void> {
    await api.delete(`/api/stock/suppliers/${id}`);
  },

  async receiveCentralStock(data: { item_type: CentralDepotItem['item_type']; item_id: number; depot_location_id: number; quantite: number; supplier_id?: number; reference_externe?: string; commentaire?: string }) {
    const response = await api.post('/api/stock/central-depots/receipts', {
      ...data,
      ...(Number(data.depot_location_id) === 13 ? { business_module: 'vip' } : {}),
    });
    return unwrap(response);
  },

  async createTransfer(data: {
    item_type: CentralDepotItem['item_type'];
    item_id: number;
    depot_location_id: number;
    destination_location_id?: number;
    quantite: number;
    motif?: string;
    commentaire?: string;
  }): Promise<StockTransfer> {
    const response = await api.post('/api/stock/transfers', {
      ...data,
      ...(data.depot_location_id === 13 || data.destination_location_id === 13 ? { business_module: 'vip' } : {}),
    });
    return unwrap<StockTransfer>(response);
  },

  async reviewTransfer(id: number, decision: 'APPROUVE' | 'REFUSE', commentaire?: string, businessModule?: 'vip') {
    const response = await api.put(`/api/stock/transfers/${id}/review`, {
      decision,
      commentaire,
      ...(businessModule ? { business_module: businessModule } : {}),
    });
    return unwrap<StockTransfer>(response);
  },

  async updateTransfer(id: number, data: { item_type: CentralDepotItem['item_type']; item_id: number; source_location_id: number; quantite: number; destination_location_id: number; motif?: string | null }) {
    const response = await api.put(`/api/stock/transfers/${id}`, {
      ...data,
      ...(data.source_location_id === 13 || data.destination_location_id === 13 ? { business_module: 'vip' } : {}),
    });
    return unwrap<StockTransfer>(response);
  },

  async deleteTransfer(id: number) {
    const response = await api.delete(`/api/stock/transfers/${id}`);
    return unwrap(response);
  },

  async getHistory(filters?: {
    month?: string;
    cle?: string;
    module?: string;
    type?: StockMovementType;
    limit?: number;
    offset?: number;
  }): Promise<StockHistoryEntry[]> {
    const response = await api.get('/api/stock/history', { params: filters });
    return unwrap<StockHistoryEntry[]>(response) || [];
  },

  async getStockItemDetails(cle: string): Promise<StockOverviewItem> {
    const response = await api.get(`/api/stock/overview/${encodeURIComponent(cle)}`);
    const payload = unwrap<{ item: StockOverviewItem }>(response);
    if (!payload?.item) throw new Error('Article introuvable');
    return payload.item;
  },

  async updateOverviewItem(cle: string, data: {
    quantite?: number;
    seuil_minimum?: number;
    seuil_maximum?: number | null;
    unite?: string;
    nom?: string;
    categorie?: string;
    prix_achat?: number;
    prix_vente?: number;
    description?: string;
  }, businessModule?: 'vip') {
    // Le backend gère les trois types de lignes (BAR, STK, ING) sur cette route,
    // y compris la validation d'unité des ingrédients utilisés dans les recettes.
    const response = await api.put(`/api/stock/overview/${encodeURIComponent(cle)}`, {
      ...data,
      ...(businessModule ? { business_module: businessModule } : {}),
    });
    return unwrap(response);
  },

  async deleteOverviewItem(cle: string, businessModule?: 'vip') {
    const ingredientMatch = /^ING-(\d+)-(\d+)$/.exec(cle);
    if (ingredientMatch) {
      const response = await api.delete('/api/restaurant/stock', {
        params: {
          ingredient_id: Number(ingredientMatch[1]),
          location_id: Number(ingredientMatch[2]),
        },
      });
      return unwrap(response);
    }
    const response = await api.delete(`/api/stock/overview/${encodeURIComponent(cle)}`, {
      params: businessModule ? { business_module: businessModule } : undefined,
    });
    return unwrap(response);
  },

  // Get all stock locations
  async getLocations(): Promise<StockLocation[]> {
    const response = await api.get('/api/stock/locations');
    return unwrap<StockLocation[]>(response) || [];
  },

  // Get stock by location
  async getByLocation(locationId: number): Promise<StockItem[]> {
    const response = await api.get(`/api/stock/stocks?location_id=${locationId}`);
    return unwrap<StockItem[]>(response) || [];
  },

  // Get stock by product
  async getByProduct(productId: number): Promise<StockItem[]> {
    const response = await api.get(`/api/stock/products/${productId}/stock`);
    return unwrap<StockItem[]>(response) || [];
  },

  // Get hotel stock (location_id = 5)
  async getHotelStock(): Promise<StockItem[]> {
    return this.getByLocation(5);
  },

  // Record stock movement
  async recordMovement(data: {
    product_id: number;
    location_id: number;
    type: 'ENTREE' | 'SORTIE' | 'AJUSTEMENT';
    quantite: number;
    source_module?: string;
    reference_id?: number;
  }) {
    const response = await api.post('/api/stock/movements', data);
    return response.data;
  },

  // Create a supplier purchase for the selected module. The financial report
  // values the stock currently available in that module as its outflow.
  async createPurchase(data: {
    supplier_id: number;
    location_id: number;
    source_module: 'HEBERGEMENT' | 'HOTEL' | 'RESTAURANT' | 'BAR' | 'CASINO' | 'GENERAL';
    items: Array<{ product_id: number; quantite: number; prix_unitaire: number }>;
  }) {
    const response = await api.post('/api/stock/purchases', data);
    return unwrap(response);
  },

  // Get stock movements
  async getMovements(filters?: {
    product_id?: number;
    location_id?: number;
    type?: string;
    start_date?: string;
    end_date?: string;
  }) {
    const params = new URLSearchParams();
    if (filters?.product_id) params.append('product_id', filters.product_id.toString());
    if (filters?.location_id) params.append('location_id', filters.location_id.toString());
    if (filters?.type) params.append('type', filters.type);
    if (filters?.start_date) params.append('start_date', filters.start_date);
    if (filters?.end_date) params.append('end_date', filters.end_date);

    const response = await api.get(`/api/stock/movements${params.toString() ? `?${params.toString()}` : ''}`);
    return unwrap<StockItem[]>(response) || [];
  },
};
