import type { BarTable } from '../types/bar.type';

const getStandardTableNumber = (numero: string | number) => {
  const normalized = String(numero).trim().toUpperCase().replace(/^TB?\s*/, '');
  const number = Number(normalized);
  return Number.isInteger(number) && number >= 1 && number <= 16 ? number : null;
};

export const normalizeBarTables = (apiTables: BarTable[]): BarTable[] => {
  const standardTables: BarTable[] = [];
  const standardTableIds = new Set<number>();

  for (let tableNumber = 1; tableNumber <= 16; tableNumber += 1) {
    const candidates = apiTables.filter((table) => getStandardTableNumber(table.numero) === tableNumber);
    candidates.sort((first, second) => {
      const occupiedFirst = String(first.statut).toUpperCase() === 'OCCUPEE' ? 1 : 0;
      const occupiedSecond = String(second.statut).toUpperCase() === 'OCCUPEE' ? 1 : 0;
      if (occupiedFirst !== occupiedSecond) return occupiedSecond - occupiedFirst;
      const canonicalFirst = String(first.numero).trim().toUpperCase() === `T${tableNumber}` ? 1 : 0;
      const canonicalSecond = String(second.numero).trim().toUpperCase() === `T${tableNumber}` ? 1 : 0;
      if (canonicalFirst !== canonicalSecond) return canonicalSecond - canonicalFirst;
      return Number(first.id) - Number(second.id);
    });

    const table = candidates[0];
    if (!table) continue;
    const id = Number(table.id);
    standardTableIds.add(id);
    standardTables.push({ ...table, id, numero: `T${tableNumber}` });
  }

  const customTables = apiTables
    .filter((table) => getStandardTableNumber(table.numero) === null)
    .map((table) => ({ ...table, id: Number(table.id) }))
    .filter((table) => !standardTableIds.has(table.id));

  return [...standardTables, ...customTables].sort((first, second) =>
    first.numero.localeCompare(second.numero, 'fr', { numeric: true, sensitivity: 'base' })
  );
};
