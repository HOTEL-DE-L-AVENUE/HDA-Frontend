// src/pages/StockPage.tsx
// Vue consolidée du stock : tous les articles du bar, du restaurant et de l'hôtel
// avec leur quantité restante, les mouvements du mois, les inventaires et l'historique.
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search, RefreshCw, Package, AlertTriangle, XCircle, CheckCircle, Loader, AlertCircle, X,
  Printer, Eye, Pencil, Trash2, Plus, Minus, ClipboardList, History, ArrowUpCircle, ArrowDownCircle, ArrowLeftRight, ChevronDown,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  stockService, StockOverviewItem, StockItemDetails, DailyFridgeInventoryItem, StockStatus, StockHistoryEntry, StockCategory,
  StockInventory, StockModule, StockMovement, StockTransfer, CentralDepotItem,
} from '../services/stock.service';
import { escapeHtml, printThermal, thermalHeader } from '../utils/thermalPrint';
import { Modal } from '../components/Modal';
import { madagascarDate } from '../lib/timezone';
import { onRealtimeChange } from '../services/realtime.service';
import AuthService from '../services/authService';
import { ProductModal } from '../components/Restaurant/Modals/ProductModal';
import * as restaurantService from '../services/restaurantService';
import type { Product as RestaurantProduct, Category } from '../components/Restaurant/types';

const MODULE_LABELS: Record<string, string> = {
  BAR: 'Bar & alcools',
  VIP: 'VIP',
  RESTAURANT: 'Alcool & Rooftop',
  HOTEL: 'Hôtel',
  HEBERGEMENT: 'Hébergement',
  CASINO: 'Casino',
  STOCK: 'Dépôt central Bar',
  FRIGO_BAR: 'Bar (frigo)',
  FRIGO_ROOFTOP: 'Rooftop & alcools',
};

const PAGE_SIZE = 50;
const HISTORY_PAGE_SIZE = 50;

const displayStockLabel = (label: string) => label.replace(/Bar\s*&\s*Lounge/gi, 'Bar & alcools');
const moduleLabel = (item: StockOverviewItem) => displayStockLabel(MODULE_LABELS[item.module] || item.emplacement || item.module);
const overviewLocationKey = (item: StockOverviewItem) => {
  const locationId = Number(item.location_id);
  return Number.isFinite(locationId) && locationId > 0
    ? `location:${locationId}`
    : `emplacement:${displayStockLabel(item.emplacement || MODULE_LABELS[item.module] || item.module)}`;
};

// Le statut vient du backend ; ce calcul ne sert que de repli pour les anciennes réponses.
const statusOf = (item: StockOverviewItem): StockStatus => {
  if (item.statut) return item.statut;
  if (item.quantite <= 0) return 'rupture';
  if (Number(item.seuil_minimum) > 0 && item.quantite <= item.seuil_minimum) return 'faible';
  if (Number(item.seuil_maximum) > 0 && item.quantite > Number(item.seuil_maximum)) return 'eleve';
  return 'ok';
};

const STATUS_CONFIG: Record<StockStatus, { label: string; className: string; icon: React.ReactNode }> = {
  ok: { label: 'En stock', className: 'bg-success/10 text-success border-success/20', icon: <CheckCircle size={12} /> },
  faible: { label: 'Faible', className: 'bg-warning/10 text-warning border-warning/20', icon: <AlertTriangle size={12} /> },
  eleve: { label: 'Élevé', className: 'bg-accent/10 text-accent border-accent/20', icon: <ArrowUpCircle size={12} /> },
  rupture: { label: 'Rupture', className: 'bg-danger/10 text-danger border-danger/20', icon: <XCircle size={12} /> },
};

const formatQty = (value: number) => Number(value || 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
const formatMoney = (value: number | null | undefined) => value == null ? '—' : `${Number(value).toLocaleString('fr-FR')} MGA`;
const formatDate = (value: string | null | undefined) => value ? new Date(String(value).replace(' ', 'T')).toLocaleDateString('fr-FR') : '—';
const formatDateTime = (value: string | null | undefined) => value ? new Date(String(value).replace(' ', 'T')).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const apiError = (err: any, fallback: string) => {
  const responseError = err?.response?.data?.error;
  const message = responseError?.message || err?.response?.data?.message || err?.message || fallback;
  const details = typeof responseError?.details === 'string' ? responseError.details.trim() : '';
  return details && !message.includes(details) ? `${message} — Détail SQL : ${details}` : message;
};

const currentMonth = () => madagascarDate().slice(0, 7);
const monthLabel = (month: string) => {
  if (!/^\d{4}-\d{2}$/.test(month)) return month;
  const [year, m] = month.split('-').map(Number);
  return new Date(year, m - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
};

// Le bar et l'hôtel comptent en unités entières ; le restaurant accepte les décimales (kg, L…).
const wholeUnitsOnly = (item: StockOverviewItem) => ['BAR', 'VIP', 'HOTEL'].includes(item.module) || [10, 11, 13].includes(Number(item.location_id));
const stockBusinessModule = (item: StockOverviewItem): 'vip' | undefined => item.module === 'VIP' ? 'vip' : undefined;

const inputClass = 'w-full px-4 py-2.5 bg-surface-2 border border-base rounded-xl text-primary focus:outline-none focus:ring-2 focus:ring-accent/50 transition';
const labelClass = 'block text-sm text-secondary mb-1.5';
const STOCK_UNITS = [
  { value: 'unités', label: 'Unités' },
  { value: 'pièces', label: 'Pièces' },
  { value: 'kg', label: 'Kilogrammes (kg)' },
  { value: 'g', label: 'Grammes (g)' },
  { value: 'mg', label: 'Milligrammes (mg)' },
  { value: 'L', label: 'Litres (L)' },
  { value: 'mL', label: 'Millilitres (mL)' },
  { value: 'cl', label: 'Centilitres (cl)' },
  { value: 'bouteilles', label: 'Bouteilles' },
  { value: 'canettes', label: 'Canettes' },
  { value: 'paquets', label: 'Paquets' },
  { value: 'boîtes', label: 'Boîtes' },
  { value: 'cartons', label: 'Cartons' },
  { value: 'sacs', label: 'Sacs' },
  { value: 'doses', label: 'Doses' },
  { value: 'portions', label: 'Portions' },
  { value: 'paires', label: 'Paires' },
  { value: 'rouleaux', label: 'Rouleaux' },
  { value: 'bidons', label: 'Bidons' },
  { value: 'flacons', label: 'Flacons' },
  { value: 'tonnes', label: 'Tonnes (t)' },
  { value: 'quintaux', label: 'Quintaux (q)' },
  { value: 'onces', label: 'Onces (oz)' },
  { value: 'livres', label: 'Livres (lb)' },
  { value: 'mètres', label: 'Mètres (m)' },
  { value: 'centimètres', label: 'Centimètres (cm)' },
  { value: 'mètres carrés', label: 'Mètres carrés (m²)' },
  { value: 'mètres cubes', label: 'Mètres cubes (m³)' },
  { value: 'sachets', label: 'Sachets' },
  { value: 'caisses', label: 'Caisses' },
  { value: 'palettes', label: 'Palettes' },
  { value: 'lots', label: 'Lots' },
  { value: 'plateaux', label: 'Plateaux' },
  { value: 'pots', label: 'Pots' },
  { value: 'tubes', label: 'Tubes' },
  { value: 'verres', label: 'Verres' },
  { value: 'bols', label: 'Bols' },
  { value: 'feuilles', label: 'Feuilles' },
  { value: 'planches', label: 'Planches' },
  { value: 'jours', label: 'Jours' },
  { value: 'heures', label: 'Heures' },
];
const STOCK_UNIT_CODE_ALIASES: Record<string, string> = {
  PIECE: 'pièces',
  PORTION: 'portions',
  BOUTEILLE: 'bouteilles',
  BOITE: 'boîtes',
  SACHET: 'sachets',
};

type SearchableStockOption = { value: string; label: string };

const SearchableStockDropdown: React.FC<{
  value: string;
  options: SearchableStockOption[];
  onChange: (value: string) => void;
  placeholder: string;
  emptyLabel?: string;
  allowCustom?: boolean;
}> = ({ value, options, onChange, placeholder, emptyLabel, allowCustom = false }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selectedLabel = options.find(option => option.value === value)?.label || value || emptyLabel || '';
  const filteredOptions = options.filter(option => option.label.toLocaleLowerCase('fr').includes(query.trim().toLocaleLowerCase('fr')));
  const customOption = allowCustom && query.trim()
    && !options.some(option => [option.value, option.label].some(candidate => candidate.toLocaleLowerCase('fr') === query.trim().toLocaleLowerCase('fr')))
    ? { value: query.trim(), label: `Utiliser « ${query.trim()} »` }
    : null;
  const choose = (option: SearchableStockOption) => {
    onChange(option.value);
    setQuery('');
    setOpen(false);
  };

  return (
    <div className="relative">
      <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        value={open ? query : selectedLabel}
        onFocus={() => { setQuery(''); setOpen(true); }}
        onChange={event => {
          setQuery(event.target.value);
          setOpen(true);
          if (allowCustom) onChange(event.target.value);
        }}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            setOpen(false);
            setQuery('');
          } else if (event.key === 'Enter' && open) {
            event.preventDefault();
            if (customOption) choose(customOption);
            else if (filteredOptions[0]) choose(filteredOptions[0]);
          } else if (event.key === 'ArrowDown') {
            setOpen(true);
          }
        }}
        placeholder={open ? placeholder : selectedLabel || placeholder}
        autoComplete="off"
        className={`${inputClass} pl-10 pr-10`}
      />
      <ChevronDown size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" />
      {open && <div role="listbox" className="absolute z-40 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-base bg-surface py-1 shadow-xl">
        {emptyLabel && <button
          type="button"
          role="option"
          aria-selected={value === ''}
          onMouseDown={event => event.preventDefault()}
          onClick={() => choose({ value: '', label: emptyLabel })}
          className="w-full px-3 py-2 text-left text-sm text-secondary hover:bg-surface-2"
        >{emptyLabel}</button>}
        {filteredOptions.map(option => <button
          key={option.value}
          type="button"
          role="option"
          aria-selected={option.value === value}
          onMouseDown={event => event.preventDefault()}
          onClick={() => choose(option)}
          className="w-full px-3 py-2 text-left text-sm text-primary hover:bg-surface-2"
        >{option.label}</button>)}
        {customOption && <button
          type="button"
          role="option"
          onMouseDown={event => event.preventDefault()}
          onClick={() => choose(customOption)}
          className="w-full border-t border-base px-3 py-2 text-left text-sm text-accent hover:bg-surface-2"
        >{customOption.label}</button>}
        {filteredOptions.length === 0 && !customOption && <p className="px-3 py-2 text-sm text-muted">Aucun résultat</p>}
      </div>}
    </div>
  );
};

const StockUnitSelect: React.FC<{ value: string; onChange: (value: string) => void }> = ({ value, onChange }) => {
  const [units, setUnits] = useState<SearchableStockOption[]>(STOCK_UNITS);
  useEffect(() => {
    let active = true;
    stockService.getUnits().then(rows => {
      if (!active) return;
      const databaseUnits = rows.map(unit => {
        const standard = STOCK_UNITS.find(option => option.value.toLocaleLowerCase('fr') === unit.code.toLocaleLowerCase('fr'));
        const value = standard?.value || STOCK_UNIT_CODE_ALIASES[unit.code.toUpperCase()] || unit.nom;
        return { value, label: unit.nom };
      });
      setUnits([...STOCK_UNITS, ...databaseUnits.filter(unit => !STOCK_UNITS.some(option => option.value === unit.value))]);
    }).catch(error => {
      if (active) toast.error(apiError(error, 'Impossible de charger les unités'));
    });
    return () => { active = false; };
  }, []);

  const options = units.some(unit => unit.value === value) || !value
    ? units
    : [...units, { value, label: value }];
  return <SearchableStockDropdown
    value={value}
    options={options}
    onChange={onChange}
    placeholder="Rechercher une unité…"
    allowCustom
  />;
};

const MovementBadge: React.FC<{ movement: StockMovement }> = ({ movement }) => {
  if (movement.est_vente) {
    return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-warning/10 text-warning border border-warning/20">Vente</span>;
  }
  if (movement.type_mouvement === 'SORTIE') {
    return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-danger/10 text-danger border border-danger/20"><ArrowDownCircle size={11} />Sortie</span>;
  }
  if (movement.type_mouvement === 'ENTREE') {
    return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-success/10 text-success border border-success/20"><ArrowUpCircle size={11} />Entrée</span>;
  }
  return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-surface-2 text-muted border border-base">Ajustement</span>;
};

