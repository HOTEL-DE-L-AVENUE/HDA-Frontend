export interface MonthlyProductSalesItem {
  source_module: string;
  product_id: number;
  produit: string;
  categorie: string;
  mois: number;
  quantite_totale: number;
}

export interface MonthlySalesProduct {
  source_module: string;
  product_id: number;
  produit: string;
  categorie: string;
}
