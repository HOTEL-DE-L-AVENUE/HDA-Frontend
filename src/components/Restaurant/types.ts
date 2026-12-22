export interface TableRestaurant {
  id: number;
  numero: string;
  capacite: number;
  statut: 'LIBRE' | 'OCCUPEE' | 'RESERVEE' | 'HORS_SERVICE';
}

export interface Order {
  id: number;
  client_id: number | null;
  table_id: number | null;
  source_module: 'RESTAURANT' | 'BAR' | 'CASINO' | 'HOTEL';
  montant_total: number;
  remise_globale_pourcentage?: number;
  montant_paye?: number;
  solde_restant?: number;
  statut: 'EN_ATTENTE' | 'EN_COURS' | 'PRETE' | 'SERVIE' | 'PAYE' | 'PAYEE' | 'ANNULEE';
  cloturee?: boolean | number | string | null;
  cloture_at?: string | null;
  created_at: string;
  created_by?: number | null;
  started_at?: string | null;
  started_by_nom?: string | null;
  started_by_prenom?: string | null;
  paid_at?: string | null;
  paid_by_nom?: string | null;
  paid_by_prenom?: string | null;
  creator_nom?: string | null;
  creator_prenom?: string | null;
  creator_role?: string | null;
  client_nom?: string;
  client_prenom?: string;
  moyen_paiement?: string | null;
  payments?: Array<{
    id: number;
    moyen_paiement: string;
    montant: number;
    credit_person?: string | null;
    date_paiement?: string;
  }>;
  moyen_paiement_prevu?: string | null;
  table_numero?: string;
  table?: TableRestaurant;
  items?: OrderItem[];
  notes?: string;
  location_type?: string;
  special_person_name?: string;
  hotel_reservation_id?: number | null;
  room_id?: number | null;
}

export interface OrderItem {
  id: number;
  order_id: number;
  product_id: number;
  quantite: number;
  unite_consommation?: string;
  consommation?: string | null;
  prix_unitaire: number;
  prix_catalogue?: number;
  remise_pourcentage?: number;
  product_nom?: string;
  product_unite?: string;
  product?: Product;
  cuisson?: string;
  envoyer_en_cuisine?: boolean | number;
  statut_cuisine?: 'EN_ATTENTE' | 'PRETE';
  statut_service?: 'EN_ATTENTE' | 'SERVIE';
  ready_at?: string | null;
  ready_by_nom?: string | null;
  ready_by_prenom?: string | null;
  served_at?: string | null;
  served_by_nom?: string | null;
  served_by_prenom?: string | null;
  is_addition?: boolean | number;
}

export interface Product {
  id: number;
  category_id: number | null;
  category_nom?: string;
  quantite_stock?: number | null;
  stock_suivi_recette?: boolean | number;
  code: string;
  nom: string;
  source_module?: string;
  unite: string;
  prix_achat: number;
  prix_vente: number;
  actif: boolean;
  afficher_dans_bar: boolean;
  envoyer_en_cuisine?: boolean | number;
  type_produit: 'MATIERE_PREMIERE' | 'PRODUIT_FINI' | 'CONSOMMABLE' | 'SERVICE';
  category?: Category;
  couleur?: string; // <-- Propriété de couleur ajoutée ici
}

export interface Category {
  id: number;
  nom: string;
}

export interface Client {
  id: number;
  code_client: string;
  nom: string;
  prenom: string;
  telephone: string;
  email: string;
  adresse?: string;
  date_naissance?: string;
  type_piece?: string;
  numero_piece?: string;
  statut?: string;
}

// ==================== INVENTAIRE ====================

export interface ProductHistoryItem {
  date_vente: string;      // 'YYYY-MM-DD'
  product_id: number;
  produit: string;
  categorie: string;
  modes_paiement?: string;
  credit_details?: string | null;
  quantite_totale: number;
  montant_total: number;
  nb_commandes: number;
}

export interface ProductHistoryGroup {
  date: string;
  totalArticles: number;
  totalMontant: number;
  items: ProductHistoryItem[];
}