/* ─── Détail d'un article et derniers mouvements ─── */
const StockDetailsModal: React.FC<{
  item: StockOverviewItem | null;
  month: string;
  onClose: () => void;
  onEdit: (item: StockOverviewItem) => void;
  onMovement: (item: StockOverviewItem, type: 'ENTREE' | 'SORTIE') => void;
  onInventory: (item: StockOverviewItem) => void;
}> = ({ item, month, onClose, onEdit, onMovement, onInventory }) => {
  const [details, setDetails] = useState<StockItemDetails | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setDetails(null);
    setError(null);
    stockService.getOverviewItem(item.cle, month, stockBusinessModule(item))
      .then(setDetails)
      .catch(err => setError(apiError(err, 'Impossible de charger le détail')));
  }, [item, month]);

  if (!item) return null;
  const info = details?.item;
  const status = statusOf(item);
  const fields: Array<[string, React.ReactNode]> = [
    ['Module', moduleLabel(item)],
    ['Catégorie', item.categorie || '—'],
    ['Quantité restante', <span className="font-bold">{formatQty(item.quantite)} {item.unite || ''}</span>],
    ['Seuil minimum', `${formatQty(item.seuil_minimum)} ${item.unite || ''}`],
    ['Seuil maximum', Number(item.seuil_maximum) > 0 ? `${formatQty(Number(item.seuil_maximum))} ${item.unite || ''}` : '—'],
    ['Stock au 1er du mois', item.stock_debut_mois != null ? `${formatQty(item.stock_debut_mois)} ${item.unite || ''}` : '—'],
    ['Entrées du mois', item.entree_mensuel ? <span className="text-success">+{formatQty(item.entree_mensuel)} {item.unite || ''}</span> : '—'],
    ['Sorties du mois', item.sortie_mensuel ? <span className="text-danger">−{formatQty(item.sortie_mensuel)} {item.unite || ''}</span> : '—'],
    ['Ventes du mois', item.vente_mensuel ? `${formatQty(item.vente_mensuel)} ${item.unite || ''}` : '—'],
    ['Stock réel (inventaire)', item.stock_reel != null ? `${formatQty(item.stock_reel)} ${item.unite || ''}` : '—'],
    ['Écart inventaire', item.ecart != null && item.ecart !== 0
      ? <span className={item.ecart > 0 ? 'text-success' : 'text-danger'}>{item.ecart > 0 ? '+' : ''}{formatQty(item.ecart)} {item.unite || ''}</span>
      : '—'],
    ['Prix d’achat', formatMoney(info?.prix_achat ?? item.prix_achat)],
  ];

  return (
    <Modal isOpen onClose={onClose} size="xl">
      <div className="p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-muted text-xs uppercase tracking-wide">Détail du stock · {monthLabel(month)}</p>
            <h3 className="text-primary text-xl font-bold">{item.nom}</h3>
            <span className={`inline-flex items-center gap-1.5 mt-2 px-2.5 py-1 rounded-full text-xs font-medium border whitespace-nowrap ${STATUS_CONFIG[status].className}`}>
              {STATUS_CONFIG[status].icon}{STATUS_CONFIG[status].label}
            </span>
          </div>
          <button onClick={onClose} className="text-muted hover:text-primary"><X size={20} /></button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {fields.map(([label, value]) => (
            <div key={label} className="bg-surface-2 border border-base rounded-xl p-3">
              <p className="text-muted text-xs mb-1">{label}</p>
              <p className="text-primary text-sm">{value}</p>
            </div>
          ))}
        </div>

        <div>
          <h4 className="text-primary font-semibold mb-2">Derniers mouvements</h4>
          {error ? (
            <p className="text-danger text-sm">{error}</p>
          ) : !details ? (
            <div className="flex items-center gap-2 text-muted text-sm py-6 justify-center"><Loader size={18} className="animate-spin" />Chargement...</div>
          ) : details.history.length === 0 ? (
            <p className="text-muted text-sm py-4 text-center">Aucun mouvement enregistré pour cet article.</p>
          ) : (
            <div className="border border-base rounded-xl overflow-x-auto max-h-80">
              <table className="w-full text-sm">
                <thead className="bg-surface-2 sticky top-0">
                  <tr>
                    <th className="text-left p-3 text-muted font-medium">Date</th>
                    <th className="text-left p-3 text-muted font-medium">Mouvement</th>
                    <th className="text-right p-3 text-muted font-medium">Quantité</th>
                    <th className="text-right p-3 text-muted font-medium hidden sm:table-cell">Stock après</th>
                    <th className="text-left p-3 text-muted font-medium">Motif</th>
                  </tr>
                </thead>
                <tbody>
                  {details.history.map(h => {
                    const out = h.type_mouvement === 'SORTIE';
                    return (
                      <tr key={`${h.source || 'M'}-${h.id}`} className="border-t border-base">
                        <td className="p-3 text-secondary whitespace-nowrap">{formatDateTime(h.date_operation || h.created_at)}</td>
                        <td className="p-3"><MovementBadge movement={h} /></td>
                        <td className={`p-3 text-right font-bold ${out ? 'text-danger' : 'text-success'}`}>{out ? '−' : '+'}{formatQty(h.quantite)}</td>
                        <td className="p-3 text-right text-secondary hidden sm:table-cell">{h.stock_after == null ? '—' : formatQty(h.stock_after)}</td>
                        <td className="p-3 text-muted">
                          {h.motif || '—'}
                          {h.reference_externe ? <span className="block text-xs">Réf. {h.reference_externe}</span> : null}
                          {h.commentaire ? <span className="block text-xs">{h.commentaire}</span> : null}
                          {h.user_nom ? <span className="block text-xs">par {h.user_nom}</span> : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-base">
          <button onClick={onClose} className="px-4 py-2.5 rounded-xl bg-surface-2 border border-base text-muted hover:text-primary text-sm">Fermer</button>
          <button onClick={() => onMovement(item, 'ENTREE')} className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-success/10 border border-success/20 text-success hover:bg-success/20 text-sm font-medium">
            <Plus size={16} />Entrée
          </button>
          <button onClick={() => onMovement(item, 'SORTIE')} className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-danger/10 border border-danger/20 text-danger hover:bg-danger/20 text-sm font-medium">
            <Minus size={16} />Sortie
          </button>
          <button onClick={() => onInventory(item)} className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-surface-2 border border-base text-primary hover:bg-surface-2/70 text-sm font-medium">
            <ClipboardList size={16} />Inventaire
          </button>
          <button onClick={() => onEdit(item)} className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-accent text-black hover:bg-accent-2 text-sm font-medium">
            <Pencil size={16} />Modifier
          </button>
        </div>
      </div>
    </Modal>
  );
};

/* ─── Entrée / sortie manuelle ─── */
const StockMovementModal: React.FC<{
  item: StockOverviewItem | null;
  defaultType: 'ENTREE' | 'SORTIE';
  onClose: () => void;
  onSaved: () => void;
}> = ({ item, defaultType, onClose, onSaved }) => {
  const [type, setType] = useState<'ENTREE' | 'SORTIE'>(defaultType);
  const [quantite, setQuantite] = useState('');
  const [motif, setMotif] = useState('');
  const [commentaire, setCommentaire] = useState('');
  const [date, setDate] = useState(madagascarDate());
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!item) return;
    setType(defaultType);
    setQuantite('');
    setMotif('');
    setDate(madagascarDate());
    setReference('');
    setCommentaire('');
  }, [item, defaultType]);

  if (!item) return null;
  const whole = wholeUnitsOnly(item);
  const qty = Number(quantite);
  const maxOut = Number(item.quantite);
  const overStock = type === 'SORTIE' && qty > maxOut;
  const invalid = quantite === '' || !Number.isFinite(qty) || qty <= 0
    || (whole && !Number.isInteger(qty)) || overStock;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invalid || saving) return;
    setSaving(true);
    try {
      await stockService.recordItemMovement(item.cle, {
        type,
        quantite: qty,
        motif: motif.trim() || undefined,
        date_operation: date || undefined,
        reference_externe: reference.trim() || undefined,
        commentaire: commentaire.trim() || undefined,
      }, stockBusinessModule(item));
      toast.success(`${type === 'ENTREE' ? 'Entrée' : 'Sortie'} de ${formatQty(qty)} ${item.unite || ''} enregistrée`);
      onSaved();
    } catch (err) {
      toast.error(apiError(err, 'Erreur lors de l’enregistrement du mouvement'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} size="sm">
      <form onSubmit={save} className="p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-muted text-xs uppercase tracking-wide">Mouvement de stock</p>
            <h3 className="text-primary text-lg font-bold">{item.nom}</h3>
            <p className="text-muted text-xs mt-1">Stock actuel : {formatQty(item.quantite)} {item.unite || ''}</p>
          </div>
          <button type="button" onClick={onClose} className="text-muted hover:text-primary"><X size={20} /></button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {(['ENTREE', 'SORTIE'] as const).map(value => (
            <button
              key={value}
              type="button"
              onClick={() => setType(value)}
              className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-sm font-medium transition ${type === value
                ? value === 'ENTREE' ? 'bg-success/15 border-success/40 text-success' : 'bg-danger/15 border-danger/40 text-danger'
                : 'bg-surface-2 border-base text-muted hover:text-primary'}`}
            >
              {value === 'ENTREE' ? <Plus size={16} /> : <Minus size={16} />}
              {value === 'ENTREE' ? 'Entrée' : 'Sortie'}
            </button>
          ))}
        </div>

        <label className="block">
          <span className={labelClass}>Quantité ({item.unite || 'unités'}) *</span>
          <input
            type="number" min="0" step={whole ? 1 : 0.01} value={quantite}
            onChange={e => setQuantite(e.target.value)} className={inputClass} autoFocus
          />
          {whole && <span className="block text-xs text-muted mt-1">Nombres entiers uniquement.</span>}
          {overStock && <span className="block text-xs text-danger mt-1">Sortie supérieure au stock disponible ({formatQty(maxOut)}).</span>}
        </label>

        <label className="block">
          <span className={labelClass}>Date de l’opération</span>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className={inputClass} />
        </label>

        <label className="block">
          <span className={labelClass}>Motif</span>
          <input value={motif} onChange={e => setMotif(e.target.value)} placeholder={type === 'ENTREE' ? 'Achat, réception…' : 'Perte, casse, consommation…'} className={inputClass} />
        </label>

        <label className="block">
          <span className={labelClass}>Référence externe</span>
          <input value={reference} onChange={e => setReference(e.target.value)} placeholder="Bon de livraison, facture…" className={inputClass} />
        </label>

        <label className="block">
          <span className={labelClass}>Commentaire</span>
          <textarea value={commentaire} onChange={e => setCommentaire(e.target.value)} rows={2} className={inputClass} />
        </label>

        <div className="flex gap-3 pt-3 border-t border-base">
          <button type="button" onClick={onClose} disabled={saving} className="flex-1 px-4 py-2.5 rounded-xl bg-surface-2 border border-base text-muted hover:text-primary text-sm">Annuler</button>
          <button type="submit" disabled={saving || invalid} className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-accent text-black hover:bg-accent-2 text-sm font-medium disabled:opacity-50">
            {saving ? <><Loader size={16} className="animate-spin" />Enregistrement...</> : 'Enregistrer'}
          </button>
        </div>
      </form>
    </Modal>
  );
};

/* ─── Inventaire physique ─── */
const StockInventoryModal: React.FC<{
  item: StockOverviewItem | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ item, onClose, onSaved }) => {
  const [stockReel, setStockReel] = useState('');
  const [date, setDate] = useState(madagascarDate());
  const [regularise, setRegularise] = useState(false);
  const [motif, setMotif] = useState('');
  const [commentaire, setCommentaire] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!item) return;
    setStockReel(String(item.stock_reel ?? item.quantite));
    setDate(madagascarDate());
    setRegularise(false);
    setMotif('');
    setCommentaire('');
  }, [item]);

  if (!item) return null;
  const whole = wholeUnitsOnly(item);
  const reel = Number(stockReel);
  const difference = Number.isFinite(reel) ? reel - Number(item.quantite) : 0;
  const invalid = stockReel === '' || !Number.isFinite(reel) || reel < 0 || (whole && !Number.isInteger(reel));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invalid || saving) return;
    setSaving(true);
    try {
      const result = await stockService.createInventory(item.cle, {
        stock_reel: reel,
        regularise,
        inventory_date: date || undefined,
        motif: motif.trim() || undefined,
        commentaire: commentaire.trim() || undefined,
      }, stockBusinessModule(item));
      const gap = Number(result?.difference ?? difference);
      toast.success(
        gap === 0
          ? 'Inventaire enregistré : aucun écart constaté'
          : `Inventaire enregistré : écart de ${gap > 0 ? '+' : ''}${formatQty(gap)}${regularise ? ' (stock régularisé)' : ' (stock inchangé)'}`
      );
      onSaved();
    } catch (err) {
      toast.error(apiError(err, 'Erreur lors de l’inventaire'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} size="sm">
      <form onSubmit={save} className="p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-muted text-xs uppercase tracking-wide">Inventaire physique</p>
            <h3 className="text-primary text-lg font-bold">{item.nom}</h3>
            <p className="text-muted text-xs mt-1">Stock théorique : <strong className="text-primary">{formatQty(item.quantite)} {item.unite || ''}</strong></p>
          </div>
          <button type="button" onClick={onClose} className="text-muted hover:text-primary"><X size={20} /></button>
        </div>

        <label className="block">
          <span className={labelClass}>Stock réel compté ({item.unite || 'unités'}) *</span>
          <input type="number" min="0" step={whole ? 1 : 0.01} value={stockReel} onChange={e => setStockReel(e.target.value)} className={inputClass} autoFocus />
        </label>

        <div className={`rounded-xl border p-3 text-sm ${difference === 0 ? 'bg-surface-2 border-base text-muted' : difference > 0 ? 'bg-success/10 border-success/20 text-success' : 'bg-danger/10 border-danger/20 text-danger'}`}>
          Écart : <strong>{difference > 0 ? '+' : ''}{formatQty(difference)} {item.unite || ''}</strong>
          {difference !== 0 && <span className="block text-xs mt-0.5">Le stock réel est {difference > 0 ? 'supérieur' : 'inférieur'} au stock théorique.</span>}
        </div>

        <label className="block">
          <span className={labelClass}>Date de l’inventaire</span>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className={inputClass} />
        </label>

        <label className="flex items-start gap-3 bg-surface-2 border border-base rounded-xl p-3 cursor-pointer">
          <input type="checkbox" checked={regularise} onChange={e => setRegularise(e.target.checked)} className="mt-1 accent-[var(--color-accent)]" />
          <span className="text-sm">
            <span className="text-primary font-medium block">Régulariser le stock</span>
            <span className="text-muted text-xs">Crée un mouvement d’ajustement pour aligner le stock sur la quantité comptée.</span>
          </span>
        </label>

        <label className="block">
          <span className={labelClass}>Motif</span>
          <input value={motif} onChange={e => setMotif(e.target.value)} placeholder="Inventaire mensuel…" className={inputClass} />
        </label>

        <label className="block">
          <span className={labelClass}>Commentaire</span>
          <textarea value={commentaire} onChange={e => setCommentaire(e.target.value)} rows={2} className={inputClass} />
        </label>

        <div className="flex gap-3 pt-3 border-t border-base">
          <button type="button" onClick={onClose} disabled={saving} className="flex-1 px-4 py-2.5 rounded-xl bg-surface-2 border border-base text-muted hover:text-primary text-sm">Annuler</button>
          <button type="submit" disabled={saving || invalid} className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-accent text-black hover:bg-accent-2 text-sm font-medium disabled:opacity-50">
            {saving ? <><Loader size={16} className="animate-spin" />Enregistrement...</> : 'Enregistrer'}
          </button>
        </div>
      </form>
    </Modal>
  );
};

const FRIDGE_LOCATIONS = [
  { id: 10, label: 'Frigo Bar' },
  { id: 11, label: 'Frigo Rooftop' },
] as const;

const StockDailyFridgeInventoryModal: React.FC<{
  items: StockOverviewItem[];
  onClose: () => void;
  onSaved: () => void;
}> = ({ items, onClose, onSaved }) => {
  const [locationId, setLocationId] = useState<number>(10);
  const [liveItems, setLiveItems] = useState(items);
  const [dailyBalances, setDailyBalances] = useState<Record<string, DailyFridgeInventoryItem>>({});
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [savedKeys, setSavedKeys] = useState<Record<string, boolean>>({});
  const [regularise, setRegularise] = useState(true);
  const [saving, setSaving] = useState(false);
  useEffect(() => setLiveItems(items), [items]);
  const availableFridgeLocations = FRIDGE_LOCATIONS.filter(location =>
    liveItems.some(item => Number(item.location_id) === location.id && Number(item.quantite) > 0)
  );
  useEffect(() => {
    if (availableFridgeLocations.length > 0 && !availableFridgeLocations.some(location => location.id === locationId)) {
      setLocationId(availableFridgeLocations[0].id);
    }
  }, [availableFridgeLocations, locationId]);
  useEffect(() => {
    let active = true;
    const refreshStock = async () => {
      try {
        const [latestItems, dailyRows] = await Promise.all([
          stockService.getOverview(),
          stockService.getDailyFridgeInventory(),
        ]);
        if (active) {
          setLiveItems(latestItems);
          setDailyBalances(Object.fromEntries(dailyRows.map(row => [row.cle, row])));
        }
      } catch {
        // Keep the last available stock values if a refresh temporarily fails.
      }
    };
    refreshStock();
    const timer = window.setInterval(refreshStock, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);
  const fridgeItems = liveItems.filter(item => Number(item.location_id) === locationId)
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const complete = fridgeItems.length > 0 && fridgeItems.every(item => {
    const countKey = item.cle;
    const value = counts[countKey] ?? String(dailyBalances[item.cle]?.reste_prevu ?? item.quantite);
    return savedKeys[countKey]
      || (value.trim() !== '' && Number.isInteger(Number(value)) && Number(value) >= 0);
  });

  const printDailyInventory = () => {
    const locationLabel = FRIDGE_LOCATIONS.find(location => location.id === locationId)?.label || 'Frigo';
    const displayDate = madagascarDate().split('-').reverse().join('/');
    const rows = fridgeItems.map((item, index) => {
      const balance = dailyBalances[item.cle];
      const expectedRemainder = balance?.reste_prevu ?? item.quantite;
      const transferred = balance?.transferts_depuis_comptage ?? 0;
      return `<tr>
        <td class="number">${index + 1}</td>
        <td>${escapeHtml(item.nom)}<span class="unit">${escapeHtml(item.unite || 'unités')}</span></td>
        <td class="number">${escapeHtml(formatQty(transferred))}</td>
        <td class="number">${escapeHtml(formatQty(expectedRemainder))}</td>
        <td></td><td></td>
      </tr>`;
    }).join('');

    printThermal(`Inventaire ${locationLabel} - ${displayDate}`, `
      ${thermalHeader('INVENTAIRE JOURNALIER — FRIGO', [locationLabel, `Date : ${displayDate}`])}
      <table>
        <thead><tr><th>N°</th><th>Désignation des articles</th><th>Transféré</th><th>Reste prévu</th><th>Reste compté</th><th>Écart</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="6">Aucun article dans cet emplacement.</td></tr>'}</tbody>
      </table>
      <p class="signature-line">Responsable de l’inventaire : __________________________________</p>`, {
        css: `
          @page { size: A4 portrait; margin: 12mm; }
          html, body { width: auto !important; max-width: none !important; margin: 0 !important; padding: 0 !important; font-size: 10pt !important; line-height: 1.3 !important; }
          body { padding: 0 !important; }
          .header { text-align: left !important; border-bottom: 1px solid #555 !important; margin: 0 0 10mm !important; padding-bottom: 5mm !important; }
          .header .logo-wrap { display: none !important; }
          .header h1 { text-align: left !important; font-size: 18pt !important; margin: 0 0 3mm !important; }
          .header p { font-size: 11pt !important; }
          table { width: 100% !important; table-layout: fixed !important; margin-top: 0 !important; }
          th, td { padding: 7px 5px !important; border: 1px solid #555 !important; font-size: 9pt !important; }
          th { background: #eee !important; }
          th:nth-child(1) { width: 7%; }
          th:nth-child(2) { width: 35%; }
          th:nth-child(3) { width: 13%; }
          th:nth-child(4) { width: 15%; }
          th:nth-child(5) { width: 20%; }
          th:nth-child(6) { width: 12%; }
          .number { text-align: right !important; }
          .unit { display: block; font-size: 8pt; color: #555; }
          .signature-line { margin-top: 12mm !important; font-size: 10pt !important; }
        `,
      });
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!complete || saving) return;
    setSaving(true);
    let saved = 0;
    try {
      for (const item of fridgeItems) {
        const savedKey = item.cle;
        if (savedKeys[savedKey]) continue;
        await stockService.createInventory(item.cle, {
          stock_reel: Number(counts[savedKey] ?? dailyBalances[item.cle]?.reste_prevu ?? item.quantite),
          regularise,
          motif: FRIDGE_LOCATIONS.find(location => location.id === locationId)?.label,
        });
        setSavedKeys(current => ({ ...current, [savedKey]: true }));
        saved += 1;
      }
      toast.success(`Inventaire ${FRIDGE_LOCATIONS.find(location => location.id === locationId)?.label} enregistré : ${fridgeItems.length} article(s)`);
      onSaved();
      onClose();
    } catch (err) {
      toast.error(`Inventaire partiel : ${saved}/${fridgeItems.length} article(s) enregistré(s). ${apiError(err, 'Erreur lors de l’enregistrement')}`);
      if (saved > 0) onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={() => !saving && onClose()} size="xl">
      <form onSubmit={save} className="p-5 md:p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-muted text-xs uppercase tracking-wide">Comptage physique</p>
            <h3 className="text-primary text-xl font-bold">Inventaire des frigos</h3>
            <p className="text-muted text-sm mt-1">Le reste prévu suit le stock actuel. Les transferts et ventes sont comptés depuis le dernier inventaire, sans remise à zéro à minuit.</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} className="text-muted hover:text-primary" aria-label="Fermer"><X size={20} /></button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            {availableFridgeLocations.map(location => (
              <button key={location.id} type="button" onClick={() => setLocationId(location.id)}
                className={`px-3 py-2 rounded-lg border text-sm ${locationId === location.id ? 'border-accent text-primary bg-accent/10' : 'border-base text-muted bg-surface-2'}`}>
                {location.label} ({liveItems.filter(item => Number(item.location_id) === location.id).length})
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-secondary">Comptage : {madagascarDate().split('-').reverse().join('/')}</span>
            <button type="button" onClick={printDailyInventory} className="inline-flex items-center gap-2 rounded-lg border border-base px-3 py-2 text-sm text-secondary hover:text-primary">
              <Printer size={16} /> Imprimer
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-base rounded-xl max-h-[55vh]">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface-2 z-10">
              <tr>
                <th className="text-left p-3 text-muted">N°</th>
                <th className="text-left p-3 text-muted">Désignation des articles</th>
                <th className="text-right p-3 text-muted">Transféré</th>
                <th className="text-right p-3 text-muted">Reste compté</th>
                <th className="text-right p-3 text-muted">Écart</th>
              </tr>
            </thead>
            <tbody>
              {fridgeItems.length === 0 ? (
                <tr><td colSpan={5} className="p-8 text-center text-muted">Aucun article dans ce frigo. Transfère d’abord les articles vers cet emplacement.</td></tr>
              ) : fridgeItems.map((item, index) => {
                const countKey = item.cle;
                const alreadySaved = savedKeys[countKey];
                const balance = dailyBalances[item.cle];
                const transferred = balance?.transferts_depuis_comptage ?? 0;
                const expectedRemainder = balance?.reste_prevu ?? item.quantite;
                const entered = alreadySaved ? String(expectedRemainder) : (counts[countKey] ?? String(expectedRemainder));
                const difference = alreadySaved ? 0 : entered === '' ? null : Number(entered) - expectedRemainder;
                return <tr key={item.cle} className="border-t border-base">
                  <td className="p-3 text-muted">{index + 1}</td>
                  <td className="p-3 text-primary font-medium">{item.nom}<span className="block text-xs text-muted">{item.unite || 'unités'}</span></td>
                  <td className="p-3 text-right text-secondary">{formatQty(transferred)}</td>
                  <td className="p-2 text-right"><input type="number" min="0" step="1" inputMode="numeric" value={entered} disabled={alreadySaved}
                    onChange={event => setCounts(current => ({ ...current, [countKey]: event.target.value }))}
                    className={`${inputClass} min-w-28 max-w-36 text-right`} aria-label={`Reste compté pour ${item.nom}`} /></td>
                  <td className={`p-3 text-right font-semibold ${difference == null || difference === 0 ? 'text-muted' : difference > 0 ? 'text-success' : 'text-danger'}`}>
                    {alreadySaved ? 'Enregistré' : difference == null ? '—' : difference > 0 ? `+${formatQty(difference)}` : formatQty(difference)}
                  </td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>

        <label className="flex items-start gap-2 text-sm text-secondary">
          <input type="checkbox" checked={regularise} onChange={event => setRegularise(event.target.checked)} className="mt-1 accent-accent" />
          <span>Mettre à jour le stock théorique avec le reste compté</span>
        </label>
        <div className="flex justify-end gap-2 border-t border-base pt-3">
          <button type="button" onClick={onClose} disabled={saving} className="px-4 py-2 rounded-lg border border-base text-muted">Annuler</button>
          <button type="submit" disabled={!complete || saving} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-accent text-black font-medium disabled:opacity-50">
            {saving && <Loader size={15} className="animate-spin" />}{saving ? 'Enregistrement…' : 'Enregistrer le comptage'}
          </button>
        </div>
      </form>
    </Modal>
  );
};

/* ─── Modification d’un article de stock ou d’un ingrédient ─── */
const StockEditModal: React.FC<{ item: StockOverviewItem | null; onClose: () => void; onSaved: () => void }> = ({ item, onClose, onSaved }) => {
  const [nom, setNom] = useState('');
  const [categorie, setCategorie] = useState('');
  const [description, setDescription] = useState('');
  const [quantite, setQuantite] = useState('');
  const [seuil, setSeuil] = useState('');
  const [seuilMax, setSeuilMax] = useState('');
  const [unite, setUnite] = useState('');
  const [prixAchat, setPrixAchat] = useState('');
  const [prixVente, setPrixVente] = useState('');
  const [categories, setCategories] = useState<Array<{ id: number; nom: string }>>([]);
  const [newCategory, setNewCategory] = useState('');
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!item) return;
    let active = true;
    stockService.getCategories().then(rows => {
      if (active) setCategories(rows);
    }).catch(error => {
      if (active) toast.error(apiError(error, 'Impossible de charger les catégories'));
    });
    setNewCategory('');
    setNom(item.nom);
    setCategorie(item.categorie || '');
    setDescription(item.description || '');
    setQuantite(String(item.quantite));
    setSeuil(String(item.seuil_minimum));
    setSeuilMax(item.seuil_maximum == null ? '' : String(item.seuil_maximum));
    setUnite(item.unite || 'unités');
    setPrixAchat(String(item.prix_achat ?? 0));
    setPrixVente(String(item.prix_vente ?? 0));
    return () => { active = false; };
  }, [item]);

  if (!item) return null;
  const categoryOptions: SearchableStockOption[] = [
    ...categories.map(category => ({ value: category.nom, label: category.nom })),
    ...(categorie && !categories.some(category => category.nom === categorie) ? [{ value: categorie, label: categorie }] : []),
  ];
  const ingredient = item.item_type === 'INGREDIENT';
  const whole = wholeUnitsOnly(item);
  const qty = Number(quantite);
  const threshold = Number(seuil);
  const maximum = seuilMax === '' ? null : Number(seuilMax);
  const purchasePrice = Number(prixAchat);
  const salePrice = Number(prixVente);
  const maximumValid = maximum === null || (Number.isFinite(maximum) && maximum >= 0 && (!whole || Number.isInteger(maximum)));
  const invalid = quantite === '' || !Number.isFinite(qty) || qty < 0 || !nom.trim() || !unite.trim()
    || (ingredient && (!nom.trim() || !unite.trim() || prixAchat === '' || !Number.isFinite(purchasePrice) || purchasePrice < 0))
    || (['BAR', 'VIP'].includes(item.module) && (prixAchat === '' || !Number.isFinite(purchasePrice) || purchasePrice < 0))
    || prixAchat === '' || !Number.isFinite(purchasePrice) || purchasePrice < 0
    || (!ingredient && (prixVente === '' || !Number.isFinite(salePrice) || salePrice < 0))
    || seuil === '' || !Number.isFinite(threshold) || threshold < 0
    || (whole && (!Number.isInteger(qty) || !Number.isInteger(threshold)))
    || !maximumValid
    || (maximum !== null && Number.isFinite(threshold) && maximum > 0 && maximum < threshold);
  const difference = Number.isFinite(qty) ? qty - item.quantite : 0;

  const addCategory = async () => {
    const name = newCategory.trim();
    if (!name || categoryBusy) return;
    setCategoryBusy(true);
    try {
      const created = await stockService.createCategory(name);
      setCategories(await stockService.getCategories());
      setCategorie(created.nom || name);
      setNewCategory('');
      toast.success('Cat\u00e9gorie ajout\u00e9e');
    } catch (err) {
      toast.error(apiError(err, 'Impossible de cr\u00e9er cette cat\u00e9gorie'));
    } finally { setCategoryBusy(false); }
  };

  const removeCategory = async () => {
    const selected = categories.find(category => category.nom === categorie);
    if (!selected || categoryBusy || !window.confirm(`Supprimer la cat\u00e9gorie ${selected.nom} ?`)) return;
    setCategoryBusy(true);
    try {
      await stockService.deleteCategory(selected.id);
      setCategories(await stockService.getCategories());
      setCategorie('');
      toast.success('Cat\u00e9gorie supprim\u00e9e');
    } catch (err) {
      toast.error(apiError(err, 'Suppression impossible : cat\u00e9gorie utilis\u00e9e par un article'));
    } finally { setCategoryBusy(false); }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invalid) return;
    setSaving(true);
    try {
      await stockService.updateOverviewItem(item.cle, {
        quantite: qty,
        seuil_minimum: threshold,
        seuil_maximum: maximum,
        unite: unite.trim(),
        nom: nom.trim(),
        categorie: categorie.trim(),
        description: description.trim(),
        prix_achat: purchasePrice,
        ...(!ingredient ? { prix_vente: salePrice } : {}),
        ...(ingredient
          ? { nom: nom.trim(), unite: unite.trim(), prix_achat: purchasePrice }
          : {
            ...(['BAR', 'VIP'].includes(item.module) ? { prix_achat: purchasePrice } : {}),
            ...(['BAR', 'VIP'].includes(item.module) ? { unite: unite.trim() || 'unités' } : {}),
          }),
      }, stockBusinessModule(item));
      toast.success(ingredient ? `Ingrédient « ${nom.trim()} » mis à jour` : `Stock de « ${item.nom} » mis à jour`);
      onSaved();
    } catch (err) {
      toast.error(apiError(err, 'Erreur lors de la modification'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} size="md">
      <form onSubmit={save} className="p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-muted text-xs uppercase tracking-wide">{ingredient ? 'Modifier l’ingrédient' : `Modifier le stock · ${moduleLabel(item)}`}</p>
            <h3 className="text-primary text-lg font-bold">{item.nom}</h3>
          </div>
          <button type="button" onClick={onClose} className="text-muted hover:text-primary"><X size={20} /></button>
        </div>

        <label className="block">
            <span className={labelClass}>Nom</span>
            <input value={nom} onChange={e => setNom(e.target.value)} className={inputClass} autoFocus />
          </label>



        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block"><span className={labelClass}>Module</span><input value={MODULE_LABELS[item.module] || item.module} readOnly className={inputClass} /></label>
          <div className="block">
            <label className="block"><span className={labelClass}>Catégorie</span>
              <SearchableStockDropdown
                value={categorie}
                options={categoryOptions}
                onChange={setCategorie}
                placeholder="Rechercher une catégorie…"
                emptyLabel="Sans catégorie"
              />
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              <input value={newCategory} onChange={event => setNewCategory(event.target.value)} placeholder="Nouvelle cat&#233;gorie" className={`${inputClass} min-w-0 flex-1`} />
              <button type="button" onClick={addCategory} disabled={!newCategory.trim() || categoryBusy} className="rounded-lg border border-base px-3 py-2 text-sm text-primary disabled:opacity-50">+ Ajouter</button>
              <button type="button" onClick={removeCategory} disabled={!categories.some(category => category.nom === categorie) || categoryBusy} className="rounded-lg border border-danger/30 px-3 py-2 text-sm text-danger disabled:opacity-50">Supprimer</button>
            </div>
          </div>
        </div>
        <label className="block">
          <span className={labelClass}>Quantité restante ({item.unite || 'unités'})</span>
          <input type="number" min="0" step={whole ? 1 : 0.01} value={quantite} onChange={e => setQuantite(e.target.value)} className={inputClass} autoFocus={!ingredient} />
          {difference !== 0 && Number.isFinite(difference) && (
            <span className={`block text-xs mt-1 ${difference > 0 ? 'text-success' : 'text-danger'}`}>
              {difference > 0 ? 'Entrée' : 'Sortie'} de {formatQty(Math.abs(difference))} {item.unite || ''} par rapport au stock actuel ({formatQty(item.quantite)})
            </span>
          )}
        </label>

        <label className="block">
            <span className={labelClass}>Prix d’achat (MGA)</span>
            <input type="number" min="0" step="any" value={prixAchat} onChange={e => setPrixAchat(e.target.value)} className={inputClass} />
          </label>

        <label className="block">
            <span className={labelClass}>Unité</span>
            <StockUnitSelect value={unite} onChange={setUnite} />
          </label>

        {!ingredient && <label className="block"><span className={labelClass}>Prix de vente (MGA)</span><input type="number" min="0" step="any" value={prixVente} onChange={e => setPrixVente(e.target.value)} className={inputClass} /></label>}
        <label className="block"><span className={labelClass}>Description</span><textarea value={description} onChange={e => setDescription(e.target.value)} rows={2} className={inputClass} /></label>
        <label className="block">
          <span className={labelClass}>Seuil minimum (alerte « stock faible »)</span>
          <input type="number" min="0" step={whole ? 1 : 0.01} value={seuil} onChange={e => setSeuil(e.target.value)} className={inputClass} />
        </label>

        <label className="block">
          <span className={labelClass}>Seuil maximum (alerte « stock élevé »)</span>
          <input type="number" min="0" step={whole ? 1 : 0.01} value={seuilMax} onChange={e => setSeuilMax(e.target.value)} placeholder="Vide = aucune limite" className={inputClass} />
          {maximum !== null && Number.isFinite(threshold) && maximum > 0 && maximum < threshold && (
            <span className="block text-xs text-danger mt-1">Le seuil maximum doit être supérieur ou égal au seuil minimum.</span>
          )}
        </label>

        {whole && <p className="text-muted text-xs">Les quantités {['BAR', 'VIP'].includes(item.module) ? 'du bar' : ['FRIGO_BAR', 'FRIGO_ROOFTOP'].includes(item.module) ? 'du frigo' : 'de l’hôtel'} s’expriment en nombres entiers.</p>}

        <div className="flex gap-3 pt-3 border-t border-base">
          <button type="button" onClick={onClose} disabled={saving} className="flex-1 px-4 py-2.5 rounded-xl bg-surface-2 border border-base text-muted hover:text-primary text-sm">Annuler</button>
          <button type="submit" disabled={saving || invalid} className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-accent text-black hover:bg-accent-2 text-sm font-medium disabled:opacity-50">
            {saving ? <><Loader size={16} className="animate-spin" />Enregistrement...</> : 'Enregistrer'}
          </button>
        </div>
      </form>
    </Modal>
  );
};

/* ─── Création d'un nouvel article ─── */
const StockArticleModal: React.FC<{ onClose: () => void; onCreated: () => void }> = ({ onClose, onCreated }) => {
  const [module, setModule] = useState<StockModule>('BAR');
  const [nom, setNom] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [suppliers, setSuppliers] = useState<Array<{ id: number; nom: string }>>([]);
  const [supplierFormOpen, setSupplierFormOpen] = useState(false);
  const [supplierForm, setSupplierForm] = useState({ nom: '', telephone: '', email: '' });
  const [supplierBusy, setSupplierBusy] = useState(false);
  const [categorie, setCategorie] = useState('');
  const [unite, setUnite] = useState('unités');
  const [quantite, setQuantite] = useState('0');
  const [seuil, setSeuil] = useState('0');
  const [seuilMax, setSeuilMax] = useState('');
  const [prixAchat, setPrixAchat] = useState('0');
  const [prixVente, setPrixVente] = useState('0');
  const [description, setDescription] = useState('');
  const [categories, setCategories] = useState<StockCategory[]>([]);
  const [newCategory, setNewCategory] = useState('');
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    stockService.getCategories()
      .then(setCategories)
      .catch(err => toast.error(apiError(err, 'Impossible de charger les catégories')));
  }, []);

  useEffect(() => {
    let active = true;
    stockService.getSuppliers()
      .then(rows => { if (active) setSuppliers(rows); })
      .catch(err => { if (active) toast.error(apiError(err, 'Impossible de charger les fournisseurs')); });
    return () => { active = false; };
  }, []);

  const whole = module === 'BAR' || module === 'HOTEL';
  const qty = Number(quantite);
  const min = Number(seuil);
  const max = seuilMax === '' ? null : Number(seuilMax);
  const purchase = Number(prixAchat);
  const sale = Number(prixVente);
  const invalid = !nom.trim() || quantite === '' || !Number.isFinite(qty) || qty < 0
    || seuil === '' || !Number.isFinite(min) || min < 0
    || !Number.isFinite(purchase) || purchase < 0
    || !Number.isFinite(sale) || sale < 0
    || (whole && (!Number.isInteger(qty) || !Number.isInteger(min)))
    || (max !== null && (!Number.isFinite(max) || max < 0 || (whole && !Number.isInteger(max))))
    || (max !== null && max > 0 && max < min);

  const addCategory = async () => {
    const name = newCategory.trim();
    if (!name || categoryBusy) return;
    setCategoryBusy(true);
    try {
      const created = await stockService.createCategory(name);
      setCategories(await stockService.getCategories());
      setCategorie(created.nom || name);
      setNewCategory('');
      toast.success('Catégorie ajoutée');
    } catch (err) {
      toast.error(apiError(err, 'Impossible de créer cette catégorie'));
    } finally {
      setCategoryBusy(false);
    }
  };

  const addSupplier = async () => {
    const supplierName = supplierForm.nom.trim();
    if (!supplierName || supplierBusy) return;
    setSupplierBusy(true);
    try {
      const created = await stockService.createSupplier({
        nom: supplierName,
        telephone: supplierForm.telephone.trim() || undefined,
        email: supplierForm.email.trim() || undefined,
      });
      setSuppliers(current => [
        ...current.filter(supplier => supplier.id !== created.id),
        { id: created.id, nom: created.nom || supplierName },
      ]);
      setSupplierId(String(created.id));
      setSupplierForm({ nom: '', telephone: '', email: '' });
      setSupplierFormOpen(false);
      toast.success('Fournisseur ajout\u00e9');
    } catch (err) {
      toast.error(apiError(err, 'Impossible d\'ajouter ce fournisseur'));
    } finally {
      setSupplierBusy(false);
    }
  };

  const removeSupplier = async () => {
    const selected = suppliers.find(supplier => String(supplier.id) === supplierId);
    if (!selected || supplierBusy || !window.confirm(`Supprimer le fournisseur ${selected.nom} ?`)) return;
    setSupplierBusy(true);
    try {
      await stockService.deleteSupplier(selected.id);
      setSuppliers(current => current.filter(supplier => supplier.id !== selected.id));
      setSupplierId('');
      toast.success('Fournisseur supprim\u00e9');
    } catch (err) {
      toast.error(apiError(err, 'Impossible de supprimer ce fournisseur'));
    } finally {
      setSupplierBusy(false);
    }
  };

  const removeCategory = async () => {
    const selected = categories.find(category => category.nom === categorie);
    if (!selected || categoryBusy || !window.confirm(`Supprimer la catégorie ${selected.nom} ?`)) return;
    setCategoryBusy(true);
    try {
      await stockService.deleteCategory(selected.id);
      setCategories(await stockService.getCategories());
      setCategorie('');
      toast.success('Catégorie supprimée');
    } catch (err) {
      toast.error(apiError(err, 'Suppression impossible : catégorie utilisée par un article'));
    } finally {
      setCategoryBusy(false);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invalid || saving) return;
    setSaving(true);
    try {
      await stockService.createArticle({
        module,
        nom: nom.trim(),
        categorie: categorie.trim() || undefined,
        unite: unite.trim() || undefined,
        quantite: qty,
        seuil_minimum: min,
        seuil_maximum: max,
        prix_achat: purchase,
        prix_vente: sale,
        description: description.trim() || undefined,
        supplier_id: supplierId ? Number(supplierId) : undefined,
        ...(module === 'STOCK' ? { location_id: 6 } : {}),
      });
      toast.success(`Article « ${nom.trim()} » créé`);
      onCreated();
    } catch (err) {
      toast.error(apiError(err, 'Erreur lors de la création de l’article'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} size="md">
      <form onSubmit={save} className="p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-muted text-xs uppercase tracking-wide">Nouvel article</p>
            <h3 className="text-primary text-lg font-bold">Ajouter au stock</h3>
          </div>
          <button type="button" onClick={onClose} className="text-muted hover:text-primary"><X size={20} /></button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block">
            <span className={labelClass}>Module *</span>
            <select
              value={module}
              onChange={e => {
                const value = e.target.value as StockModule;
                setModule(value);
                if (value === 'RESTAURANT') setUnite('kg');
                else setUnite('unités');
              }}
              className={inputClass}
            >
              <option value="BAR">Bar · créer au dépôt central Bar</option>
              <option value="RESTAURANT">Alcool & Rooftop · créer au dépôt central Cuisine</option>
              <option value="HOTEL">Hôtel</option>
              <option value="HEBERGEMENT">Hébergement</option>
              <option value="CASINO">Casino</option>
              <option value="STOCK">Dépôt principal · article générique</option>
            </select>
          </label>

          <label className="block">
            <span className={labelClass}>Nom de l’article *</span>
            <input value={nom} onChange={e => setNom(e.target.value)} className={inputClass} autoFocus />
          </label>
          <div className="block">
            <label className="block">
              <span className={labelClass}>Fournisseur</span>
              <SearchableStockDropdown
                value={supplierId}
                options={suppliers.map(supplier => ({ value: String(supplier.id), label: supplier.nom }))}
                onChange={setSupplierId}
                placeholder="Rechercher un fournisseur..."
                emptyLabel="Aucun fournisseur"
              />
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => setSupplierFormOpen(open => !open)} disabled={supplierBusy || saving} className="rounded-lg border border-base px-3 py-2 text-sm text-primary disabled:opacity-50">
                {supplierFormOpen ? 'Fermer le formulaire' : '+ Ajouter fournisseur'}
              </button>
              <button type="button" onClick={() => void removeSupplier()} disabled={!supplierId || supplierBusy || saving} className="rounded-lg border border-danger/30 px-3 py-2 text-sm text-danger disabled:opacity-50">
                Supprimer
              </button>
            </div>
            {supplierFormOpen && <div className="mt-3 rounded-xl border border-base bg-surface-2/50 p-3">
              <p className="mb-3 text-sm font-medium text-primary">Nouveau fournisseur</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                  <span className={labelClass}>Nom *</span>
                  <input value={supplierForm.nom} onChange={event => setSupplierForm(form => ({ ...form, nom: event.target.value }))} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} disabled={supplierBusy || saving} className={inputClass} autoFocus />
                </label>
                <label className="block">
                  <span className={labelClass}>T&#233;l&#233;phone</span>
                  <input value={supplierForm.telephone} onChange={event => setSupplierForm(form => ({ ...form, telephone: event.target.value }))} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} disabled={supplierBusy || saving} className={inputClass} />
                </label>
                <label className="block">
                  <span className={labelClass}>E-mail</span>
                  <input type="email" value={supplierForm.email} onChange={event => setSupplierForm(form => ({ ...form, email: event.target.value }))} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} disabled={supplierBusy || saving} className={inputClass} />
                </label>
              </div>
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" onClick={() => { setSupplierFormOpen(false); setSupplierForm({ nom: '', telephone: '', email: '' }); }} disabled={supplierBusy} className="rounded-lg border border-base px-3 py-2 text-sm text-muted disabled:opacity-50">Annuler</button>
                <button type="button" onClick={() => void addSupplier()} disabled={!supplierForm.nom.trim() || supplierBusy || saving} className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-black disabled:opacity-50">
                  {supplierBusy ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </div>}
            {suppliers.length === 0 && !supplierFormOpen && <span className="mt-1 block text-xs text-muted">Aucun fournisseur enregistr&#233;.</span>}
          </div>

          <div className="block">
            <label className="block">
              <span className={labelClass}>Catégorie</span>
              <SearchableStockDropdown
                value={categorie}
                options={[
                  ...categories.map(category => ({ value: category.nom, label: category.nom })),
                  ...(categorie && !categories.some(category => category.nom === categorie) ? [{ value: categorie, label: categorie }] : []),
                ]}
                onChange={setCategorie}
                placeholder="Rechercher une catégorie…"
                emptyLabel="Sans catégorie"
              />
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              <input
                value={newCategory}
                onChange={event => setNewCategory(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void addCategory();
                  }
                }}
                disabled={categoryBusy || saving}
                placeholder="Nouvelle catégorie"
                className={`${inputClass} min-w-0 flex-1`}
              />
              <button type="button" onClick={addCategory} disabled={!newCategory.trim() || categoryBusy || saving} className="rounded-lg border border-base px-3 py-2 text-sm text-primary disabled:opacity-50">
                {categoryBusy ? 'En cours…' : '+ Ajouter'}
              </button>
              <button type="button" onClick={removeCategory} disabled={!categories.some(category => category.nom === categorie) || categoryBusy || saving} className="rounded-lg border border-danger/30 px-3 py-2 text-sm text-danger disabled:opacity-50">Supprimer</button>
            </div>
          </div>

          <label className="block">
            <span className={labelClass}>Unité</span>
            <StockUnitSelect value={unite} onChange={setUnite} />
          </label>

          <label className="block">
            <span className={labelClass}>Quantité initiale au dépôt central</span>
            <input type="number" min="0" step={whole ? 1 : 0.01} value={quantite} onChange={e => setQuantite(e.target.value)} className={inputClass} />
          </label>

          <details className="sm:col-span-2 rounded-xl border border-base p-3">
            <summary className="cursor-pointer text-sm text-secondary">Options avancées (seuils et prix)</summary>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3">
              <label className="block">
                <span className={labelClass}>Seuil minimum</span>
                <input type="number" min="0" step={whole ? 1 : 0.01} value={seuil} onChange={e => setSeuil(e.target.value)} className={inputClass} />
              </label>
              <label className="block">
                <span className={labelClass}>Seuil maximum</span>
                <input type="number" min="0" step={whole ? 1 : 0.01} value={seuilMax} onChange={e => setSeuilMax(e.target.value)} placeholder="Aucune limite" className={inputClass} />
              </label>
              <label className="block">
                <span className={labelClass}>Prix d’achat (MGA)</span>
                <input type="number" min="0" step="any" value={prixAchat} onChange={e => setPrixAchat(e.target.value)} className={inputClass} />
              </label>
              {module !== 'RESTAURANT' && <label className="block">
                <span className={labelClass}>Prix de vente (MGA)</span>
                <input type="number" min="0" step="any" value={prixVente} onChange={e => setPrixVente(e.target.value)} className={inputClass} />
              </label>}
              <label className="block sm:col-span-2">
                <span className={labelClass}>Description</span>
                <textarea value={description} onChange={e => setDescription(e.target.value)} rows={2} className={inputClass} />
              </label>
            </div>
          </details>
        </div>

        {whole && <p className="text-muted text-xs">Les quantités {module === 'BAR' ? 'du bar' : 'de l’hôtel'} s’expriment en nombres entiers.</p>}
        {module === 'BAR' && <p className="text-muted text-xs">L’article sera d’abord stocké au dépôt central Bar. Il apparaîtra dans le module Bar après validation du transfert.</p>}
        {module === 'RESTAURANT' && <p className="text-muted text-xs">L’article sera d’abord stocké au dépôt central Cuisine. Il apparaîtra dans Alcool & Rooftop après validation du transfert.</p>}

        <div className="flex gap-3 pt-3 border-t border-base">
          <button type="button" onClick={onClose} disabled={saving} className="flex-1 px-4 py-2.5 rounded-xl bg-surface-2 border border-base text-muted hover:text-primary text-sm">Annuler</button>
          <button type="submit" disabled={saving || invalid} className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-accent text-black hover:bg-accent-2 text-sm font-medium disabled:opacity-50">
            {saving ? <><Loader size={16} className="animate-spin" />Création...</> : 'Créer l’article'}
          </button>
        </div>
      </form>
    </Modal>
  );
};

/* ─── Confirmation de suppression ─── */
const StockDeleteModal: React.FC<{ item: StockOverviewItem | null; onClose: () => void; onDeleted: () => void }> = ({ item, onClose, onDeleted }) => {
  const [deleting, setDeleting] = useState(false);
  if (!item) return null;

  const remove = async () => {
    setDeleting(true);
    try {
      const result = await stockService.deleteOverviewItem(item.cle, stockBusinessModule(item));
      if (result && typeof result === 'object' && 'archived' in result && (result as any).archived) {
        toast.success(`« ${item.nom} » archivé : historique conservé`);
      } else {
        toast.success(`« ${item.nom} » supprimé du stock`);
      }
      onDeleted();
    } catch (err) {
      toast.error(apiError(err, 'Erreur lors de la suppression'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} size="sm">
      <div className="p-6 space-y-4">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-danger/10 text-danger flex items-center justify-center"><Trash2 size={20} /></span>
          <h3 className="text-primary text-lg font-bold">Supprimer cet article ?</h3>
        </div>
        <p className="text-secondary text-sm">
          <strong className="text-primary">{item.nom}</strong> ({moduleLabel(item)}) — {formatQty(item.quantite)} {item.unite || ''} en stock.
        </p>
        <p className="text-muted text-sm">
          {item.item_type === 'INGREDIENT'
            ? 'L’ingrédient sera désactivé et retiré des recettes. Son stock restant sera enregistré comme une sortie.'
            : item.module === 'BAR'
            ? 'Les ventes antérieures seront conservées. Si cet article a déjà été vendu, il sera retiré de la carte sans supprimer son historique.'
            : 'La ligne de stock sera supprimée et la quantité restante enregistrée comme sortie. Le produit reste dans le catalogue.'}
        </p>
        <div className="flex gap-3 pt-3 border-t border-base">
          <button onClick={onClose} disabled={deleting} className="flex-1 px-4 py-2.5 rounded-xl bg-surface-2 border border-base text-muted hover:text-primary text-sm">Annuler</button>
          <button onClick={remove} disabled={deleting} style={{ backgroundColor: 'var(--color-danger)', color: '#fff' }} className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl hover:opacity-90 text-sm font-medium disabled:opacity-50">
            {deleting ? <><Loader size={16} className="animate-spin" />Suppression...</> : 'Supprimer'}
          </button>
        </div>
      </div>
    </Modal>
  );
};

/* ─── Historique consolidé ─── */
const StockHistoryModal: React.FC<{ month: string; onClose: () => void }> = ({ month, onClose }) => {
  const [rows, setRows] = useState<StockHistoryEntry[]>([]);
  const [moduleFilter, setModuleFilter] = useState('tous');
  const [typeFilter, setTypeFilter] = useState('tous');
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRows(await stockService.getHistory({
        month,
        module: moduleFilter === 'tous' ? undefined : moduleFilter,
        type: typeFilter === 'tous' ? undefined : typeFilter as 'ENTREE' | 'SORTIE' | 'AJUSTEMENT',
        limit: HISTORY_PAGE_SIZE,
        offset: page * HISTORY_PAGE_SIZE,
      }));
    } catch (err) {
      setError(apiError(err, 'Impossible de charger l’historique'));
    } finally {
      setLoading(false);
    }
  }, [month, moduleFilter, typeFilter, page]);

  useEffect(() => {
    void load();
    const refreshTimer = window.setInterval(() => void load(), 30_000);
    const unsubscribeRealtime = onRealtimeChange(({ module }) => {
      if (['stock', 'bar', 'restaurant', 'alcool', 'hotel', 'global'].includes(module)) void load();
    });
    return () => {
      window.clearInterval(refreshTimer);
      unsubscribeRealtime();
    };
  }, [load]);
  useEffect(() => { setPage(0); }, [moduleFilter, typeFilter]);

  const typeLabel = (row: StockHistoryEntry) => {
    if (row.est_vente) return 'Vente';
    if (row.type_mouvement === 'ENTREE') return 'Entrée';
    if (row.type_mouvement === 'SORTIE') return 'Sortie';
    return 'Ajustement';
  };

  return (
    <Modal isOpen onClose={onClose} size="xl">
      <div className="p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-muted text-xs uppercase tracking-wide">Historique des mouvements · {monthLabel(month)}</p>
            <h3 className="text-primary text-lg font-bold">Journal du stock</h3>
          </div>
          <button onClick={onClose} className="text-muted hover:text-primary"><X size={20} /></button>
        </div>

        <div className="flex flex-wrap gap-2">
          <select value={moduleFilter} onChange={e => setModuleFilter(e.target.value)} className="px-3 py-2 bg-surface-2 border border-base rounded-xl text-primary text-sm">
            <option value="tous">Tous les modules</option>
            <option value="BAR">Bar & alcools</option>
            <option value="RESTAURANT">Alcool & Rooftop</option>
            <option value="HOTEL">Hôtel</option>
            <option value="HEBERGEMENT">Hébergement</option>
            <option value="CASINO">Casino</option>
          </select>
          <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} className="px-3 py-2 bg-surface-2 border border-base rounded-xl text-primary text-sm">
            <option value="tous">Tous les types</option>
            <option value="ENTREE">Entrées</option>
            <option value="SORTIE">Sorties</option>
            <option value="AJUSTEMENT">Ajustements</option>
          </select>
          <button onClick={load} disabled={loading} className="flex items-center gap-2 px-3 py-2 bg-surface-2 border border-base rounded-xl text-muted hover:text-primary text-sm disabled:opacity-50">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />Actualiser
          </button>
        </div>

        {error ? (
          <p className="text-danger text-sm">{error}</p>
        ) : loading && rows.length === 0 ? (
          <div className="flex items-center gap-2 text-muted text-sm py-12 justify-center"><Loader size={18} className="animate-spin" />Chargement de l’historique...</div>
        ) : rows.length === 0 ? (
          <p className="text-muted text-sm py-12 text-center">Aucun mouvement sur cette période.</p>
        ) : (
          <div className="border border-base rounded-xl overflow-x-auto max-h-[55vh]">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 sticky top-0 z-10">
                <tr>
                  <th className="text-left p-3 text-muted font-medium">Date</th>
                  <th className="text-left p-3 text-muted font-medium">Article</th>
                  <th className="text-left p-3 text-muted font-medium hidden sm:table-cell">Module</th>
                  <th className="text-left p-3 text-muted font-medium">Type</th>
                  <th className="text-right p-3 text-muted font-medium">Quantité</th>
                  <th className="text-right p-3 text-muted font-medium hidden md:table-cell">Stock après</th>
                  <th className="text-left p-3 text-muted font-medium hidden lg:table-cell">Motif</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => {
                  const out = row.type_mouvement === 'SORTIE';
                  return (
                    <tr key={`${row.source}-${row.id}`} className="border-t border-base">
                      <td className="p-3 text-secondary whitespace-nowrap text-xs">{formatDateTime(row.date_operation || row.created_at)}</td>
                      <td className="p-3">
                        <p className="text-primary font-medium text-xs">{row.article_nom}</p>
                        <p className="text-muted text-xs">{row.unite || ''}</p>
                      </td>
                      <td className="p-3 text-muted text-xs hidden sm:table-cell">{MODULE_LABELS[row.module] || row.module}</td>
                      <td className="p-3 text-xs">
                        <span className={`inline-flex px-2 py-0.5 rounded-full border font-medium ${row.est_vente
                          ? 'bg-warning/10 text-warning border-warning/20'
                          : out ? 'bg-danger/10 text-danger border-danger/20' : 'bg-success/10 text-success border-success/20'}`}>
                          {typeLabel(row)}
                        </span>
                      </td>
                      <td className={`p-3 text-right font-bold text-xs ${out ? 'text-danger' : 'text-success'}`}>{out ? '−' : '+'}{formatQty(row.quantite)}</td>
                      <td className="p-3 text-right text-secondary text-xs hidden md:table-cell">{row.stock_after == null ? '—' : formatQty(row.stock_after)}</td>
                      <td className="p-3 text-muted text-xs hidden lg:table-cell">
                        {row.motif || '—'}
                        {row.user_nom ? <span className="block">par {row.user_nom}</span> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-base">
          <button
            onClick={() => setPage(p => Math.max(0, p - 1))}
            disabled={page === 0 || loading}
            className="px-3 py-1.5 rounded-lg bg-surface-2 border border-base text-sm text-muted hover:text-primary disabled:opacity-40"
          >
            Précédent
          </button>
          <span className="text-sm text-muted">Page {page + 1}</span>
          <button
            onClick={() => setPage(p => p + 1)}
            disabled={rows.length < HISTORY_PAGE_SIZE || loading}
            className="px-3 py-1.5 rounded-lg bg-surface-2 border border-base text-sm text-muted hover:text-primary disabled:opacity-40"
          >
            Suivant
          </button>
        </div>
      </div>
    </Modal>
  );
};

/* ─── Inventaires du mois ─── */
const StockInventoriesModal: React.FC<{ month: string; onClose: () => void }> = ({ month, onClose }) => {
  const [rows, setRows] = useState<StockInventory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    stockService.getInventories({ month, limit: 200 })
      .then(data => { if (!cancelled) setRows(data); })
      .catch(err => { if (!cancelled) setError(apiError(err, 'Impossible de charger les inventaires')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [month]);

  return (
    <Modal isOpen onClose={onClose} size="xl">
      <div className="p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-muted text-xs uppercase tracking-wide">Inventaires · {monthLabel(month)}</p>
            <h3 className="text-primary text-lg font-bold">Comptages enregistrés</h3>
          </div>
          <button onClick={onClose} className="text-muted hover:text-primary"><X size={20} /></button>
        </div>

        {error ? (
          <p className="text-danger text-sm">{error}</p>
        ) : loading ? (
          <div className="flex items-center gap-2 text-muted text-sm py-12 justify-center"><Loader size={18} className="animate-spin" />Chargement...</div>
        ) : rows.length === 0 ? (
          <p className="text-muted text-sm py-12 text-center">Aucun inventaire enregistré pour ce mois.</p>
        ) : (
          <div className="border border-base rounded-xl overflow-x-auto max-h-[55vh]">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 sticky top-0 z-10">
                <tr>
                  <th className="text-left p-3 text-muted font-medium">Date</th>
                  <th className="text-left p-3 text-muted font-medium">Article</th>
                  <th className="text-right p-3 text-muted font-medium">Théorique</th>
                  <th className="text-right p-3 text-muted font-medium">Réel</th>
                  <th className="text-right p-3 text-muted font-medium">Écart</th>
                  <th className="text-left p-3 text-muted font-medium">Régularisé</th>
                  <th className="text-left p-3 text-muted font-medium hidden md:table-cell">Motif</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.id} className="border-t border-base">
                    <td className="p-3 text-secondary whitespace-nowrap text-xs">{formatDate(row.inventory_date)}</td>
                    <td className="p-3 text-primary text-xs">{row.article_nom}</td>
                    <td className="p-3 text-right text-secondary text-xs">{formatQty(row.stock_theorique)}</td>
                    <td className="p-3 text-right text-primary text-xs">{formatQty(row.stock_reel)}</td>
                    <td className={`p-3 text-right font-bold text-xs ${row.ecart > 0 ? 'text-success' : row.ecart < 0 ? 'text-danger' : 'text-muted'}`}>
                      {row.ecart > 0 ? '+' : ''}{formatQty(row.ecart)}
                    </td>
                    <td className="p-3 text-xs">
                      <span className={`inline-flex px-2 py-0.5 rounded-full border font-medium ${row.regularise ? 'bg-success/10 text-success border-success/20' : 'bg-surface-2 text-muted border-base'}`}>
                        {row.regularise ? 'Oui' : 'Non'}
                      </span>
                    </td>
                    <td className="p-3 text-muted text-xs hidden md:table-cell">{row.motif || '—'}{row.user_nom ? <span className="block">par {row.user_nom}</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
};

export const StockTransfersModal: React.FC<{
  onClose: () => void;
  onSaved: () => void;
  onAddArticle: () => void;
}> = ({ onClose, onSaved, onAddArticle }) => {
  const transferInputClass = 'w-full px-3 py-2 bg-surface-2 border border-base rounded-lg text-sm text-primary focus:outline-none focus:ring-2 focus:ring-accent/50 transition';
  const [section, setSection] = useState<'transfer' | 'history'>('transfer');
  const [centralItems, setCentralItems] = useState<CentralDepotItem[]>([]);
  const [transfers, setTransfers] = useState<StockTransfer[]>([]);
  const [transferSearch, setTransferSearch] = useState('');
  const [transferToDelete, setTransferToDelete] = useState<StockTransfer | null>(null);
  const [selectedTransferIds, setSelectedTransferIds] = useState<number[]>([]);
  const [bulkValidating, setBulkValidating] = useState(false);
  const [transferToEdit, setTransferToEdit] = useState<StockTransfer | null>(null);
  const [editSourceId, setEditSourceId] = useState(0);
  const [editItemKey, setEditItemKey] = useState('');
  const [editArticleSearch, setEditArticleSearch] = useState('');
  const [editArticleOpen, setEditArticleOpen] = useState(false);
  const [editQuantity, setEditQuantity] = useState('');
  const [editDestinationId, setEditDestinationId] = useState(0);
  const [editMotif, setEditMotif] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingTransfer, setDeletingTransfer] = useState(false);
  const [sourceId, setSourceId] = useState(6);
  const [destinationId, setDestinationId] = useState(3);
  const [itemKeys, setItemKeys] = useState<string[]>([]);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [itemSearch, setItemSearch] = useState('');
  const [showZeroStock, setShowZeroStock] = useState(false);
  const [motif, setMotif] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const role = String(AuthService.getCurrentUser()?.role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  const canReview = ['admin', 'super_admin', 'superadmin', 'manager', 'stock_manager'].includes(role);
  const canViewTransferHistory = canReview || ['caisse', 'caissier', 'cashier'].includes(role);
  const canDeleteTransfer = ['admin', 'super_admin', 'superadmin'].includes(role);
  const filteredTransfers = useMemo(() => {
    const query = transferSearch.trim().toLocaleLowerCase('fr');
    if (!query) return transfers;
    return transfers.filter(transfer => [transfer.article_nom, transfer.source_nom, transfer.destination_nom,
      transfer.motif, transfer.statut, transfer.demandeur_nom, transfer.user_nom, String(transfer.id)]
      .some(value => String(value || '').toLocaleLowerCase('fr').includes(query)));
  }, [transfers, transferSearch]);
  const pendingTransfers = transfers.filter(transfer => transfer.statut === 'EN_ATTENTE');
  const pendingTransferCount = pendingTransfers.length;
  const allPendingSelected = pendingTransferCount > 0
    && pendingTransfers.every(transfer => selectedTransferIds.includes(transfer.id));
  const sourceItems = useMemo(() => centralItems.filter(item => Number(item.depot_location_id) === sourceId)
    .sort((a, b) => a.nom.localeCompare(b.nom)), [centralItems, sourceId]);
  const sourceHasBarProducts = sourceItems.some(item => item.item_type === 'BAR_PRODUCT');
  const selectedItems = sourceItems.filter(item => itemKeys.includes(`${item.item_type}:${item.item_id}`));
  const editSourceItems = centralItems.filter(item => Number(item.depot_location_id) === editSourceId
    && (Number(item.quantite) > 0 || `${item.item_type}:${item.item_id}` === editItemKey));
  const selectedEditItem = editSourceItems.find(item => `${item.item_type}:${item.item_id}` === editItemKey);
  const filteredEditItems = editSourceItems.filter(item => item.nom.toLocaleLowerCase('fr')
    .includes(editArticleSearch.trim().toLocaleLowerCase('fr')));
  const matchingItems = useMemo(() => {
    const query = itemSearch.trim().toLocaleLowerCase('fr');
    return sourceItems.filter(item => (showZeroStock || Number(item.quantite) > 0)
      && (destinationId !== 13 || item.item_type === 'BAR_PRODUCT')
      && (!query || [item.nom, item.categorie || ''].some(value => value.toLocaleLowerCase('fr').includes(query))));
  }, [sourceItems, itemSearch, showZeroStock, destinationId]);
  const invalid = selectedItems.length === 0 || selectedItems.some(item => {
    const key = `${item.item_type}:${item.item_id}`;
    const quantityValue = Number(quantities[key]);
    const wholeQuantity = [3, 5, 6, 10, 11, 13].includes(sourceId) || item.item_type === 'BAR_PRODUCT' || [3, 5, 6, 10, 11, 13].includes(destinationId);
    return !Number.isFinite(quantityValue) || quantityValue <= 0 || quantityValue > Number(item.quantite)
      || (wholeQuantity && !Number.isInteger(quantityValue))
      || (destinationId === 13 && item.item_type !== 'BAR_PRODUCT');
  });

  const loadTransfers = async () => {
    setLoading(true);
    try {
      const [transferRows, depotItems, vipDepotItems] = await Promise.all([
        stockService.getTransfers(),
        stockService.getCentralDepotItems(),
        stockService.getCentralDepotItems('vip'),
      ]);
      setTransfers(transferRows);
      setSelectedTransferIds(current => current.filter(id => transferRows.some(transfer => transfer.id === id && transfer.statut === 'EN_ATTENTE')));
      setCentralItems([
        ...depotItems.filter(item => Number(item.depot_location_id) !== 13),
        ...vipDepotItems.filter(item => Number(item.depot_location_id) === 13),
      ]);
    } catch (err) {
      setError(apiError(err, 'Impossible de charger les transferts'));
    } finally {
      setLoading(false);
    }
  };

  const validateSelectedTransfers = async () => {
    const selected = pendingTransfers.filter(transfer => selectedTransferIds.includes(transfer.id));
    if (!selected.length || bulkValidating) return;
    setBulkValidating(true);
    const failedIds: number[] = [];
    let approvedCount = 0;
    let firstError = '';
    for (const transfer of selected) {
      try {
        await stockService.reviewTransfer(
          transfer.id, 'APPROUVE', undefined,
          [Number(transfer.source_location_id), Number(transfer.destination_location_id)].includes(13) ? 'vip' : undefined
        );
        approvedCount += 1;
      } catch (err) {
        failedIds.push(transfer.id);
        if (!firstError) firstError = apiError(err, 'Validation impossible');
      }
    }
    setSelectedTransferIds(failedIds);
    if (approvedCount > 0) toast.success(`${approvedCount} demande(s) validée(s)`);
    if (failedIds.length > 0) toast.error(`${failedIds.length} demande(s) non validée(s) : ${firstError}`);
    await loadTransfers();
    if (approvedCount > 0) onSaved();
    setBulkValidating(false);
  };

  useEffect(() => { loadTransfers(); }, []);
  useEffect(() => {
    const validKeys = new Set(sourceItems.map(item => `${item.item_type}:${item.item_id}`));
    if (itemKeys.some(key => !validKeys.has(key))) {
      setItemKeys(current => current.filter(key => validKeys.has(key)));
      setQuantities(current => Object.fromEntries(Object.entries(current).filter(([key]) => validKeys.has(key))));
    }
  }, [sourceItems, itemKeys]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (invalid || saving) return;
    setSaving(true);
    setError(null);
    const failed: string[] = [];
    let sent = 0;
    let firstError = '';
    for (const item of selectedItems) {
      const key = item.item_type + ':' + item.item_id;
      try {
        await stockService.createTransfer({
          item_type: item.item_type, item_id: item.item_id, quantite: Number(quantities[key]),
          depot_location_id: sourceId,
          destination_location_id: destinationId,
          motif: motif.trim() || undefined,
        });
        sent += 1;
      } catch (err) {
        failed.push(key);
        if (!firstError) firstError = apiError(err, 'Erreur lors du transfert');
      }
    }
    if (sent > 0) toast.success(sent + ' demande(s) envoyee(s) au responsable');
    if (failed.length > 0) {
      setItemKeys(failed);
      setQuantities(current => Object.fromEntries(Object.entries(current).filter(([key]) => failed.includes(key))));
      setError(failed.length + ' article(s) non transfere(s) : ' + firstError);
      toast.error(failed.length + ' demande(s) n\'ont pas pu etre envoyees');
    } else {
      setItemKeys([]);
      setQuantities({});
      setMotif('');
    }
    setSaving(false);
    await loadTransfers();
    onSaved();
  };

  const deleteTransfer = async () => {
    if (!transferToDelete || deletingTransfer || !canDeleteTransfer) return;
    setDeletingTransfer(true);
    try {
      await stockService.deleteTransfer(transferToDelete.id);
      toast.success('Demande de transfert supprimee');
      setTransferToDelete(null);
      await loadTransfers();
      onSaved();
    } catch (err) {
      toast.error(apiError(err, 'Impossible de supprimer cette demande'));
    } finally {
      setDeletingTransfer(false);
    }
  };

  const saveTransferEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!transferToEdit || savingEdit) return;
    const quantity = Number(editQuantity);
    const whole = transferToEdit.item_type === 'BAR_PRODUCT'
      || [3, 5, 6, 10, 11, 13].includes(Number(transferToEdit.source_location_id))
      || [3, 5, 6, 10, 11, 13].includes(editDestinationId);
    if (!editItemKey || !Number.isFinite(quantity) || quantity <= 0 || (whole && !Number.isInteger(quantity))) return;
    setSavingEdit(true);
    try {
      await stockService.updateTransfer(transferToEdit.id, {
        item_type: (editItemKey.split(':')[0] || transferToEdit.item_type) as CentralDepotItem['item_type'],
        item_id: Number(editItemKey.split(':')[1] || transferToEdit.item_id),
        source_location_id: editSourceId,
        quantite: quantity,
        destination_location_id: editDestinationId,
        motif: editMotif.trim(),
      });
      toast.success('Demande de transfert modifiée');
      setTransferToEdit(null);
      await loadTransfers();
    } catch (err) {
      toast.error(apiError(err, 'Impossible de modifier cette demande'));
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} size="xl">
      <div className="p-5 space-y-4 max-h-[85vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-muted text-xs uppercase tracking-wide">Transferts interservices</p>
            <h3 className="text-primary text-lg font-bold">Transférer un article</h3>
          </div>
          <button type="button" onClick={onClose} className="text-muted hover:text-primary"><X size={20} /></button>
        </div>
        <div className="flex gap-2 border-b border-base">
          <button type="button" onClick={() => setSection('transfer')} className={`px-3 py-1.5 text-xs border-b-2 ${section === 'transfer' ? 'border-accent text-primary font-semibold' : 'border-transparent text-muted'}`}>Nouveau transfert</button>
          {canViewTransferHistory && <button type="button" onClick={() => setSection('history')} className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs border-b-2 ${section === 'history' ? 'border-accent text-primary font-semibold' : 'border-transparent text-muted'}`}>
            Suivi des demandes
            <span className={`min-w-5 rounded-full px-1.5 py-0.5 text-center text-[10px] font-semibold ${pendingTransferCount ? 'bg-warning/15 text-warning' : 'bg-surface-2 text-muted'}`}>{pendingTransferCount}</span>
          </button>}
        </div>

        {section === 'transfer' && <>
        <p className="text-muted text-xs">Suivez les étapes : choisissez le dépôt de départ, la destination, les articles et les quantités. Le transfert sera effectué après validation par un responsable.</p>
        <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-2 gap-3 p-4 rounded-xl bg-surface-2 border border-base">
          <label className="block">
            <span className="block text-xs text-secondary mb-1">1. Dépôt de départ</span>
            <select value={sourceId} onChange={e => {
              const nextSource = Number(e.target.value);
              setSourceId(nextSource);
              setDestinationId(({ 1: 2, 2: 7, 3: 6, 4: 5, 5: 4, 6: 3, 7: 2, 8: 7, 9: 7, 10: 6, 11: 3, 12: 7 } as Record<number, number>)[nextSource] || 2);
              setItemKeys([]);
              setQuantities({});
              setItemSearch('');
            }} className={transferInputClass}>
              <optgroup label="Services">
                <option value={1}>Hébergement</option><option value={2}>Alcool & Rooftop</option><option value={3}>Bar</option><option value={10}>Frigo Bar</option><option value={11}>Frigo Rooftop</option>
                <option value={4}>Casino</option><option value={5}>Hôtel</option><option value={8}>Cuisine RDC</option><option value={9}>Cuisine rooftop</option>
              </optgroup>
              <optgroup label="Production"><option value={12}>Dépôt Production</option></optgroup>
              <optgroup label="Dépôts principaux"><option value={6}>Dépôt principal Bar</option><option value={7}>Dépôt principal Cuisine</option></optgroup>
            </select>
          </label>
          <label className="block">
            <span className="block text-xs text-secondary mb-1">2. Destination</span>
            <select value={destinationId} onChange={event => {
              const nextDestination = Number(event.target.value);
              setDestinationId(nextDestination);
              if (nextDestination === 13) {
                const barProductKeys = new Set(sourceItems.filter(item => item.item_type === 'BAR_PRODUCT')
                  .map(item => `${item.item_type}:${item.item_id}`));
                setItemKeys(current => current.filter(key => barProductKeys.has(key)));
                setQuantities(current => Object.fromEntries(Object.entries(current).filter(([key]) => barProductKeys.has(key))));
              }
            }} className={transferInputClass}>
              {[
                { id: 1, label: 'Hébergement' }, { id: 2, label: 'Alcool & Rooftop' }, { id: 3, label: 'Bar' },
                { id: 4, label: 'Casino' }, { id: 5, label: 'Hôtel' }, { id: 6, label: 'Dépôt principal Bar' },
                { id: 7, label: 'Dépôt principal Cuisine' }, { id: 8, label: 'Cuisine RDC' }, { id: 9, label: 'Cuisine rooftop' }, { id: 10, label: 'Frigo Bar' }, { id: 11, label: 'Frigo Rooftop' }, { id: 12, label: 'Dépôt Production' }, { id: 13, label: 'Dépôt VIP' },
              ].filter(location => location.id !== sourceId
                && (location.id !== 13 || (sourceId !== 13 && (sourceId === 6 || sourceHasBarProducts)))
                && (sourceId !== 13 || [3, 6].includes(location.id)))
                .map(location => <option key={location.id} value={location.id}>{location.label}</option>)}
            </select>
          </label>
          <label className="block">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <span className="text-xs text-secondary">3. Choisir les articles <span className="text-muted">({selectedItems.length} sélectionné(s) · {matchingItems.length} disponible(s))</span></span>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                <button type="button" onClick={() => setShowZeroStock(value => !value)} className="text-muted hover:text-primary">
                  {showZeroStock ? 'Masquer les stocks à zéro' : 'Afficher aussi les stocks à zéro'}
                </button>
                {matchingItems.length > 0 && <button type="button" onClick={() => {
                  const keys = matchingItems.map(item => `${item.item_type}:${item.item_id}`);
                  setItemKeys(current => Array.from(new Set([...current, ...keys])));
                }} className="text-accent hover:underline">Tout sélectionner</button>}
                {selectedItems.length > 0 && <button type="button" onClick={() => { setItemKeys([]); setQuantities({}); }} className="text-muted hover:text-primary">Tout désélectionner</button>}
              </div>
            </div>
            <div className="rounded-lg border border-base bg-surface overflow-hidden">
              <div className="p-2 border-b border-base"><input value={itemSearch} onChange={event => setItemSearch(event.target.value)} placeholder="Rechercher un article ou une catégorie..." className={transferInputClass} aria-label="Rechercher un article ou une catégorie à transférer" /></div>
              <div className="max-h-48 overflow-y-auto p-1">
                {matchingItems.length === 0 ? <div className="px-3 py-3 text-xs text-muted">
                  {sourceItems.length === 0 ? 'Aucun article dans ce dépôt.' : showZeroStock ? 'Aucun article ou catégorie ne correspond à la recherche.' : itemSearch ? 'Aucun article en stock ne correspond à cette recherche.' : 'Aucun article en stock dans ce dépôt.'}
                  {!showZeroStock && sourceItems.some(item => Number(item.quantite) <= 0) && <button type="button" onClick={() => setShowZeroStock(true)} className="ml-1 text-accent hover:underline">Afficher les stocks à zéro</button>}
                </div> : matchingItems.map(item => {
                  const key = `${item.item_type}:${item.item_id}`;
                  const chosen = itemKeys.includes(key);
                  return <button key={key} type="button" onClick={() => {
                    setItemKeys(current => chosen ? current.filter(selectedKey => selectedKey !== key) : [...current, key]);
                    setQuantities(current => { const next = { ...current }; if (chosen) delete next[key]; return next; });
                  }} className={`w-full rounded-md px-3 py-2.5 text-left text-sm hover:bg-surface-2 flex items-center gap-2.5 ${chosen ? 'text-primary bg-surface-2' : 'text-secondary'}`}>
                    {chosen ? <CheckCircle size={17} className="shrink-0 text-success" /> : <span className="w-[17px] h-[17px] shrink-0 rounded border border-base" />}
                    <span className="font-medium flex-1 min-w-0 break-words">{item.nom}</span>
                    <span className="text-muted whitespace-nowrap text-xs">{formatQty(item.quantite)} {item.unite || ''}</span>
                  </button>;
                })}
              </div>
            </div>
          </label>
          <div className="md:col-span-2 space-y-1.5">
            <span className="block text-xs text-secondary mb-1">4. Quantité à envoyer pour chaque article</span>
            {selectedItems.length === 0 ? <p className="rounded-lg border border-dashed border-base px-3 py-2 text-xs text-muted">Selectionnez un ou plusieurs articles dans la liste.</p> : selectedItems.map(item => {
              const key = `${item.item_type}:${item.item_id}`;
              const whole = [3, 5, 6, 10, 11, 13].includes(sourceId) || item.item_type === 'BAR_PRODUCT' || [3, 5, 6, 10, 11, 13].includes(destinationId);
              return <div key={key} className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_160px_auto] items-center gap-2 rounded-lg border border-base bg-surface p-2">
                <div className="min-w-0"><p className="text-primary text-xs font-medium truncate">{item.nom}</p><p className="text-muted text-[11px]">Disponible : {formatQty(item.quantite)} {item.unite || ''}</p></div>
                <input type="text" inputMode={whole ? 'numeric' : 'decimal'} value={quantities[key] || ''} onChange={event => {
                  const raw = event.target.value.replace(',', '.');
                  const numeric = whole ? raw.replace(/\D/g, '') : raw.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
                  setQuantities(current => ({ ...current, [key]: numeric }));
                }} maxLength={15} className={transferInputClass} placeholder={`Quantite (${item.unite || 'unites'})`} aria-label={`Quantite a transferer pour ${item.nom}`} />
                <button type="button" onClick={() => { setItemKeys(current => current.filter(selectedKey => selectedKey !== key)); setQuantities(current => { const next = { ...current }; delete next[key]; return next; }); }} className="text-muted hover:text-danger p-1" aria-label={`Retirer ${item.nom}`}><X size={14} /></button>
              </div>;
            })}
          </div>
          <label className="block">
            <span className="block text-xs text-secondary mb-1">Motif <span className="text-muted">(facultatif)</span></span>
            <input value={motif} onChange={e => setMotif(e.target.value)} className={transferInputClass} placeholder="Exemple : approvisionnement du service" />
          </label>
          <div className="md:col-span-2 flex justify-end">
            <button type="submit" disabled={saving || invalid} className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-accent text-black hover:bg-accent-2 text-xs font-medium disabled:opacity-50">
              {saving ? <Loader size={14} className="animate-spin" /> : <ArrowLeftRight size={14} />}
              {saving ? 'Envoi en cours...' : selectedItems.length > 1 ? 'Envoyer les demandes de transfert' : 'Envoyer la demande de transfert'}
            </button>
          </div>
        </form>

        {canReview && sourceItems.length === 0 && (
          <div className="rounded-xl border border-warning/20 bg-warning/10 p-4 space-y-2">
            <p className="text-primary font-medium">Ce dépôt ne contient aucun article disponible.</p>
            <p className="text-secondary text-sm">
              Ajoutez l’article et sa quantité depuis la page Stock. Il sera rangé dans le dépôt central correspondant.
            </p>
            <button type="button" onClick={onAddArticle} className="px-3 py-2 rounded-lg bg-accent text-black text-sm font-medium hover:bg-accent-2">
              Ajouter un article
            </button>
          </div>
        )}
        </>}

        {error && <p className="rounded-lg border border-danger/20 bg-danger/10 p-3 text-sm text-danger">{error}</p>}

        {section === 'history' && <div>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h4 className="text-primary font-semibold">Demandes et validations</h4>
            <span className="rounded-full bg-warning/10 px-2.5 py-1 text-xs font-medium text-warning">{pendingTransferCount} en attente</span>
          </div>
          {canReview && pendingTransferCount > 0 && <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-base bg-surface-2 p-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-secondary">
              <input type="checkbox" checked={allPendingSelected} disabled={bulkValidating}
                onChange={event => setSelectedTransferIds(event.target.checked ? pendingTransfers.map(transfer => transfer.id) : [])}
                className="accent-[var(--color-accent)]" />
              Sélectionner toutes les demandes en attente ({pendingTransferCount})
            </label>
            <button type="button" onClick={validateSelectedTransfers}
              disabled={selectedTransferIds.length === 0 || bulkValidating}
              className="inline-flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-black hover:bg-accent-2 disabled:cursor-not-allowed disabled:opacity-50">
              {bulkValidating ? <Loader size={15} className="animate-spin" /> : <CheckCircle size={15} />}
              {bulkValidating ? 'Validation en cours…' : `Valider la sélection (${selectedTransferIds.length})`}
            </button>
          </div>}
          <div className="relative mb-3"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input value={transferSearch} onChange={event => setTransferSearch(event.target.value)} placeholder="Rechercher un article, service, statut..." className={`${transferInputClass} pl-9`} aria-label="Rechercher dans les demandes de transfert" /></div>
          {loading ? <p className="text-muted text-sm">Chargement…</p> : filteredTransfers.length === 0 ? <p className="text-muted text-sm">{transfers.length === 0 ? 'Aucun transfert enregistre.' : 'Aucune demande ne correspond a la recherche.'}</p> : (
            <div className="space-y-2.5">
              {filteredTransfers.map(transfer => {
                const pending = transfer.statut === 'EN_ATTENTE';
                return <article key={transfer.id} className="rounded-xl border border-base bg-surface p-3 sm:p-4 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {canReview && pending && <input type="checkbox" checked={selectedTransferIds.includes(transfer.id)} disabled={bulkValidating}
                          onChange={event => setSelectedTransferIds(current => event.target.checked
                            ? [...new Set([...current, transfer.id])]
                            : current.filter(id => id !== transfer.id))}
                          className="accent-[var(--color-accent)]" aria-label={`Sélectionner la demande ${transfer.article_nom}`} />}
                        <h5 className="font-semibold text-primary break-words">{transfer.article_nom}</h5>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${pending ? 'bg-warning/10 text-warning' : transfer.statut === 'APPROUVE' ? 'bg-success/10 text-success' : 'bg-surface-2 text-muted'}`}>{transfer.statut || 'EN_ATTENTE'}</span>
                      </div>
                      <p className="mt-1 text-xs text-muted">{formatDateTime(transfer.created_at)} ? par {transfer.demandeur_nom || transfer.user_nom || 'Utilisateur'}</p>
                    </div>
                    <p className="shrink-0 rounded-lg bg-surface-2 px-3 py-1.5 text-sm font-semibold text-primary">{formatQty(transfer.quantite)} <span className="font-normal text-secondary">{transfer.unite || ''}</span></p>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-secondary">
                    <span>{transfer.source_nom}</span><ArrowLeftRight size={14} className="text-muted" /><span>{transfer.destination_nom}</span>
                  </div>
                  {transfer.motif && <p className="mt-2 text-xs text-muted">Motif : {transfer.motif}</p>}
                  {(canReview && pending || canDeleteTransfer) && <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-base pt-3">
                    {canReview && pending && canDeleteTransfer && Number(transfer.source_location_id) !== 13 && <button type="button" onClick={() => {
                      setTransferToEdit(transfer);
                      setEditSourceId(Number(transfer.source_location_id));
                      setEditItemKey(`${transfer.item_type}:${transfer.item_id}`);
                      setEditArticleSearch('');
                      setEditArticleOpen(false);
                      setEditQuantity(String(transfer.quantite));
                      setEditDestinationId(Number(transfer.destination_location_id));
                      setEditMotif(transfer.motif || '');
                    }} className="inline-flex items-center gap-1.5 rounded-lg border border-base px-3 py-2 text-xs font-medium text-secondary hover:bg-surface-2 hover:text-primary"><Pencil size={14} />Modifier</button>}
                    {canReview && pending && <>
                      <button type="button" disabled={bulkValidating} onClick={async () => {
                        try {
                          await stockService.reviewTransfer(
                            transfer.id, 'APPROUVE', undefined,
                            [Number(transfer.source_location_id), Number(transfer.destination_location_id)].includes(13) ? 'vip' : undefined
                          );
                          toast.success('Transfert validé');
                          await loadTransfers();
                          onSaved();
                        } catch (err) {
                          toast.error(apiError(err, 'Impossible de valider le transfert'));
                        }
                      }} className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-black hover:bg-accent-2 disabled:opacity-50"><CheckCircle size={14} />Valider</button>
                      <button type="button" disabled={bulkValidating} onClick={async () => {
                        try {
                          await stockService.reviewTransfer(
                            transfer.id, 'REFUSE', undefined,
                            [Number(transfer.source_location_id), Number(transfer.destination_location_id)].includes(13) ? 'vip' : undefined
                          );
                          toast.success('Demande refusée');
                          await loadTransfers();
                        } catch (err) {
                          toast.error(apiError(err, 'Impossible de refuser la demande'));
                        }
                      }} className="rounded-lg border border-danger/30 px-3 py-2 text-xs font-medium text-danger hover:bg-danger/5 disabled:opacity-50">Refuser</button>
                    </>}
                    {canDeleteTransfer && <button type="button" onClick={() => setTransferToDelete(transfer)} title="Supprimer le suivi" aria-label={`Supprimer le suivi ${transfer.id}`} className="ml-auto rounded-lg p-2 text-muted hover:bg-danger/5 hover:text-danger" disabled={deletingTransfer}><Trash2 size={16} /></button>}
                  </div>}
                </article>;
              })}
            </div>
          )}
        </div>}
        {transferToEdit && <Modal isOpen onClose={() => !savingEdit && setTransferToEdit(null)} size="sm">
          <form onSubmit={saveTransferEdit} className="p-5 space-y-4">
            <div><h3 className="text-primary text-lg font-bold">Modifier la demande</h3></div>
            <label className="block"><span className="block text-xs text-secondary mb-1">Dépôt de départ</span>
              <select value={editSourceId} onChange={event => {
                const nextSource = Number(event.target.value);
                setEditSourceId(nextSource);
                const first = centralItems.find(item => Number(item.depot_location_id) === nextSource && Number(item.quantite) > 0);
                setEditItemKey(first ? `${first.item_type}:${first.item_id}` : '');
                if (editDestinationId === nextSource || (nextSource === 13 && ![3, 6].includes(editDestinationId))) {
                  setEditDestinationId(nextSource === 13 ? 3 : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].find(locationId => locationId !== nextSource) || 1);
                }
              }} className={transferInputClass}>
                {[{ id: 1, label: 'Hébergement' }, { id: 2, label: 'Alcool & Rooftop' }, { id: 3, label: 'Bar' }, { id: 4, label: 'Casino' }, { id: 5, label: 'Hôtel' }, { id: 6, label: 'Dépôt principal Bar' }, { id: 7, label: 'Dépôt principal Cuisine' }, { id: 8, label: 'Cuisine RDC' }, { id: 9, label: 'Cuisine rooftop' }, { id: 10, label: 'Frigo Bar' }, { id: 11, label: 'Frigo Rooftop' }, { id: 12, label: 'Dépôt Production' }].map(location => <option key={location.id} value={location.id}>{location.label}</option>)}
              </select>
            </label>
            <div className="relative"><label className="block"><span className="block text-xs text-secondary mb-1">Article</span>
              <div className="relative">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                <input type="search" value={editArticleOpen ? editArticleSearch : selectedEditItem ? `${selectedEditItem.nom} · ${formatQty(selectedEditItem.quantite)} ${selectedEditItem.unite || ''}` : ''}
                  onFocus={() => { setEditArticleOpen(true); setEditArticleSearch(''); }}
                  onChange={event => { setEditArticleSearch(event.target.value); setEditArticleOpen(true); }}
                  onKeyDown={event => { if (event.key === 'Escape') setEditArticleOpen(false); }}
                  className={`${transferInputClass} pl-9`} placeholder="Rechercher un article..." autoComplete="off" />
              </div>
            </label>
              {editArticleOpen && <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-base bg-surface shadow-lg">
                {filteredEditItems.length ? filteredEditItems.map(item => {
                  const key = `${item.item_type}:${item.item_id}`;
                  return <button type="button" key={key} onClick={() => {
                    setEditItemKey(key);
                    if (editDestinationId === 13 && item.item_type !== 'BAR_PRODUCT') {
                      setEditDestinationId(editSourceId === 3 ? 6 : 3);
                    }
                    setEditArticleSearch('');
                    setEditArticleOpen(false);
                  }}
                    className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-surface-2 ${key === editItemKey ? 'bg-surface-2' : ''}`}>
                    <span className="truncate text-primary">{item.nom}</span><span className="shrink-0 text-xs text-muted">Stock : {formatQty(item.quantite)} {item.unite || ''}</span>
                  </button>;
                }) : <p className="px-3 py-3 text-sm text-muted">Aucun article correspondant.</p>}
              </div>}
            </div>
            <label className="block"><span className="block text-xs text-secondary mb-1">Destination</span>
              <select value={editDestinationId} onChange={event => setEditDestinationId(Number(event.target.value))} className={transferInputClass}>
                {[
                  { id: 1, label: 'Hébergement' }, { id: 2, label: 'Alcool & Rooftop' }, { id: 3, label: 'Bar' },
                  { id: 4, label: 'Casino' }, { id: 5, label: 'Hôtel' }, { id: 6, label: 'Dépôt principal Bar' },
                { id: 7, label: 'Dépôt principal Cuisine' }, { id: 8, label: 'Cuisine RDC' }, { id: 9, label: 'Cuisine rooftop' }, { id: 10, label: 'Frigo Bar' }, { id: 11, label: 'Frigo Rooftop' }, { id: 12, label: 'Dépôt Production' }, { id: 13, label: 'Dépôt VIP' },
                ].filter(location => location.id !== editSourceId
                  && (editSourceId !== 13 || [3, 6].includes(location.id))
                  && (location.id !== 13 || editItemKey.startsWith('BAR_PRODUCT:')))
                  .map(location => <option key={location.id} value={location.id}>{location.label}</option>)}
              </select>
            </label>
            <label className="block"><span className="block text-xs text-secondary mb-1">Quantité ({transferToEdit.unite || 'unités'})</span>
              <input type="text" inputMode={editItemKey.startsWith('BAR_PRODUCT:') || [3, 5, 6, 10, 11, 13].includes(editSourceId) || [3, 5, 6, 10, 11, 13].includes(editDestinationId) ? 'numeric' : 'decimal'} value={editQuantity} onChange={event => {
                const raw = event.target.value.replace(',', '.');
                const whole = editItemKey.startsWith('BAR_PRODUCT:') || [3, 5, 6, 10, 11, 13].includes(editSourceId) || [3, 5, 6, 10, 11, 13].includes(editDestinationId);
                setEditQuantity(whole ? raw.replace(/\D/g, '') : raw.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1'));
              }} maxLength={15} className={transferInputClass} />
              <span className="text-muted text-xs">Le stock disponible sera vérifié lors de l’enregistrement.</span>
            </label>
            <label className="block"><span className="block text-xs text-secondary mb-1">Motif (facultatif)</span>
              <input value={editMotif} onChange={event => setEditMotif(event.target.value)} className={transferInputClass} placeholder="Exemple : réapprovisionnement" />
            </label>
            <div className="flex gap-2 pt-2"><button type="button" onClick={() => setTransferToEdit(null)} disabled={savingEdit} className="flex-1 rounded-lg border border-base px-3 py-2 text-sm">Annuler</button>
              <button type="submit" disabled={savingEdit || !editItemKey || !Number(editQuantity) || Number(editQuantity) <= 0} className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-black disabled:opacity-50">{savingEdit && <Loader size={14} className="animate-spin" />}Enregistrer</button></div>
          </form>
        </Modal>}
        {transferToDelete && <Modal isOpen onClose={() => !deletingTransfer && setTransferToDelete(null)} size="sm">
          <div className="space-y-4">
            <div><h3 className="text-primary font-semibold">Supprimer cette demande ?</h3><p className="text-muted text-sm mt-1">{transferToDelete.article_nom} · {formatQty(transferToDelete.quantite)} {transferToDelete.unite || ''}</p></div>
            <p className="text-xs text-muted">La suppression retire ce suivi de la liste. Les mouvements de stock deja effectues restent enregistres.</p>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setTransferToDelete(null)} disabled={deletingTransfer} className="px-3 py-2 rounded-lg border border-base text-secondary text-sm">Annuler</button>
              <button type="button" onClick={deleteTransfer} disabled={deletingTransfer} className="px-3 py-2 rounded-lg bg-danger text-white text-sm disabled:opacity-50">{deletingTransfer ? 'Suppression...' : 'Supprimer'}</button>
            </div>
          </div>
        </Modal>}
      </div>
    </Modal>
  );
};

const StockCentralEditModal: React.FC<{
  item: CentralDepotItem | null;
  mode: 'add' | 'remove' | 'inventory' | 'edit';
  onClose: () => void;
  onSaved: () => void;
}> = ({ item, mode, onClose, onSaved }) => {
  const [quantity, setQuantity] = useState('');
  const [movementDate, setMovementDate] = useState(madagascarDate());
  const [motif, setMotif] = useState('');
  const [reference, setReference] = useState('');
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!item) return;
    setQuantity(mode === 'inventory' || mode === 'edit' ? String(item.quantite) : '');
    setMovementDate(madagascarDate());
    setMotif(''); setReference(''); setComment('');
  }, [item, mode]);
  if (!item) return null;
  const entered = Number(quantity);
  const value = mode === 'add' ? Number(item?.quantite || 0) + entered : mode === 'remove' ? Number(item?.quantite || 0) - entered : entered;
  const whole = [6, 10, 11].includes(Number(item.depot_location_id)) || item.item_type === 'BAR_PRODUCT';
  const invalid = quantity === '' || !Number.isFinite(entered) || entered < 0 || !Number.isFinite(value) || value < 0
    || (whole && (!Number.isInteger(entered) || !Number.isInteger(value)))
    || ((mode === 'add' || mode === 'remove') && entered <= 0);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (invalid || saving) return;
    setSaving(true);
    try {
      await stockService.updateCentralDepotItem(item, value, {
        date_operation: movementDate || undefined,
        motif: motif.trim() || undefined,
        reference_externe: reference.trim() || undefined,
        commentaire: comment.trim() || undefined,
      });
      toast.success(`Stock central de « ${item.nom} » modifié`);
      onSaved();
    } catch (error) {
      toast.error(apiError(error, 'Impossible de modifier cet article'));
    } finally {
      setSaving(false);
    }
  };

  return <Modal isOpen onClose={onClose} size="sm">
    <form onSubmit={save} className="p-6 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div><p className="text-muted text-xs uppercase tracking-wide">Dépôt principal</p><h3 className="text-primary text-lg font-bold">{mode === "add" ? "Entrée stock" : mode === "remove" ? "Sortie stock" : mode === "edit" ? "Modifier le stock" : "Inventaire"}</h3><p className="text-secondary text-sm mt-1">{item.nom} · {item.depot_nom}</p></div>
        <button type="button" onClick={onClose} className="text-muted hover:text-primary"><X size={20} /></button>
      </div>
      <label className="block">
        <span className={labelClass}>{mode === "inventory" ? "Quantité réelle" : mode === "add" ? "Quantité reçue" : mode === "edit" ? "Nouvelle quantitÃ©" : "QuantitÃ© sortie"} ({item.unite || "unités"})</span>
        <input type="number" min="0" step={whole ? 1 : 0.01} value={quantity} onChange={event => setQuantity(event.target.value)} className={inputClass} autoFocus />
        <span className="text-muted text-xs">Actuellement : {formatQty(Number(item.quantite))} {item.unite || ''}</span>
      </label>
      {whole && <p className="text-muted text-xs">Ce dépôt utilise des quantités entières.</p>}
      <label className="block"><span className={labelClass}>Date du mouvement</span><input type="date" value={movementDate} onChange={event => setMovementDate(event.target.value)} className={inputClass} /></label>
      <label className="block"><span className={labelClass}>Motif</span><input value={motif} onChange={event => setMotif(event.target.value)} placeholder="Achat, réception, perte ou casse" className={inputClass} /></label>
      <label className="block"><span className={labelClass}>Référence externe</span><input value={reference} onChange={event => setReference(event.target.value)} placeholder="Bon de livraison, facture" className={inputClass} /></label>
      <label className="block"><span className={labelClass}>Commentaire</span><textarea value={comment} onChange={event => setComment(event.target.value)} rows={2} className={inputClass} /></label>
      <div className="flex gap-3 pt-3 border-t border-base">
        <button type="button" onClick={onClose} disabled={saving} className="flex-1 px-4 py-2.5 rounded-xl bg-surface-2 border border-base text-muted">Annuler</button>
        <button type="submit" disabled={saving || invalid} className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-accent text-black font-medium disabled:opacity-50">
          {saving && <Loader size={16} className="animate-spin" />}Enregistrer
        </button>
      </div>
    </form>
  </Modal>;
};

const StockCentralArticleEditModal: React.FC<{
  item: CentralDepotItem | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ item, onClose, onSaved }) => {
  const [nom, setNom] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [suppliers, setSuppliers] = useState<Array<{ id: number; nom: string }>>([]);
  const [categorie, setCategorie] = useState('');
  const [unite, setUnite] = useState('unités');
  const [quantite, setQuantite] = useState('');
  const [seuil, setSeuil] = useState('0');
  const [seuilMax, setSeuilMax] = useState('');
  const [prixAchat, setPrixAchat] = useState('0');
  const [prixVente, setPrixVente] = useState('0');
  const [description, setDescription] = useState('');
  const [categories, setCategories] = useState<StockCategory[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    stockService.getSuppliers()
      .then(rows => { if (active) setSuppliers(rows); })
      .catch(error => { if (active) toast.error(apiError(error, 'Impossible de charger les fournisseurs')); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!item) return;
    let active = true;
    stockService.getCategories().then(rows => {
      if (active) setCategories(rows);
    }).catch(error => {
      if (active) toast.error(apiError(error, 'Impossible de charger les catégories'));
    });
    setNom(item.nom);
    setSupplierId(item.fournisseur_id == null ? '' : String(item.fournisseur_id));
    setCategorie(item.categorie || '');
    setUnite(item.unite || 'unités');
    setQuantite(String(item.quantite));
    setSeuil(String(item.seuil_minimum ?? 0));
    setSeuilMax(item.seuil_maximum == null ? '' : String(item.seuil_maximum));
    setPrixAchat(String(item.prix_achat ?? 0));
    setPrixVente(String(item.prix_vente ?? 0));
    setDescription(item.description || '');
    return () => { active = false; };
  }, [item]);

  if (!item) return null;
  const categoryOptions: SearchableStockOption[] = [
    ...categories.map(category => ({ value: category.nom, label: category.nom })),
    ...(categorie && !categories.some(category => category.nom === categorie) ? [{ value: categorie, label: categorie }] : []),
  ];
  const whole = [6, 10, 11].includes(Number(item.depot_location_id)) || item.item_type === 'BAR_PRODUCT';
  const qty = Number(quantite);
  const minimum = Number(seuil);
  const maximum = seuilMax === '' ? null : Number(seuilMax);
  const purchase = Number(prixAchat);
  const sale = Number(prixVente);
  const invalid = !nom.trim() || !unite.trim() || quantite === '' || !Number.isFinite(qty) || qty < 0
    || seuil === '' || !Number.isFinite(minimum) || minimum < 0
    || prixAchat === '' || !Number.isFinite(purchase) || purchase < 0
    || (item.item_type !== 'INGREDIENT' && (prixVente === '' || !Number.isFinite(sale) || sale < 0))
    || (whole && (!Number.isInteger(qty) || !Number.isInteger(minimum)))
    || (maximum !== null && (!Number.isFinite(maximum) || maximum < 0 || (whole && !Number.isInteger(maximum)) || (maximum > 0 && maximum < minimum)));

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (invalid || saving) return;
    setSaving(true);
    try {
      const metadata = {
        seuil_minimum: minimum,
        seuil_maximum: maximum,
        unite: unite.trim(),
        nom: nom.trim(),
        categorie: categorie.trim(),
        prix_achat: purchase,
        ...(item.item_type !== 'INGREDIENT' ? { prix_vente: sale } : {}),
        description: description.trim(),
        supplier_id: supplierId ? Number(supplierId) : null,
      };
      await stockService.updateCentralDepotItem(item, qty, { ...metadata, motif: 'Modification article' });
      toast.success(`Article « ${nom.trim()} » modifié`);
      onSaved();
    } catch (error) {
      toast.error(apiError(error, 'Impossible de modifier cet article'));
    } finally {
      setSaving(false);
    }
  };

  return <Modal isOpen onClose={onClose} size="md">
    <form onSubmit={save} className="p-6 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div><p className="text-muted text-xs uppercase tracking-wide">Dépôt principal · {item.depot_nom}</p><h3 className="text-primary text-lg font-bold">Modifier l’article</h3></div>
        <button type="button" onClick={onClose} className="text-muted hover:text-primary" aria-label="Fermer"><X size={20} /></button>
      </div>
      <label className="block"><span className={labelClass}>Nom *</span><input value={nom} onChange={event => setNom(event.target.value)} className={inputClass} autoFocus /></label>
      <label className="block">
        <span className={labelClass}>Fournisseur</span>
        <SearchableStockDropdown
          value={supplierId}
          options={suppliers.map(supplier => ({ value: String(supplier.id), label: supplier.nom }))}
          onChange={setSupplierId}
          placeholder="Rechercher un fournisseur..."
          emptyLabel="Aucun fournisseur"
        />
      </label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {item.item_type !== 'INGREDIENT' && <label className="block"><span className={labelClass}>Catégorie</span><SearchableStockDropdown value={categorie} options={categoryOptions} onChange={setCategorie} placeholder="Rechercher ou saisir une catégorie…" allowCustom /></label>}
        <label className="block"><span className={labelClass}>Unité *</span><StockUnitSelect value={unite} onChange={setUnite} /></label>
      </div>
      <label className="block"><span className={labelClass}>Quantité du dépôt principal ({unite})</span><input type="number" min="0" step={whole ? 1 : 0.01} value={quantite} onChange={event => setQuantite(event.target.value)} className={inputClass} /></label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block"><span className={labelClass}>Prix d’achat (MGA)</span><input type="number" min="0" step="any" value={prixAchat} onChange={event => setPrixAchat(event.target.value)} className={inputClass} /></label>
        {item.item_type !== 'INGREDIENT' && <label className="block"><span className={labelClass}>Prix de vente (MGA)</span><input type="number" min="0" step="any" value={prixVente} onChange={event => setPrixVente(event.target.value)} className={inputClass} /></label>}
      </div>
      <label className="block"><span className={labelClass}>Description</span><textarea value={description} onChange={event => setDescription(event.target.value)} rows={2} className={inputClass} /></label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block"><span className={labelClass}>Seuil minimum</span><input type="number" min="0" step={whole ? 1 : 0.01} value={seuil} onChange={event => setSeuil(event.target.value)} className={inputClass} /></label>
        <label className="block"><span className={labelClass}>Seuil maximum</span><input type="number" min="0" step={whole ? 1 : 0.01} value={seuilMax} onChange={event => setSeuilMax(event.target.value)} placeholder="Vide = aucune limite" className={inputClass} /></label>
      </div>
      <div className="flex gap-3 pt-3 border-t border-base">
        <button type="button" onClick={onClose} disabled={saving} className="flex-1 px-4 py-2.5 rounded-xl bg-surface-2 border border-base text-muted">Annuler</button>
        <button type="submit" disabled={saving || invalid} className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-accent text-black font-medium disabled:opacity-50">{saving && <Loader size={16} className="animate-spin" />}Enregistrer</button>
      </div>
    </form>
  </Modal>;
};

