export type OrderTotalItem = {
  quantite: number;
  prix: number;
  prix_catalogue?: number;
  offert?: boolean;
};

export function getOrderSubtotal(items: readonly OrderTotalItem[]) {
  return items.reduce((total, item) => {
    if (item.offert) return total;
    const quantity = Math.max(0, Math.floor(Number(item.quantite) || 0));
    const price = Math.max(0, Number(item.prix_catalogue ?? item.prix) || 0);
    return total + quantity * price;
  }, 0);
}

export function getOrderDiscountAmount(subtotal: number, discountPercent: number) {
  return Math.round((subtotal * discountPercent / 100 + Number.EPSILON) * 100) / 100;
}

export function getDiscountedOrderTotal(subtotal: number, discountPercent: number) {
  return Math.max(0, Math.round((subtotal - getOrderDiscountAmount(subtotal, discountPercent)) * 100) / 100);
}
