// src/types/restaurant.ts

export interface Table {
  id: number;
  numero: string;
  capacite: number;
  statut: 'LIBRE' | 'OCCUPEE' | 'RESERVEE';
}

export interface TableRestaurant {
  id: number;
  numero: string;
  capacite: number;
  statut: 'LIBRE' | 'OCCUPEE' | 'RESERVEE' | 'HORS_SERVICE';
}

export interface Product {
  id: number;
  code: string;
  nom: string;
  unite: string;
  prix_vente: number;
  category_id: number;
  type_produit: 'MATIERE_PREMIERE' | 'PRODUIT_FINI' | 'CONSOMMABLE' | 'SERVICE';
  actif: boolean;
  afficher_dans_bar: boolean;
  category_nom?: string | null;
  envoyer_en_cuisine?: boolean | number;
  couleur?: string;
}

export interface MenuItem extends Product {
  category_nom: string;
  recipe_id?: number;
  recipe_nom?: string;
}

export interface OrderItem {
  id: number;
  order_id: number;
  product_id: number;
  quantite: number;
  prix_unitaire: number;
  prix_catalogue?: number;
  remise_pourcentage?: number;
  product_nom?: string;
  product_code?: string;
  product_unite?: string;
  unite_consommation?: string;
  consommation?: string | null;
  cuisson?: string;
  envoyer_en_cuisine?: boolean | number;
  statut_cuisine?: 'EN_ATTENTE' | 'PRETE';
  source_module?: 'BAR' | 'RESTAURANT';
}

export interface Order {
  id: number;
  client_id: number;
  table_id?: number | null;
  source_module: string;
  montant_total: number;
  remise_globale_pourcentage?: number;
  montant_paye?: number;
  solde_restant?: number;
  statut: string;
  created_at: string;
  created_by?: number | null;
  client_nom?: string;
  client_prenom?: string;
  creator_nom?: string | null;
  creator_prenom?: string | null;
  creator_role?: string | null;
  creator_name?: string | null;
  table_numero?: string | null;
  moyen_paiement?: string | null;
  moyen_paiement_prevu?: string | null;
  items?: OrderItem[];
  notes?: string;
  location_type?: string | null;
  special_person_name?: string;
  hotel_reservation_id?: number | null;
  room_id?: number | null;
}

export type ActiveRestaurantOrder =
  | (Order & { occupied: true; can_add: true })
  | {
      occupied: true;
      can_add: false;
      table_id: number;
      statut: string;
      creator_name: string | null;
      creator_nom?: string | null;
      creator_prenom?: string | null;
      creator_role?: string | null;
      details_available: boolean;
      client_nom?: string | null;
      client_prenom?: string | null;
      special_person_name?: string | null;
      created_at?: string;
      montant_total?: number;
      items?: Array<{
        product_nom: string;
        quantite: number;
        consommation?: string | null;
        cuisson: string | null;
        statut_cuisine: string | null;
      }>;
    }
  | null;

export interface RestaurantHistoryPayment {
  payment_id: number;
  order_id: number;
  date_paiement: string;
  montant: number;
  moyen_paiement: string | null;
  credit_person?: string | null;
  table_numero: string | null;
  location_type?: string | null;
  payment_group_id?: number;
  reversal_of_payment_id?: number | null;
  correction_of_payment_id?: number | null;
  correction_reason?: string | null;
  created_by?: number | null;
  creator_nom?: string | null;
  creator_prenom?: string | null;
  cashier_nom?: string | null;
  cashier_prenom?: string | null;
  is_reversed?: boolean;
  can_correct?: boolean;
  items: Array<{
    id: number;
    quantite: number;
    prix_unitaire: number;
    product_nom: string;
    category_nom: string | null;
  }>;
}

export interface RecipeIngredient {
  id: number;
  recipe_id: number;
  ingredient_id: number;
  quantite: number;
  ingredient_nom?: string;
  ingredient_code?: string;
  ingredient_unite?: string;
}

export interface Recipe {
  id: number;
  product_id: number;
  nom: string;
  product_nom?: string;
  ingredients?: RecipeIngredient[];
}

export interface Cashier {
  id: number;
  nom: string;
  statut: 'OUVERTE' | 'FERMEE';
  current_session?: CashierSession;
}

export interface CashierSession {
  id: number;
  cashier_id: number;
  user_id: number;
  ouverture_at: string;
  fermeture_at?: string;
  fond_initial: number;
  fond_final?: number;
  ecart?: number;
}

export interface RestaurantStats {
  general: {
    total_commandes: number;
    chiffre_affaires: number;
    panier_moyen: number;
    clients_uniques: number;
  };
  top_products: Array<{
    id: number;
    nom: string;
    category_nom: string;
    quantite_vendue: number;
    montant_total: number;
  }>;
  ventes_par_categorie: Array<{
    id: number;
    nom: string;
    total_commandes: number;
    montant_total: number;
  }>;
}

export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
  count?: number;
}