const StockCentralDeleteModal: React.FC<{
  item: CentralDepotItem | null;
  onClose: () => void;
  onDeleted: () => void;
}> = ({ item, onClose, onDeleted }) => {
  const [deleting, setDeleting] = useState(false);
  if (!item) return null;
  const remove = async () => {
    setDeleting(true);
    try {
      await stockService.deleteCentralDepotItem(item);
      toast.success(`« ${item.nom} » retiré du dépôt principal`);
      onDeleted();
    } catch (error) {
      toast.error(apiError(error, 'Impossible de supprimer cet article du dépôt principal'));
    } finally {
      setDeleting(false);
    }
  };
  return <Modal isOpen onClose={onClose} size="sm">
    <div className="p-6 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div><p className="text-muted text-xs uppercase tracking-wide">Dépôt principal</p><h3 className="text-primary text-lg font-bold">Retirer cet article ?</h3><p className="text-secondary text-sm mt-1">{item.nom} · {item.depot_nom}</p></div>
        <button type="button" onClick={onClose} className="text-muted hover:text-primary"><X size={20} /></button>
      </div>
      <p className="text-muted text-sm">L’article sera retiré de ce dépôt. Son catalogue dans le Bar ou Alcool & Rooftop ne sera pas supprimé.</p>
      <div className="flex gap-3 pt-3 border-t border-base">
        <button type="button" onClick={onClose} disabled={deleting} className="flex-1 px-4 py-2.5 rounded-xl bg-surface-2 border border-base text-muted">Annuler</button>
        <button type="button" onClick={remove} disabled={deleting} className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-danger text-white font-medium disabled:opacity-50">
          {deleting && <Loader size={16} className="animate-spin" />}Supprimer
        </button>
      </div>
    </div>
  </Modal>;
};

