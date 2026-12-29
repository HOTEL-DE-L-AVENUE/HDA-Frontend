export interface BarEquipment {
  id: number;
  nom: string;
  categorie: string;
  description: string;
  quantite: number;
  etat: 'EN_SERVICE' | 'A_REPARER' | 'HORS_SERVICE';
  created_at?: string;
  updated_at?: string;
}
// ─── Métier (aligné sur la BDD) ──────────────────────────────

/** Correspond à products (type_produit = PRODUIT_FINI, source_module = BAR) */
export interface BarProduct {
  id: number;
  nom: string;
  ingredients: string;
  prix: number;
  categorie: string;
  alcool: boolean;
  archived_at?: string | null;
  quantite?: number | null;
  quantite_stock?: number | null;
  stock_bar_quantite?: number | null;
  stock_frigo_quantite?: number | null;
  fridge_product_id?: number | null;
  stock_bar_product_id?: number | null;
  stock_alcool_product_id?: number | null;
  stock_frigo_product_id?: number | null;
  stock_suivi_recette?: boolean | number | null;
  unite?: string | null;
  unite_consommation?: string | null;
  source_module?: 'BAR' | 'RESTAURANT';
  restaurant_product_id?: number;
}

export type BarPaymentMethod =
  | 'ESPECES'
  | 'CREDIT'
  | 'TPE'
  | 'ORANGE_MONEY'
  | 'MVOLA'
  | 'GRATUIT'
  | 'MIXTE';

export interface BarPaymentAllocation {
  moyen_paiement: BarPaymentMethod;
  montant: number;
  credit_person?: string;
}

export interface BarOrderPayment {
  id: number;
  order_id: number;
  moyen_paiement: BarPaymentMethod;
  credit_person?: string | null;
  montant: number;
  date_paiement?: string;
  created_by?: number | null;
  cashier_session_id?: number | null;
  payment_group_id?: number | null;
  reversal_of_payment_id?: number | null;
  correction_of_payment_id?: number | null;
  correction_reason?: string | null;
  is_reversed?: boolean;
  can_correct?: boolean;
}

/** Solde caisse du module bar (issu de financial_transactions + module = 'bar') */
export interface BarCaisseStats {
  solde: number;
  entrees: number;
  sorties: number;
}

/** Données agrégées pour les meilleures ventes */
export interface BestSeller {
  nom: string;
  ventes: number;
  montant: string;
}

export interface BarCommandeItem {
  id?: number;
  product_id?: number;
  restaurant_product_id?: number;
  source_product_id?: number;
  source_module?: 'BAR' | 'RESTAURANT';
  nom: string;
  quantite: number;
  unite_consommation?: string | null;
  consommation?: string | null;
  prix: number;
  categorie?: string;
  prix_catalogue?: number;
  remise_pourcentage?: number;
  offert?: boolean;
  tarif_accompagnement_manuel?: boolean;
  is_addition?: boolean;
  requires_preparation?: boolean | number;
  statut_traitement?: 'EN_ATTENTE' | 'PRETE' | 'SERVIE';
  ready_at?: string | null;
  ready_by_nom?: string | null;
  ready_by_prenom?: string | null;
  served_at?: string | null;
  served_by_nom?: string | null;
  served_by_prenom?: string | null;
}

export interface BarCommande {
  id: number;
  client: string;
  table: number;
  nombre_personnes?: number;
  moyen_paiement?: BarPaymentMethod;
  observation?: string;
  statut: 'En attente' | 'En préparation' | 'Prête' | 'Servie' | 'Encaissée' | 'Annulée';
  total: number;
  remise_globale_pourcentage?: number;
  montant_paye?: number;
  solde_restant?: number;
  payments?: BarOrderPayment[];
  hotel_reservation_id?: number | null;
  room_id?: number | null;
  room_guest_name?: string | null;
  room_account_paid?: boolean;
  created_by?: number | null;
  creator_nom?: string | null;
  creator_prenom?: string | null;
  creator_role?: string | null;
  cloture_at?: string;
  items: BarCommandeItem[];
  created_at?: string;
  started_at?: string | null;
  started_by_nom?: string | null;
  started_by_prenom?: string | null;
  paid_at?: string | null;
  paid_by_nom?: string | null;
  paid_by_prenom?: string | null;
}

// ==================== BAR LOUNGE ====================

export interface BarTable {
  id: number;
  numero: string;
  capacite: number;
  statut: 'LIBRE' | 'OCCUPEE' | 'RESERVEE' | 'EN_COURS';
}

export interface BarCashier {
  id: number;
  nom: string;
  statut: 'OUVERTE' | 'FERMEE';
  current_session?: BarSession;
}

export interface BarSession {
  id: number;
  cashier_id: number;
  user_id?: number;
  ouverture_at: string;
  fermeture_at?: string;
  fond_initial: number;
  fond_final?: number;
  ecart?: number;
}

export interface BarStockItem {
  id: number;
  product_id: number;
  location_id: number;
  quantite: number;
  unite: string;
  product_nom: string;
  product_categorie: string;
  location_nom: string;
}

// ==================== HISTORIQUE PRODUITS ====================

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
  nb_commandes_jour: number;
}

export interface ProductHistoryGroup {
  date: string;
  totalArticles: number;
  totalMontant: number;
  totalCommandes: number;
  items: ProductHistoryItem[];
}
