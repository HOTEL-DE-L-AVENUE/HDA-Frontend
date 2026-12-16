/** Categories used for standalone paid accompaniments in the Bar/Restaurant menus. */
const ACCOMPANIMENT_CATEGORIES = [
  'frite', 'legume', 'pate ail', 'pommes', 'potato', 'salade', 'supplement', 'accompagnement',
];

function normalize(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr-FR').trim();
}

export function isAccompanimentCategory(category?: string) {
  const value = normalize(category || '');
  return ACCOMPANIMENT_CATEGORIES.some((keyword) => value.includes(keyword));
}

export function isAccompanimentMenuCategory(category?: string) {
  return normalize(category || '').startsWith('accompagnement');
}

/** Keep the price decision made when the accompaniment was added to the order. */
export function applyAccompanimentPricing<T extends { categorie?: string; prix: number; prix_catalogue?: number; offert?: boolean }>(items: T[]): T[] {
  return items.map((item) => {
    if (!isAccompanimentCategory(item.categorie)) return item;
    const cataloguePrice = Number(item.prix_catalogue ?? item.prix);
    return { ...item, prix_catalogue: cataloguePrice, prix: item.offert ? 0 : cataloguePrice };
  });
}

export function hasOrderedNonAccompaniment<T extends { categorie?: string }>(items: T[]) {
  return items.some((item) => !isAccompanimentCategory(item.categorie));
}