const StockPage: React.FC = () => {
  const currentRole = String(AuthService.getCurrentUser()?.role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  const canManageStock = ['admin', 'super_admin', 'superadmin', 'manager', 'stock_manager'].includes(currentRole);
  const [month, setMonth] = useState(currentMonth());
  const [items, setItems] = useState<StockOverviewItem[]>([]);
  const [centralDepotItems, setCentralDepotItems] = useState<CentralDepotItem[]>([]);
  const [centralEditing, setCentralEditing] = useState<CentralDepotItem | null>(null);
  const [centralEditMode, setCentralEditMode] = useState<'add' | 'remove' | 'inventory' | 'edit'>('inventory');
  const [centralViewing, setCentralViewing] = useState<CentralDepotItem | null>(null);
  const [centralDeleting, setCentralDeleting] = useState<CentralDepotItem | null>(null);
  const [centralSearch, setCentralSearch] = useState('');
  const [centralLocation, setCentralLocation] = useState<6 | 7>(6);
  const [activeTab, setActiveTab] = useState<'all' | 'central' | 'production'>('central');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('tous');
  const [locationFilter, setLocationFilter] = useState<string>('tous');
  const [categoryFilter, setCategoryFilter] = useState('toutes');
  const [statusFilter, setStatusFilter] = useState<'tous' | StockStatus>('tous');
  const [sort, setSort] = useState<'nom' | 'qte-asc' | 'qte-desc'>('nom');
  const [page, setPage] = useState(1);

  const [viewing, setViewing] = useState<StockOverviewItem | null>(null);
  const [editing, setEditing] = useState<StockOverviewItem | null>(null);
  const [deleting, setDeleting] = useState<StockOverviewItem | null>(null);
  const [movement, setMovement] = useState<{ item: StockOverviewItem; type: 'ENTREE' | 'SORTIE' } | null>(null);
  const [inventory, setInventory] = useState<StockOverviewItem | null>(null);
  const [creating, setCreating] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [inventoriesOpen, setInventoriesOpen] = useState(false);
  const [dailyFridgeInventoryOpen, setDailyFridgeInventoryOpen] = useState(false);
  const [transfersOpen, setTransfersOpen] = useState(!canManageStock);
  const [productionProducts, setProductionProducts] = useState<RestaurantProduct[]>([]);
  const [productionCategories, setProductionCategories] = useState<Category[]>([]);
  const [productionEditorOpen, setProductionEditorOpen] = useState(false);
  const [productionEditing, setProductionEditing] = useState<RestaurantProduct | null>(null);
  const [productionPendingDelete, setProductionPendingDelete] = useState<RestaurantProduct | null>(null);
  const [productionDeleteSaving, setProductionDeleteSaving] = useState(false);
  const [productionBatchItem, setProductionBatchItem] = useState<StockOverviewItem | null>(null);
  const [productionBatchQuantity, setProductionBatchQuantity] = useState('1');
  const [productionBatchSaving, setProductionBatchSaving] = useState(false);
  const productionItems = useMemo(() => items.filter((item) => (
    item.product_id != null && Number(item.location_id) === 12
    && String(item.categorie || '').trim().toLocaleLowerCase() === 'production'
  )), [items]);

  const load = useCallback(async () => {
    if (!canManageStock) return;
    setLoading(true);
    setError(null);
    try {
      if (activeTab === 'central') {
        const depotItems = await stockService.getCentralDepotItems();
        setCentralDepotItems(depotItems.filter(item => Number(item.depot_location_id) !== 13));
      } else if (activeTab === 'production') {
        setItems(await stockService.getOverview(month));
      } else {
        const [overview, vipOverview] = await Promise.all([
          stockService.getOverview(month),
          stockService.getOverview(month, 'vip'),
        ]);
        setItems([...overview, ...vipOverview]);
      }
    } catch (err: any) {
      setError(apiError(err, 'Impossible de charger le stock'));
    } finally {
      setLoading(false);
    }
  }, [month, canManageStock, activeTab]);

  useEffect(() => {
    if (activeTab !== 'production') return;
    let cancelled = false;
    Promise.all([restaurantService.getProducts({ actif: true }), restaurantService.getCategories()])
      .then(([productsResponse, categoriesResponse]) => {
        if (cancelled) return;
        if (productsResponse.success) setProductionProducts(productsResponse.data as RestaurantProduct[]);
        if (categoriesResponse.success) setProductionCategories(categoriesResponse.data as Category[]);
      })
      .catch((error) => { if (!cancelled) toast.error(apiError(error, 'Impossible de charger les productions.')); });
    return () => { cancelled = true; };
  }, [activeTab]);

  const saveProductionProduct = async (formData: Record<string, any>) => {
    const { ingredients = [], category_nom, ...productData } = formData;
    let category = productionCategories.find((item) => item.nom.trim().toLocaleLowerCase() === String(category_nom || 'Production').trim().toLocaleLowerCase());
    if (!category) {
      const response = await restaurantService.createCategory({ nom: 'Production' });
      if (!response.success || !response.data) throw new Error(response.message || 'Impossible de créer la catégorie Production.');
      category = response.data as Category;
      setProductionCategories((current) => [...current, category as Category]);
    }
    if (productionEditing) {
      const response = await restaurantService.updateProduct(productionEditing.id, {
        ...productData, category_id: category.id, afficher_dans_bar: true, envoyer_en_cuisine: false,
      });
      if (!response.success) throw new Error(response.message || 'Impossible de modifier la production.');
      const recipeResponse = await restaurantService.saveProductRecipe(productionEditing.id, ingredients);
      if (!recipeResponse.success) throw new Error(recipeResponse.message || 'Impossible d’enregistrer la recette.');
    } else {
      const response = await restaurantService.createProduct({
        ...productData, category_id: category.id, prix_achat: 0, afficher_dans_bar: true,
        envoyer_en_cuisine: false, ingredients,
      });
      if (!response.success) throw new Error(response.message || 'Impossible de créer la production.');
    }
    setProductionEditorOpen(false);
    setProductionEditing(null);
    await load();
    const productsResponse = await restaurantService.getProducts({ actif: true });
    if (productsResponse.success) setProductionProducts(productsResponse.data as RestaurantProduct[]);
    toast.success(productionEditing ? 'Production modifiée.' : 'Production créée.');
  };

  const deleteProductionProduct = async () => {
    if (!productionPendingDelete || productionDeleteSaving) return;
    setProductionDeleteSaving(true);
    try {
      await restaurantService.deleteProduct(productionPendingDelete.id);
      setProductionProducts((current) => current.filter((product) => product.id !== productionPendingDelete.id));
      setProductionPendingDelete(null);
      await load();
      toast.success(`Production « ${productionPendingDelete.nom} » supprimée.`);
    } catch (error) {
      toast.error(apiError(error, 'Impossible de supprimer cette production.'));
    } finally {
      setProductionDeleteSaving(false);
    }
  };

  const submitProductionBatch = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!productionBatchItem?.product_id || productionBatchSaving) return;
    const quantity = Number(productionBatchQuantity);
    if (!Number.isFinite(quantity) || quantity <= 0) { toast.error('Saisissez une quantité supérieure à zéro.'); return; }
    setProductionBatchSaving(true);
    try {
      const result = await stockService.produceProductBatch(Number(productionBatchItem.product_id), quantity);
      toast.success(`${formatQty(result.quantite_produite)} ${result.unite || ''} fabriqué(s). Stock disponible : ${formatQty(result.stock_disponible)} ${result.unite || ''}.`);
      setProductionBatchItem(null);
      setProductionBatchQuantity('1');
      await load();
    } catch (error) {
      toast.error(apiError(error, 'La fabrication a échoué. Vérifiez le stock des ingrédients.'));
    } finally { setProductionBatchSaving(false); }
  };

  const clearDepartmentStocks = async () => {
    const confirmed = window.confirm(
      'Vider les stocks des services ? Les quantités seront remises dans les dépôts principaux Bar/Cuisine pour que vous puissiez ensuite les transférer. Les plats et articles resteront dans les catalogues, et les historiques seront conservés.'
    );
    if (!confirmed) return;
    try {
      const result = await stockService.clearDepartmentStocks();
      const warning = result.stocksSansDepotPrincipal > 0
        ? ` ${result.stocksSansDepotPrincipal} ligne(s) restent dans leur emplacement, sans dépôt principal associé.`
        : '';
      toast.success(`Stocks de service vidés et remis dans les dépôts principaux. Les plats restent disponibles pour les transferts.${warning}`);
      setActiveTab('central');
      setPage(1);
      await load();
    } catch (err: any) {
      toast.error(apiError(err, 'Impossible de vider les stocks des services'));
    }
  };

  useEffect(() => { load(); }, [load]);

  const nonProductionItems = useMemo(() => items.filter(item => Number(item.location_id) !== 12), [items]);
  const itemsForModule = moduleFilter === 'tous' ? nonProductionItems : nonProductionItems.filter(item => item.module === moduleFilter);
  const stockLocations = useMemo(() => {
    const locations = new Map<string, { key: string; label: string; count: number }>();
    for (const item of nonProductionItems) {
      const key = overviewLocationKey(item);
      const existing = locations.get(key);
      const locationLabel = displayStockLabel(item.emplacement || MODULE_LABELS[item.module] || `Emplacement ${item.location_id || ''}`);
      locations.set(key, {
        key,
        label: existing?.label || (Number(item.location_id) > 0 ? locationLabel : `${locationLabel} (hors emplacement)`),
        count: (existing?.count || 0) + 1,
      });
    }
    return Array.from(locations.values()).sort((a, b) => a.label.localeCompare(b.label, 'fr'));
  }, [nonProductionItems]);

  const categories = useMemo(() => {
    const scoped = itemsForModule.filter(item => locationFilter === 'tous' || overviewLocationKey(item) === locationFilter);
    return Array.from(new Set(scoped.map(i => i.categorie || 'Sans catégorie'))).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [itemsForModule, locationFilter]);

  const filteredCentralItems = useMemo(() => {
    const term = centralSearch.trim().toLocaleLowerCase('fr');
    return centralDepotItems.filter(item => Number(item.depot_location_id) === centralLocation).filter(item =>
      !term ||
      item.nom.toLocaleLowerCase('fr').includes(term)
      || (item.fournisseur_nom || '').toLocaleLowerCase('fr').includes(term)
      || item.depot_nom.toLocaleLowerCase('fr').includes(term)
      || (centralLocation === 6 ? 'bar service' : 'cuisine quintana sky rdc rooftop').includes(term)
    );
  }, [centralDepotItems, centralSearch, centralLocation]);
  const selectedCentralItemCount = centralDepotItems.filter(item => Number(item.depot_location_id) === centralLocation).length;
  const centralItemCount = centralDepotItems.filter(item => [6, 7].includes(Number(item.depot_location_id))).length;

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const rows = nonProductionItems.filter(i =>
      (moduleFilter === 'tous' || i.module === moduleFilter)
      && (locationFilter === 'tous' || overviewLocationKey(i) === locationFilter)
      && (categoryFilter === 'toutes' || (i.categorie || 'Sans catégorie') === categoryFilter)
      && (statusFilter === 'tous' || statusOf(i) === statusFilter)
      && (!term || i.nom.toLowerCase().includes(term) || (i.code || '').toLowerCase().includes(term) || (i.categorie || '').toLowerCase().includes(term))
    );
    return rows.sort((a, b) => {
      if (sort === 'qte-asc') return a.quantite - b.quantite;
      if (sort === 'qte-desc') return b.quantite - a.quantite;
      return a.nom.localeCompare(b.nom, 'fr');
    });
  }, [nonProductionItems, search, moduleFilter, locationFilter, categoryFilter, statusFilter, sort]);

  // Revenir à la première page à chaque changement de filtre
  useEffect(() => { setPage(1); }, [search, moduleFilter, locationFilter, categoryFilter, statusFilter, sort]);

  const scopedForStats = itemsForModule.filter(item => locationFilter === 'tous' || overviewLocationKey(item) === locationFilter);
  const stats = {
    total: scopedForStats.length,
    ok: scopedForStats.filter(i => statusOf(i) === 'ok').length,
    faible: scopedForStats.filter(i => statusOf(i) === 'faible').length,
    eleve: scopedForStats.filter(i => statusOf(i) === 'eleve').length,
    rupture: scopedForStats.filter(i => statusOf(i) === 'rupture').length,
  };

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const hasFilters = search || moduleFilter !== 'tous' || locationFilter !== 'tous' || categoryFilter !== 'toutes' || statusFilter !== 'tous';

  const resetFilters = () => {
    setSearch('');
    setModuleFilter('tous');
    setLocationFilter('tous');
    setCategoryFilter('toutes');
    setStatusFilter('tous');
  };

  const afterAction = () => {
    setMovement(null);
    setInventory(null);
    setEditing(null);
    setDeleting(null);
    setViewing(null);
    setCreating(false);
    load();
  };

  // État du stock filtré imprimé sur le rouleau 80 mm (inventaire, réapprovisionnement)
  const printList = () => {
    const scope = [
      monthLabel(month),
      moduleFilter === 'tous' ? 'Tous les modules' : (MODULE_LABELS[moduleFilter] || moduleFilter),
      locationFilter === 'tous' ? '' : (stockLocations.find(location => location.key === locationFilter)?.label || ''),
      categoryFilter !== 'toutes' ? categoryFilter : '',
      statusFilter !== 'tous' ? STATUS_CONFIG[statusFilter].label : '',
    ].filter(Boolean).join(' · ');
    const rows = filtered.map(i => `
      <tr>
        <td>${escapeHtml(i.nom)}<div class="sub">${escapeHtml(displayStockLabel(i.emplacement || moduleLabel(i)))}</div></td>
        <td class="number">${escapeHtml(formatQty(i.quantite))}</td>
      </tr>`).join('');
    printThermal('État du stock', `
      ${thermalHeader('ÉTAT DU STOCK', [scope, `${filtered.length} article(s)`])}
      <table>
        <colgroup><col style="width:74%"><col style="width:26%"></colgroup>
        <thead><tr><th>Article</th><th class="number">Reste</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`);
  };

  if (canManageStock && loading && items.length === 0) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader size={40} className="animate-spin text-accent" />
        <span className="ml-3 text-muted">Chargement du stock...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-danger/10 border border-danger/20 rounded-lg p-6 text-danger text-center">
        <AlertCircle size={40} className="mx-auto mb-3" />
        <p className="text-lg font-medium">{error}</p>
        <button onClick={load} className="mt-3 px-4 py-2 bg-accent text-black rounded-lg hover:bg-accent/90 transition">
          Réessayer
        </button>
      </div>
    );
  }

  if (!canManageStock) {
    return <div className="p-6 space-y-4">
      <div><p className="text-muted text-xs uppercase tracking-wide">Stock</p><h1 className="text-primary text-2xl font-bold">Demandes de transfert</h1></div>
      <p className="text-secondary">Demandez la sortie d’un article du dépôt central Bar ou Cuisine. Le stock sera déplacé après validation du responsable.</p>
      {transfersOpen && <StockTransfersModal onClose={() => setTransfersOpen(false)} onSaved={() => {}} onAddArticle={() => {}} />}
      {!transfersOpen && <button type="button" onClick={() => setTransfersOpen(true)} className="px-4 py-2 rounded-lg bg-accent text-black">Nouvelle demande</button>}
    </div>;
  }

  return (
    <div className="space-y-6 pb-20">
      {/* En-tête */}
      <div className="space-y-4">
        <div>
          <h2 className="text-primary text-2xl font-bold" style={{ fontFamily: 'Playfair Display, serif' }}>
            Stock
          </h2>
          <p className="text-muted text-sm mt-1">{activeTab === 'central' ? 'Articles disponibles avant leur transfert vers un service' : activeTab === 'production' ? 'Fabrication et stock des produits finis' : 'Tous les articles et leur quantité restante, par module'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {activeTab === 'all' && <label className="flex min-w-0 items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-surface-2 border border-base">
            <span className="text-muted text-sm hidden sm:inline">Mois</span>
            <input
              type="month"
              value={month}
              onChange={e => setMonth(e.target.value)}
              className="min-w-0 w-full bg-transparent text-primary text-sm focus:outline-none"
            />
          </label>}
          {activeTab !== 'production' && <>
          <button
            onClick={() => setCreating(true)}
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-accent text-black hover:bg-accent-2 transition-all font-medium"
          >
            <Plus size={18} />
            <span>Ajouter</span>
          </button>
          <button
            onClick={() => setTransfersOpen(true)}
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-surface-2 border border-base text-primary hover:border-accent text-sm transition-all"
          >
            <ArrowLeftRight size={16} />
            <span>Transférer au service</span>
          </button>
          <button
            type="button"
            onClick={() => setDailyFridgeInventoryOpen(true)}
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-surface-2 border border-base text-primary hover:border-accent text-sm transition-all"
          >
            <ClipboardList size={16} />
            <span>Inventaire quotidien des frigos</span>
          </button>
          <details className="relative">
            <summary className="list-none cursor-pointer px-4 py-2.5 rounded-xl bg-surface-2 border border-base text-muted hover:text-primary text-sm">Autres actions</summary>
            <div className="absolute z-20 right-0 top-full mt-2 w-48 p-2 rounded-xl bg-surface border border-base shadow-xl space-y-1">
              <button type="button" onClick={() => setHistoryOpen(true)} className="w-full text-left px-3 py-2 rounded-lg text-sm text-secondary hover:bg-surface-2">Historique</button>
              <button type="button" onClick={() => setInventoriesOpen(true)} className="w-full text-left px-3 py-2 rounded-lg text-sm text-secondary hover:bg-surface-2">Inventaires</button>
              <button type="button" onClick={clearDepartmentStocks} className="w-full text-left px-3 py-2 rounded-lg text-sm text-danger hover:bg-danger/5">Vider les stocks des services</button>
              <button type="button" onClick={load} className="w-full text-left px-3 py-2 rounded-lg text-sm text-secondary hover:bg-surface-2">Actualiser</button>
              <button type="button" onClick={printList} disabled={filtered.length === 0} className="w-full text-left px-3 py-2 rounded-lg text-sm text-secondary hover:bg-surface-2 disabled:opacity-50">Imprimer</button>
            </div>
          </details>
          </>}
        </div>
      </div>

      <div className="flex gap-2 border-b border-base">
        <button type="button" onClick={() => setActiveTab('all')} className={`px-4 py-2 text-sm border-b-2 ${activeTab === 'all' ? 'border-accent text-primary font-semibold' : 'border-transparent text-muted'}`}>
          Tous les articles
        </button>
        <button type="button" onClick={() => setActiveTab('central')} className={`px-4 py-2 text-sm border-b-2 ${activeTab === 'central' ? 'border-accent text-primary font-semibold' : 'border-transparent text-muted'}`}>
          Dépôts principaux <span className="ml-1 text-xs">({centralItemCount})</span>
        </button>
        <button type="button" onClick={() => setActiveTab('production')} className={`px-4 py-2 text-sm border-b-2 ${activeTab === 'production' ? 'border-accent text-primary font-semibold' : 'border-transparent text-muted'}`}>
          Production <span className="ml-1 text-xs">({productionItems.length})</span>
        </button>
      </div>

      {activeTab === 'central' ? (
        <div className="bg-surface border border-base rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-base">
            <h3 className="text-primary font-semibold">Dépôt principal {centralLocation === 6 ? 'Bar' : 'Cuisine'}</h3>
            <p className="text-muted text-sm mt-1">Articles disponibles dans le dépôt principal {centralLocation === 6 ? 'du Bar' : 'de la Cuisine'} avant leur transfert vers les services.</p>
          </div>
          <div className="flex flex-wrap gap-2 p-3 border-b border-base">
            {([
              [6, 'Dépôt principal Bar'],
              [7, 'Dépôt principal Cuisine'],
            ] as const).map(([locationId, label]) => {
              const selected = centralLocation === locationId;
              const count = centralDepotItems.filter(item => Number(item.depot_location_id) === locationId).length;
              return <button
                key={locationId}
                type="button"
                onClick={() => { setCentralLocation(locationId); setCentralSearch(''); }}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm whitespace-nowrap border transition-all ${selected ? 'bg-accent text-black border-accent font-semibold' : 'bg-surface border-base text-muted hover:text-primary'}`}
              >
                {label}<span className={`text-xs px-1.5 rounded-md ${selected ? 'bg-black/15' : 'bg-surface-2'}`}>{count}</span>
              </button>;
            })}
          </div>
          <div className="p-3 border-b border-base">
            <div className="relative max-w-xl">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" size={18} />
              <input
                type="search"
                value={centralSearch}
                onChange={e => setCentralSearch(e.target.value)}
                placeholder="Rechercher un article ou un dépôt…"
                aria-label={`Rechercher dans le dépôt principal ${centralLocation === 6 ? 'Bar' : 'Cuisine'}`}
                className="w-full pl-10 pr-4 py-2.5 bg-surface-2 border border-base rounded-xl text-primary placeholder-muted focus:outline-none focus:ring-2 focus:ring-accent/50"
              />
            </div>
          </div>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="bg-surface-2 text-muted text-xs"><tr>
              <th className="p-3 text-left">{`DÉPÔT PRINCIPAL ${centralLocation === 6 ? 'BAR' : 'CUISINE'}`}</th><th className="p-3 text-left">ARTICLE</th>
              <th className="p-3 text-left">FOURNISSEUR</th><th className="p-3 text-left">DESTINATION</th><th className="p-3 text-right">QUANTITÉ DISPONIBLE</th><th className="p-3 text-right">ACTIONS</th>
            </tr></thead>
            <tbody>{filteredCentralItems.length === 0 ? <tr><td colSpan={6} className="p-8 text-center text-muted">{selectedCentralItemCount === 0 ? 'Aucun article dans ce dépôt.' : 'Aucun article ne correspond à cette recherche.'}</td></tr> : filteredCentralItems.map(item => (
              <tr key={`${item.item_type}:${item.item_id}:${item.depot_location_id}`} className="border-t border-base">
                <td className="p-3 text-secondary">{item.depot_nom}</td><td className="p-3 text-primary font-medium">{item.nom}</td><td className="p-3 text-secondary">{item.fournisseur_nom || '-'}</td>
                <td className="p-3 text-secondary">{item.depot_nom || (Number(item.depot_location_id) === 6 ? 'Service Bar' : 'Alcool & Rooftop')}</td>
                <td className="p-3 text-right font-semibold">{formatQty(Number(item.quantite))} {item.unite || ''}</td>
                <td className="p-3">
                  <div className="flex items-center justify-end gap-1">
                    <button type="button" onClick={() => { setCentralEditMode('add'); setCentralEditing(item); }} title="Entrée de stock" aria-label={`Ajouter du stock pour ${item.nom}`} className="flex items-center justify-center w-8 h-8 rounded-lg bg-success/10 border border-success/20 text-success hover:bg-success/20 transition"><Plus size={14} /></button>
                    <button type="button" onClick={() => { setCentralEditMode('remove'); setCentralEditing(item); }} title="Sortie de stock" aria-label={`Retirer du stock pour ${item.nom}`} className="flex items-center justify-center w-8 h-8 rounded-lg bg-danger/10 border border-danger/20 text-danger hover:bg-danger/20 transition"><Minus size={14} /></button>
                    <button type="button" onClick={() => { setCentralEditMode('inventory'); setCentralEditing(item); }} title="Inventaire" aria-label={`Faire l'inventaire de ${item.nom}`} className="flex items-center justify-center w-8 h-8 rounded-lg bg-surface-2 border border-base text-muted hover:text-primary transition"><ClipboardList size={14} /></button>
                    <button type="button" onClick={() => { setCentralEditMode('edit'); setCentralEditing(item); }} title="Modifier le stock" aria-label={`Modifier ${item.nom}`} className="flex items-center justify-center w-8 h-8 rounded-lg bg-surface-2 border border-base text-muted hover:text-primary transition"><Pencil size={14} /></button>
                    <button type="button" onClick={() => setCentralDeleting(item)} title="Supprimer du depot principal" aria-label={`Supprimer ${item.nom} du depot principal`} className="flex items-center justify-center w-8 h-8 rounded-lg bg-danger/10 border border-danger/20 text-danger hover:bg-danger/20 transition"><Trash2 size={14} /></button>
                    <button type="button" onClick={() => setCentralViewing(item)} title="Voir le détail" aria-label={`Voir ${item.nom}`} className="flex items-center justify-center w-8 h-8 rounded-lg bg-surface-2 border border-base text-muted hover:text-primary transition"><Eye size={14} /></button>
                  </div>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        </div>
      ) : activeTab === 'production' ? (
        <div className="space-y-4">
          <section className="flex flex-col gap-3 rounded-2xl border border-base bg-surface p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div>
              <h3 className="text-primary text-lg font-semibold">Produits fabriqués</h3>
              <p className="mt-1 max-w-2xl text-sm text-muted">Créez une recette à partir des dépôts principaux Bar et Cuisine. Chaque fabrication prélève les ingrédients et ajoute le produit fini au stock Restaurant, disponible à la vente au Bar et au Restaurant.</p>
            </div>
            <button type="button" onClick={() => { setProductionEditing(null); setProductionEditorOpen(true); }} className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:brightness-105">
              <Plus size={17} /> Nouvelle production
            </button>
          </section>

          <div className="overflow-hidden rounded-2xl border border-base bg-surface">
            <div className="flex items-center justify-between border-b border-base px-4 py-3">
              <h4 className="font-semibold text-primary">Catalogue de production</h4>
              <span className="text-sm text-muted">{productionItems.length} produit(s)</span>
            </div>
            {productionItems.length === 0 ? (
              <div className="p-10 text-center">
                <Package size={36} className="mx-auto mb-3 text-muted/50" />
                <p className="font-medium text-primary">Aucune production créée</p>
                <p className="mt-1 text-sm text-muted">Ajoutez un produit fini et définissez sa recette pour commencer.</p>
              </div>
            ) : (
              <div className="divide-y divide-base">
                {productionItems.map((item) => {
                  const product = productionProducts.find((candidate) => Number(candidate.id) === Number(item.product_id));
                  return <article key={item.cle} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-primary">{item.nom}</p>
                      <p className="mt-1 text-sm text-muted">Stock disponible : <span className="font-semibold text-primary">{formatQty(item.quantite)} {item.unite || ''}</span>{item.prix_vente != null ? ` · ${formatMoney(item.prix_vente)}` : ''}</p>
                      <p className="mt-1 text-xs text-muted">Vendu dans les modules Restaurant et Bar</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => { setProductionBatchItem(item); setProductionBatchQuantity('1'); }} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white sm:flex-none"><Plus size={16} /> Fabriquer</button>
                      {product && <button type="button" onClick={() => { setProductionEditing(product); setProductionEditorOpen(true); }} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-base bg-surface-2 px-4 py-2.5 text-sm font-medium text-secondary hover:text-primary sm:flex-none"><Pencil size={15} /> Recette</button>}
                      {product && <button type="button" onClick={() => setProductionPendingDelete(product)} title={`Supprimer ${product.nom}`} aria-label={`Supprimer la production ${product.nom}`} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-danger/30 bg-danger/10 px-4 py-2.5 text-sm font-medium text-danger transition hover:bg-danger/20 sm:flex-none"><Trash2 size={15} /> Supprimer</button>}
                    </div>
                  </article>;
                })}
              </div>
            )}
          </div>
        </div>
      ) : <>

      {/* Modules */}
      <div className="rounded-xl border border-base bg-surface p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => { setModuleFilter('tous'); setLocationFilter('tous'); setCategoryFilter('toutes'); }}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs sm:text-sm whitespace-nowrap transition-colors ${locationFilter === 'tous' ? 'bg-accent text-black border-accent font-semibold' : 'bg-surface-2 border-base text-secondary hover:border-accent/50 hover:text-primary'}`}
          >
            Tous les articles
            <span className={`rounded-md px-1.5 py-0.5 text-[10px] leading-none ${locationFilter === 'tous' ? 'bg-black/15' : 'bg-surface text-muted'}`}>{nonProductionItems.length}</span>
          </button>
          {stockLocations.length > 0 && <>
            {stockLocations.map(location => {
              const active = locationFilter === location.key;
              return <button
                key={location.key}
                type="button"
                onClick={() => { setModuleFilter('tous'); setLocationFilter(location.key); setCategoryFilter('toutes'); }}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs sm:text-sm whitespace-nowrap transition-colors ${active ? 'bg-accent/15 text-primary border-accent/50 font-semibold' : 'bg-surface-2 border-base text-secondary hover:border-accent/50 hover:text-primary'}`}
              >
                {location.label}
                <span className="rounded-md bg-surface px-1.5 py-0.5 text-[10px] leading-none text-muted">{location.count}</span>
              </button>;
            })}
          </>}
        </div>
      </div>

      {/* Indicateurs (cliquables pour filtrer par statut) */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {([
          ['tous', 'Articles', stats.total, 'bg-surface border-base', 'text-primary', <Package size={16} key="i" />],
          ['ok', 'En stock', stats.ok, 'bg-success/5 border-success/20', 'text-success', <CheckCircle size={16} key="i" />],
          ['faible', 'Stock faible', stats.faible, 'bg-warning/5 border-warning/20', 'text-warning', <AlertTriangle size={16} key="i" />],
          ['eleve', 'Stock élevé', stats.eleve, 'bg-accent/5 border-accent/20', 'text-accent', <ArrowUpCircle size={16} key="i" />],
          ['rupture', 'Rupture', stats.rupture, 'bg-danger/5 border-danger/20', 'text-danger', <XCircle size={16} key="i" />],
        ] as const).map(([key, label, value, box, text, icon]) => (
          <button
            key={key}
            onClick={() => setStatusFilter(key)}
            className={`${box} border rounded-xl p-4 text-left transition-all ${statusFilter === key ? 'ring-2 ring-accent/60' : 'hover:brightness-110'}`}
          >
            <p className="text-xs mb-1 flex items-center gap-1.5 text-muted"><span className={text}>{icon}</span>{label}</p>
            <p className={`${text} font-bold text-2xl`}>{value}</p>
          </button>
        ))}
      </div>

      {/* Recherche et filtres */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" size={18} />
          <input
            type="text"
            placeholder="Rechercher un article, un code ou une catégorie..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-surface border border-base rounded-xl text-primary placeholder-muted focus:outline-none focus:ring-2 focus:ring-accent/50 transition"
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          <div className="w-full md:w-[240px]">
            <SearchableStockDropdown
              value={categoryFilter}
              options={[
                { value: 'toutes', label: 'Toutes les catégories' },
                ...categories.map(category => ({ value: category, label: category })),
              ]}
              onChange={setCategoryFilter}
              placeholder="Rechercher une catégorie…"
            />
          </div>
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}
            className="px-4 py-2.5 bg-surface border border-base rounded-xl text-primary focus:outline-none focus:ring-2 focus:ring-accent/50 transition"
          >
            <option value="tous">Tous les statuts</option>
            <option value="ok">En stock</option>
            <option value="faible">Stock faible</option>
            <option value="eleve">Stock élevé</option>
            <option value="rupture">Rupture</option>
          </select>
          <select
            value={sort}
            onChange={e => setSort(e.target.value as typeof sort)}
            className="px-4 py-2.5 bg-surface border border-base rounded-xl text-primary focus:outline-none focus:ring-2 focus:ring-accent/50 transition"
          >
            <option value="nom">Trier : nom (A → Z)</option>
            <option value="qte-asc">Trier : quantité croissante</option>
            <option value="qte-desc">Trier : quantité décroissante</option>
          </select>
          {hasFilters && (
            <button
              onClick={resetFilters}
              className="px-4 py-2.5 bg-surface border border-base rounded-xl text-muted hover:text-primary transition flex items-center gap-2"
            >
              <X size={18} />
              Réinitialiser
            </button>
          )}
        </div>
      </div>

      {/* Tableau des articles */}
      <div className="bg-surface border border-base rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-base flex items-center justify-between">
          <h3 className="text-primary font-semibold">Liste des articles · {monthLabel(month)}</h3>
          <span className="text-muted text-sm">{filtered.length} article(s)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-base bg-surface-2">
                <th className="text-left p-3 text-muted font-medium text-xs">ARTICLES</th>
                <th className="text-left p-3 text-muted font-medium text-xs">EMPLACEMENT</th>
                <th className="text-right p-3 text-muted font-medium text-xs">STOCK MINIMUM</th>
                <th className="text-right p-3 text-muted font-medium text-xs hidden md:table-cell">STOCK MAXIMUM</th>
                <th className="text-right p-3 text-muted font-medium text-xs hidden lg:table-cell">STOCK reel</th>
                <th className="text-right p-3 text-muted font-medium text-xs hidden xl:table-cell">ENTRÉE </th>
                <th className="text-right p-3 text-muted font-medium text-xs hidden xl:table-cell">SORTIE </th>
                <th className="text-right p-3 text-muted font-medium text-xs hidden xl:table-cell">VENTE </th>
                <th className="text-right p-3 text-muted font-medium text-xs">STOCK RESTANT</th>

                <th className="text-right p-3 text-muted font-medium text-xs hidden md:table-cell">ÉCART</th>
                <th className="text-left p-3 text-muted font-medium text-xs">STATUT</th>
                <th className="text-right p-3 text-muted font-medium text-xs">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={13} className="text-center py-12">
                    <div className="flex flex-col items-center gap-3">
                      <Package size={48} className="text-muted/30" />
                      <p className="text-muted">Aucun article ne correspond aux filtres.</p>
                    </div>
                  </td>
                </tr>
              ) : visible.map(item => {
                const status = statusOf(item);
                const cfg = STATUS_CONFIG[status];
                const qtyColor = status === 'rupture' ? 'text-danger' : status === 'faible' ? 'text-warning' : status === 'eleve' ? 'text-accent' : 'text-primary';
                const ecart = item.ecart;
                const ecartColor = ecart != null && ecart > 0 ? 'text-success' : ecart != null && ecart < 0 ? 'text-danger' : 'text-muted';
                return (
                  <tr key={item.cle} className="border-b border-base last:border-0 hover:bg-surface-2/50 transition">
                    <td className="p-3">
                      <p className="text-primary font-medium text-xs">{item.nom}</p>
                      <p className="text-muted text-xs">{item.categorie || '—'}</p>
                      {item.code && <p className="text-muted text-xs">{item.code}</p>}
                    </td>
                    <td className="p-3 text-secondary text-xs whitespace-nowrap">{displayStockLabel(item.emplacement || moduleLabel(item))}</td>
                    <td className="p-3 text-right text-secondary text-xs">{formatQty(item.seuil_minimum)}</td>
                    <td className="p-3 text-right text-secondary text-xs hidden md:table-cell">{Number(item.seuil_maximum) > 0 ? formatQty(Number(item.seuil_maximum)) : '—'}</td>
                    <td className="p-3 text-right text-secondary text-xs hidden lg:table-cell">{item.stock_debut_mois != null ? formatQty(item.stock_debut_mois) : '—'}</td>
                    <td className="p-3 text-right text-success text-xs hidden xl:table-cell">{item.entree_mensuel ? `+${formatQty(item.entree_mensuel)}` : '—'}</td>
                    <td className="p-3 text-right text-danger text-xs hidden xl:table-cell">{item.sortie_mensuel ? `-${formatQty(item.sortie_mensuel)}` : '—'}</td>
                    <td className="p-3 text-right text-warning text-xs hidden xl:table-cell">{item.vente_mensuel ? formatQty(item.vente_mensuel) : '—'}</td>
                    <td className="p-3 text-right whitespace-nowrap">
                      <span className={`font-bold text-xs ${qtyColor}`}>{formatQty(item.quantite)}</span>
                      <span className="text-muted text-xs ml-1">{item.unite || ''}</span>
                    </td>
                    <td className="p-3 text-right text-secondary text-xs hidden lg:table-cell">{item.stock_reel != null ? formatQty(item.stock_reel) : '—'}</td>
                    <td className={`p-3 text-right text-xs hidden md:table-cell ${ecartColor}`}>{ecart ? (ecart > 0 ? `+${formatQty(ecart)}` : formatQty(ecart)) : '—'}</td>
                    <td className="p-3">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap ${cfg.className}`}>
                        {cfg.icon}
                        {cfg.label}
                      </span>
                    </td>
                    <td className="p-3">
                      <div className="flex items-center justify-end gap-1">
                        <button type="button" onClick={() => setEditing(item)} title="Modifier l'article" aria-label={`Modifier ${item.nom}`} className="flex items-center justify-center w-8 h-8 rounded-lg bg-surface-2 border border-base text-muted hover:text-primary transition">
                          <Pencil size={14} />
                        </button>
                        <button type="button" onClick={() => setDeleting(item)} title="Supprimer l'article" aria-label={`Supprimer ${item.nom}`} className="flex items-center justify-center w-8 h-8 rounded-lg bg-danger/10 border border-danger/20 text-danger hover:bg-danger/20 transition">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {pageCount > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-base">
            <span className="text-muted text-sm">
              {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filtered.length)} sur {filtered.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1}
                className="px-3 py-1.5 rounded-lg bg-surface-2 border border-base text-sm text-muted hover:text-primary disabled:opacity-40"
              >
                Précédent
              </button>
              <span className="text-sm text-primary">{page} / {pageCount}</span>
              <button
                onClick={() => setPage(p => Math.min(pageCount, p + 1))}
                disabled={page === pageCount}
                className="px-3 py-1.5 rounded-lg bg-surface-2 border border-base text-sm text-muted hover:text-primary disabled:opacity-40"
              >
                Suivant
              </button>
            </div>
          </div>
        )}
      </div>

      </>}

      <ProductModal
        isOpen={productionEditorOpen}
        onClose={() => { setProductionEditorOpen(false); setProductionEditing(null); }}
        onSubmit={saveProductionProduct}
        products={productionProducts}
        categories={productionCategories}
        editingProduct={productionEditing}
        initialProduct={productionEditing ? null : { category_nom: 'Production', afficher_dans_bar: true, envoyer_en_cuisine: false }}
        productionMode
      />
      {productionPendingDelete && <Modal
        isOpen
        onClose={() => { if (!productionDeleteSaving) setProductionPendingDelete(null); }}
        size="sm"
      >
        <div className="space-y-4 p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger/10 text-danger">
              <Trash2 size={19} />
            </div>
            <div>
              <h3 className="font-semibold text-primary">Supprimer cette production ?</h3>
              <p className="mt-1 break-words text-sm text-secondary">{productionPendingDelete.nom}</p>
            </div>
          </div>
          <p className="text-sm text-muted">
            Le produit, son stock de production et sa recette seront supprimés. Les lignes de ventes et les mouvements historiques conserveront leur libellé.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setProductionPendingDelete(null)}
              disabled={productionDeleteSaving}
              className="min-h-11 rounded-xl border border-base bg-surface-2 px-4 py-2.5 text-sm font-medium text-secondary disabled:opacity-50"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={() => void deleteProductionProduct()}
              disabled={productionDeleteSaving}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-danger px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {productionDeleteSaving && <Loader size={16} className="animate-spin" />}
              {productionDeleteSaving ? 'Suppression…' : 'Supprimer'}
            </button>
          </div>
        </div>
      </Modal>}
      {productionBatchItem && <Modal isOpen onClose={() => setProductionBatchItem(null)} size="sm">
        <form onSubmit={submitProductionBatch} className="space-y-4 p-5">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted">Nouvelle fabrication</p>
            <h3 className="mt-1 text-lg font-semibold text-primary">{productionBatchItem.nom}</h3>
            <p className="mt-1 text-sm text-muted">Les ingrédients seront retirés des dépôts principaux Bar et Cuisine.</p>
          </div>
          <label className="block space-y-1.5 text-sm font-medium text-secondary">
            Quantité à fabriquer ({productionBatchItem.unite || 'unités'})
            <input autoFocus type="number" min="0.001" step="0.001" value={productionBatchQuantity} onChange={(event) => setProductionBatchQuantity(event.target.value)} className={inputClass} />
          </label>
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={() => setProductionBatchItem(null)} className="min-h-11 flex-1 rounded-xl border border-base bg-surface-2 px-4 py-2.5 text-sm font-medium text-secondary">Annuler</button>
            <button type="submit" disabled={productionBatchSaving} className="min-h-11 flex-1 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{productionBatchSaving ? 'Fabrication…' : 'Fabriquer'}</button>
          </div>
        </form>
      </Modal>}

      <StockDetailsModal
        item={viewing}
        month={month}
        onClose={() => setViewing(null)}
        onEdit={(item) => { setViewing(null); setEditing(item); }}
        onMovement={(item, type) => { setViewing(null); setMovement({ item, type }); }}
        onInventory={(item) => { setViewing(null); setInventory(item); }}
      />
      {centralEditMode === 'edit' ? <StockCentralArticleEditModal
        item={centralEditing}
        onClose={() => setCentralEditing(null)}
        onSaved={() => { setCentralEditing(null); load(); }}
      /> : <StockCentralEditModal
        item={centralEditing}
        mode={centralEditMode}
        onClose={() => setCentralEditing(null)}
        onSaved={() => { setCentralEditing(null); load(); }}
      />}
      {centralViewing && <Modal isOpen onClose={() => setCentralViewing(null)} size="sm">
        <div className="p-6 space-y-4">
          <div className="flex items-start justify-between gap-4"><div><p className="text-muted text-xs uppercase tracking-wide">Dépôt principal</p><h3 className="text-primary text-lg font-bold">Détail de l’article</h3></div><button type="button" onClick={() => setCentralViewing(null)} className="text-muted hover:text-primary" aria-label="Fermer"><X size={20} /></button></div>
          <dl className="space-y-3 text-sm"><div><dt className="text-muted">Article</dt><dd className="text-primary font-medium">{centralViewing.nom}</dd></div><div><dt className="text-muted">Dépôt</dt><dd className="text-secondary">{centralViewing.depot_nom}</dd></div><div><dt className="text-muted">Quantité disponible</dt><dd className="text-primary font-semibold">{formatQty(Number(centralViewing.quantite))} {centralViewing.unite || ''}</dd></div><div><dt className="text-muted">Type</dt><dd className="text-secondary">{centralViewing.item_type}</dd></div></dl>
        </div>
      </Modal>}
      <StockCentralDeleteModal
        item={centralDeleting}
        onClose={() => setCentralDeleting(null)}
        onDeleted={() => { setCentralDeleting(null); load(); }}
      />
      <StockMovementModal
        item={movement?.item ?? null}
        defaultType={movement?.type ?? 'ENTREE'}
        onClose={() => setMovement(null)}
        onSaved={afterAction}
      />
      <StockInventoryModal
        item={inventory}
        onClose={() => setInventory(null)}
        onSaved={afterAction}
      />
      {dailyFridgeInventoryOpen && <StockDailyFridgeInventoryModal
        items={items}
        onClose={() => setDailyFridgeInventoryOpen(false)}
        onSaved={load}
      />}
      <StockEditModal
        item={editing}
        onClose={() => setEditing(null)}
        onSaved={afterAction}
      />
      <StockDeleteModal
        item={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={afterAction}
      />
      {creating && (
        <StockArticleModal
          onClose={() => setCreating(false)}
          onCreated={afterAction}
        />
      )}
      {historyOpen && <StockHistoryModal month={month} onClose={() => setHistoryOpen(false)} />}
      {inventoriesOpen && <StockInventoriesModal month={month} onClose={() => setInventoriesOpen(false)} />}
      {transfersOpen && <StockTransfersModal
        onClose={() => setTransfersOpen(false)}
        onSaved={load}
        onAddArticle={() => { setTransfersOpen(false); setCreating(true); }}
      />}
    </div>
  );
};

export default StockPage;
