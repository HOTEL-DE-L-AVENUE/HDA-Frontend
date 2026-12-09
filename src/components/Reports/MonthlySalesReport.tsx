import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, FileJson, FileSpreadsheet, FileText, RefreshCw, Search } from 'lucide-react';
import type { MonthlyProductSalesItem, MonthlySalesProduct } from '../../types/monthlySales';
import { onRealtimeChange } from '../../services/realtime.service';
import logoUrl from '../../assets/logo_s.png';

const MONTHS = Array.from({ length: 12 }, (_, index) => (
  new Date(2020, index, 1).toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '').toLocaleUpperCase('fr-FR')
));

interface MonthlyProductRow {
  key: string;
  productId: number;
  sourceModule: string;
  name: string;
  category: string;
  months: number[];
  total: number;
}

const formatQuantity = (quantity: number) => new Intl.NumberFormat('fr-FR', {
  maximumFractionDigits: 3,
}).format(quantity);

const downloadFile = (filename: string, contents: BlobPart, type: string) => {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
};

const csvCell = (value: string | number) => {
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

const loadLogoDataUrl = async () => {
  const image = new Image();
  image.src = logoUrl;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Impossible de préparer le logo HDA pour le PDF.');
  context.drawImage(image, 0, 0);
  return canvas.toDataURL('image/png');
};

interface MonthlySalesReportProps {
  moduleName: string;
  salesBasis: string;
  realtimeModule: 'restaurant' | 'bar';
  loadMonthlySales: (year: number) => Promise<MonthlyProductSalesItem[]>;
  loadProducts?: () => Promise<MonthlySalesProduct[]>;
}

export const MonthlySalesReport: React.FC<MonthlySalesReportProps> = ({
  moduleName,
  salesBasis,
  realtimeModule,
  loadMonthlySales,
  loadProducts,
}) => {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [sales, setSales] = useState<MonthlyProductSalesItem[]>([]);
  const [availableProducts, setAvailableProducts] = useState<MonthlySalesProduct[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [reloadVersion, setReloadVersion] = useState(0);

  useEffect(() => {
    let refreshTimer: number | undefined;
    const unsubscribe = onRealtimeChange(({ module }) => {
      if (module !== realtimeModule && module !== 'global') return;
      if (refreshTimer) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => setReloadVersion((version) => version + 1), 250);
    });
    return () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      unsubscribe();
    };
  }, [realtimeModule]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void Promise.all([
      loadMonthlySales(year),
      loadProducts ? loadProducts() : Promise.resolve([]),
    ])
      .then(([salesResponse, productsResponse]) => {
        if (!active) return;
        if (!Array.isArray(salesResponse) || !Array.isArray(productsResponse)) {
          throw new Error('Réponse invalide du rapport de vente.');
        }
        setSales(salesResponse);
        setAvailableProducts(productsResponse);
      })
      .catch((loadError) => {
        if (!active) return;
        console.error(`Erreur chargement du rapport de vente ${moduleName}:`, loadError);
        setSales([]);
        setAvailableProducts([]);
        setError('Impossible de charger le rapport de vente. Réessayez ou contactez un administrateur.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [year, reloadVersion, loadMonthlySales, loadProducts, moduleName]);

  const products = useMemo(() => {
    const rows = new Map<string, MonthlyProductRow>();
    for (const item of availableProducts) {
      const sourceModule = item.source_module || 'RESTAURANT';
      const key = `${sourceModule}:${item.product_id}`;
      rows.set(key, {
        key,
        productId: Number(item.product_id),
        sourceModule,
        name: item.produit,
        category: item.categorie || 'Autre',
        months: Array.from({ length: 12 }, () => 0),
        total: 0,
      });
    }

    for (const item of sales) {
      const monthIndex = Number(item.mois) - 1;
      if (!Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex >= 12) continue;
      const sourceModule = item.source_module || 'RESTAURANT';
      const key = `${sourceModule}:${item.product_id}`;
      const product = rows.get(key) || {
        key,
        productId: Number(item.product_id),
        sourceModule,
        name: item.produit,
        category: item.categorie || 'Autre',
        months: Array.from({ length: 12 }, () => 0),
        total: 0,
      };
      const quantity = Number(item.quantite_totale);
      if (Number.isFinite(quantity)) {
        product.months[monthIndex] += quantity;
        product.total += quantity;
      }
      rows.set(key, product);
    }

    return [...rows.values()]
      .filter((product) => product.name.toLocaleLowerCase('fr-FR').includes(search.trim().toLocaleLowerCase('fr-FR')))
      .sort((left, right) => left.name.localeCompare(right.name, 'fr'));
  }, [availableProducts, sales, search]);

  const totals = useMemo(() => products.reduce((sum, product) => {
    product.months.forEach((quantity, index) => { sum[index] += quantity; });
    sum[12] += product.total;
    return sum;
  }, Array.from({ length: 13 }, () => 0)), [products]);

  const exportReport = async (format: 'json' | 'csv' | 'pdf') => {
    setExportError(null);
    const moduleSlug = moduleName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const filename = `rapport-ventes-${moduleSlug}-${year}`;
    try {
      if (format === 'json') {
        const report = {
          module: moduleName,
          annee: year,
          genere_le: new Date().toISOString(),
          mois: MONTHS,
          produits: products.map((product) => ({
            id: product.productId,
            source_module: product.sourceModule,
            article: product.name,
            categorie: product.category,
            ventes_par_mois: Object.fromEntries(MONTHS.map((month, index) => [month, product.months[index]])),
            total_vendu: product.total,
          })),
        };
        downloadFile(`${filename}.json`, JSON.stringify(report, null, 2), 'application/json;charset=utf-8');
        return;
      }

      if (format === 'csv') {
        const header = ['Article', 'Catégorie', ...MONTHS, 'Total vendu'];
        const rows = products.map((product) => [
          product.name,
          product.category,
          ...product.months,
          product.total,
        ]);
        const csv = [header, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n');
        downloadFile(`${filename}.csv`, `\uFEFF${csv}`, 'text/csv;charset=utf-8');
        return;
      }

      const [{ jsPDF }, logoDataUrl] = await Promise.all([
        import('jspdf'),
        loadLogoDataUrl(),
      ]);
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 7;
      const tableWidth = pageWidth - margin * 2;
      const productWidth = 53;
      const categoryWidth = 29;
      const totalWidth = 19;
      const monthWidth = (tableWidth - productWidth - categoryWidth - totalWidth) / 12;
      const headerHeight = 9;
      const rowHeight = 7;
      let y = 0;

      const drawPageHeader = () => {
        pdf.setFillColor(31, 41, 55);
        pdf.rect(0, 0, pageWidth, 27, 'F');
        pdf.addImage(logoDataUrl, 'PNG', margin, 3, 33, 20, undefined, 'FAST');
        pdf.setTextColor(255, 255, 255);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(15);
        pdf.text(`RAPPORT DE VENTE - ${moduleName.toLocaleUpperCase('fr-FR')}`, 48, 12);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);
        pdf.text(`Année ${year}  ·  Généré le ${new Date().toLocaleDateString('fr-FR')}`, 48, 20);

        y = 31;
        pdf.setFillColor(229, 190, 99);
        pdf.setDrawColor(210, 216, 224);
        pdf.setTextColor(31, 41, 55);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(6.5);
        let x = margin;
        const headers = [
          { label: 'ARTICLE', width: productWidth },
          { label: 'CATÉGORIE', width: categoryWidth },
          ...MONTHS.map((month) => ({ label: month, width: monthWidth })),
          { label: 'TOTAL', width: totalWidth },
        ];
        for (const header of headers) {
          pdf.rect(x, y, header.width, headerHeight, 'FD');
          pdf.text(header.label, x + header.width / 2, y + 5.7, { align: 'center', maxWidth: header.width - 1 });
          x += header.width;
        }
        y += headerHeight;
      };

      drawPageHeader();
      products.forEach((product, rowIndex) => {
        if (y + rowHeight > pageHeight - 12) {
          pdf.addPage();
          drawPageHeader();
        }
        const fill = rowIndex % 2 === 0 ? 255 : 246;
        pdf.setFillColor(fill, fill, fill);
        pdf.setDrawColor(218, 224, 232);
        pdf.setTextColor(43, 54, 68);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7);
        let x = margin;
        const values = [
          { text: product.name, width: productWidth, align: 'left' as const },
          { text: product.category, width: categoryWidth, align: 'left' as const },
          ...product.months.map((quantity) => ({ text: quantity ? formatQuantity(quantity) : '—', width: monthWidth, align: 'center' as const })),
          { text: formatQuantity(product.total), width: totalWidth, align: 'center' as const },
        ];
        for (const cell of values) {
          pdf.rect(x, y, cell.width, rowHeight, 'FD');
          const textX = cell.align === 'left' ? x + 1.5 : x + cell.width / 2;
          pdf.text(cell.text, textX, y + 4.7, { align: cell.align, maxWidth: cell.width - 3 });
          x += cell.width;
        }
        y += rowHeight;
      });

      if (y + rowHeight > pageHeight - 12) {
        pdf.addPage();
        drawPageHeader();
      }
      pdf.setFillColor(220, 245, 236);
      pdf.setDrawColor(168, 210, 193);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7);
      let totalX = margin;
      pdf.rect(totalX, y, productWidth + categoryWidth, rowHeight, 'FD');
      pdf.setTextColor(31, 41, 55);
      pdf.text('TOTAL VENDU', totalX + 2, y + 4.7);
      totalX += productWidth + categoryWidth;
      totals.slice(0, 12).forEach((quantity) => {
        pdf.rect(totalX, y, monthWidth, rowHeight, 'FD');
        pdf.text(formatQuantity(quantity), totalX + monthWidth / 2, y + 4.7, { align: 'center' });
        totalX += monthWidth;
      });
      pdf.rect(totalX, y, totalWidth, rowHeight, 'FD');
      pdf.text(formatQuantity(totals[12]), totalX + totalWidth / 2, y + 4.7, { align: 'center' });

      const pageCount = pdf.getNumberOfPages();
      for (let page = 1; page <= pageCount; page += 1) {
        pdf.setPage(page);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7);
        pdf.setTextColor(120, 130, 142);
        pdf.text(`HDA  ·  Rapport de vente ${moduleName} ${year}`, margin, pageHeight - 5);
        pdf.text(`${page} / ${pageCount}`, pageWidth - margin, pageHeight - 5, { align: 'right' });
      }
      pdf.setProperties({ title: `Rapport de vente ${moduleName} ${year}`, creator: 'HDA Platform' });
      pdf.save(`${filename}.pdf`);
    } catch (exportFailure) {
      console.error(`Erreur export rapport de vente (${format}):`, exportFailure);
      setExportError(`L’export ${format.toUpperCase()} n’a pas pu être généré.`);
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-base bg-surface p-4 sm:p-6">
      <div className="flex flex-col gap-4 border-b border-base pb-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 size={19} className="text-accent" />
            <h2 className="text-lg font-semibold text-primary">Rapport de vente</h2>
          </div>
          <p className="mt-1 text-sm text-secondary">Quantités d’articles vendues par mois — {salesBasis}.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-medium text-secondary">
            <span className="mb-1 block">Année</span>
            <select
              aria-label="Année du rapport de vente"
              value={year}
              onChange={(event) => setYear(Number(event.target.value))}
              className="h-10 rounded-lg border border-base bg-surface-2 px-3 text-sm text-primary"
            >
              {Array.from({ length: currentYear - 1999 }, (_, index) => currentYear - index).map((availableYear) => (
                <option key={availableYear} value={availableYear}>{availableYear}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => setReloadVersion((version) => version + 1)}
            disabled={loading}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-base bg-surface-2 px-3 text-sm text-primary hover:border-accent disabled:opacity-50"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Actualiser
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <label className="relative block w-full lg:max-w-sm">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Rechercher un article..."
            aria-label="Rechercher un article dans le rapport"
            className="h-10 w-full rounded-lg border border-base bg-surface-2 pl-9 pr-3 text-sm text-primary outline-none focus:border-accent"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void exportReport('json')} disabled={loading || Boolean(error)} className="inline-flex h-10 items-center gap-2 rounded-lg border border-base bg-surface-2 px-3 text-sm text-primary hover:border-accent disabled:opacity-50">
            <FileJson size={15} /> JSON
          </button>
          <button type="button" onClick={() => void exportReport('csv')} disabled={loading || Boolean(error)} className="inline-flex h-10 items-center gap-2 rounded-lg border border-base bg-surface-2 px-3 text-sm text-primary hover:border-accent disabled:opacity-50">
            <FileSpreadsheet size={15} /> CSV
          </button>
          <button type="button" onClick={() => void exportReport('pdf')} disabled={loading || Boolean(error)} className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent px-3 text-sm font-semibold text-black hover:brightness-105 disabled:opacity-50">
            <FileText size={15} /> PDF
          </button>
        </div>
      </div>

      {exportError && <p role="alert" className="text-sm text-red-400">{exportError}</p>}
      {error && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}

      <div className="overflow-auto rounded-xl border border-base">
        <table className="min-w-[1450px] w-full border-collapse text-sm">
          <thead className="sticky top-0 z-20 bg-surface-2">
            <tr className="text-xs font-semibold uppercase tracking-wide text-secondary">
              <th scope="col" className="sticky left-0 z-30 min-w-56 border-b border-r border-base bg-surface-2 px-3 py-3 text-left">Article</th>
              <th scope="col" className="min-w-36 border-b border-r border-base px-3 py-3 text-left">Catégorie</th>
              {MONTHS.map((month) => <th key={month} scope="col" className="min-w-24 border-b border-r border-base px-3 py-3 text-center">{month}</th>)}
              <th scope="col" className="sticky right-0 z-30 min-w-28 border-b border-base bg-surface-2 px-3 py-3 text-center">Total</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={15} className="px-4 py-10 text-center text-muted">Chargement des ventes de {year}…</td></tr>
            ) : error ? (
              <tr><td colSpan={15} className="px-4 py-10 text-center text-muted">Les données ne sont pas disponibles.</td></tr>
            ) : products.length === 0 ? (
              <tr><td colSpan={15} className="px-4 py-10 text-center text-muted">Aucun article vendu en {year}.</td></tr>
            ) : products.map((product, rowIndex) => (
              <tr key={product.key} className={rowIndex % 2 === 0 ? 'bg-surface' : 'bg-surface-2/60'}>
                <th scope="row" className={`sticky left-0 z-10 border-b border-r border-base px-3 py-2 text-left font-medium text-primary ${rowIndex % 2 === 0 ? 'bg-surface' : 'bg-surface-2'}`}>
                  {product.name}
                </th>
                <td className="border-b border-r border-base px-3 py-2 text-secondary">{product.category}</td>
                {product.months.map((quantity, index) => (
                  <td key={`${product.key}-${MONTHS[index]}`} className="border-b border-r border-base px-3 py-2 text-center tabular-nums text-primary">
                    {quantity ? formatQuantity(quantity) : '—'}
                  </td>
                ))}
                <td className="sticky right-0 z-10 border-b border-base bg-emerald-500/10 px-3 py-2 text-center font-bold tabular-nums text-emerald-600">
                  {formatQuantity(product.total)}
                </td>
              </tr>
            ))}
          </tbody>
          {!loading && !error && products.length > 0 && (
            <tfoot className="sticky bottom-0 z-20 bg-emerald-500/15 font-bold text-emerald-700">
              <tr>
                <th scope="row" colSpan={2} className="sticky left-0 z-30 border-r border-t border-base bg-emerald-500/15 px-3 py-3 text-left text-primary">TOTAL VENDU</th>
                {totals.slice(0, 12).map((quantity, index) => (
                  <td key={MONTHS[index]} className="border-r border-t border-base px-3 py-3 text-center tabular-nums">{formatQuantity(quantity)}</td>
                ))}
                <td className="sticky right-0 z-30 border-t border-base bg-emerald-500/15 px-3 py-3 text-center tabular-nums">{formatQuantity(totals[12])}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>{loading ? 'Mise à jour des données…' : `${products.length} article${products.length === 1 ? '' : 's'} affiché${products.length === 1 ? '' : 's'}`}</span>
        <span>Les chiffres sont recalculés à partir des commandes payées à chaque actualisation.</span>
      </div>
    </section>
  );
};
