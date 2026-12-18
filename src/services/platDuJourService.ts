import api from '../lib/api';
import type { RestaurantRecipeIngredient, RestaurantIngredient, RestaurantUnit } from './restaurantService';
import type { ApiResponse } from '../types/restaurant';
import type { Product } from '../components/Restaurant/types';

export type PlatDuJourProduct = Product;

export const platDuJourService = {
  async getProducts(): Promise<PlatDuJourProduct[]> {
    const response = await api.get<ApiResponse<PlatDuJourProduct[]>>('/api/stock/plat-du-jour/products');
    return response.data.data ?? [];
  },

  async getIngredients(): Promise<ApiResponse<RestaurantIngredient[]>> {
    const response = await api.get<ApiResponse<RestaurantIngredient[]>>('/api/stock/plat-du-jour/ingredients');
    return response.data;
  },

  async getUnits(): Promise<ApiResponse<RestaurantUnit[]>> {
    const response = await api.get<ApiResponse<RestaurantUnit[]>>('/api/stock/plat-du-jour/units');
    return response.data;
  },

  async getNextProductCode(): Promise<ApiResponse<{ code: string }>> {
    const response = await api.get<ApiResponse<{ code: string }>>('/api/stock/plat-du-jour/next-code');
    return response.data;
  },

  async getProductRecipe(productId: number) {
    const response = await api.get<ApiResponse<Array<{
      ingredient_id: number;
      stock_key: string;
      quantite: number;
      unite: string;
      ingredient_nom: string;
      ingredient_code?: string;
      ingredient_unite: string;
    }>>>(`/api/stock/plat-du-jour/products/${productId}/recipe`);
    return response.data;
  },

  async createProduct(data: Record<string, unknown>) {
    const response = await api.post<ApiResponse<PlatDuJourProduct>>('/api/stock/plat-du-jour/products', data);
    return response.data;
  },

  async updateProduct(productId: number, data: {
    nom: string;
    prix_vente: number;
    actif: boolean;
    ingredients: RestaurantRecipeIngredient[];
  }) {
    const response = await api.put<ApiResponse<PlatDuJourProduct>>(`/api/stock/plat-du-jour/products/${productId}`, data);
    return response.data;
  },

  async deleteProduct(productId: number): Promise<void> {
    await api.delete(`/api/stock/plat-du-jour/products/${productId}`);
  },
};
