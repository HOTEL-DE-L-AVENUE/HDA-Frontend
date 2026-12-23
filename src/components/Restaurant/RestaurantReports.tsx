import React, { useEffect, useMemo, useState } from 'react';
import { Clipboard, Printer, Save } from 'lucide-react';
import { formatCurrency } from '../../utils/data';
import { printThermalText } from '../../utils/thermalPrint';
import * as restaurantService from '../../services/restaurantService';
import { reservationService } from '../../services/reservation.service';
import { madagascarDate } from '../../lib/timezone';
import type { Order } from './types';

type ReportStock = { quantite: number; unite?: string };

type Props = { orders: Order[]; stock: ReportStock[] };

const personnelFields = [['gerante', 'Gérante'], ['hotesse', 'Hôtesses'], ['cuisine', 'Cuisine'], ['accueil', 'Accueil'], ['securite', 'Sécurité']] as const;

const normalizePersonName = (value: string) =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('fr-FR');

const mergeGratuitDetails = <T extends { name: string; items: string[]; total: number }>(details: T[]) => {
  const merged = new Map<string, T>();
  for (const detail of details) {
    const name = detail.name.trim() || 'Nom non renseigné';
    const key = normalizePersonName(name);
    const current = merged.get(key);
    if (!current) {
      merged.set(key, { ...detail, name, items: [...detail.items] });
      continue;
    }
    const quantities = new Map<string, number>();
    for (const item of [...current.items, ...detail.items]) {
      const match = item.match(/^(\d+(?:[.,]\d+)?)\s*[x×]\s*(.+)$/i);
      if (!match) {
        quantities.set(item, (quantities.get(item) || 0) + 1);
        continue;
      }
      const quantity = Number(match[1].replace(',', '.')) || 1;
      const article = match[2].trim();
      quantities.set(article, (quantities.get(article) || 0) + quantity);
    }
    current.items = [...quantities.entries()].map(([article, quantity]) =>
      `${Number.isInteger(quantity) ? quantity : quantity.toFixed(1)} × ${article}`
    );
    current.total += detail.total;
  }
  return [...merged.values()];
};

export const RestaurantReports: React.FC<Props> = ({ orders, stock }) => {
  const [personnel, setPersonnel] = useState({ gerante: 'Mme Malala', hotesse: '', cuisine: '', accueil: '', securite: '' });
  const [manual, setManual] = useState({ depense: '', bouteille: '', pourboire: '' });
  const [isSaving, setIsSaving] = useState(false);
  const [isLoadingReport, setIsLoadingReport] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [savedReportText, setSavedReportText] = useState('');
  const [copied, setCopied] = useState(false);
  const [roomChargeDetails, setRoomChargeDetails] = useState<Array<{ orderId: number; name: string; room: string; items: string[]; total: number }>>([]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [checkedIn, inProgress] = await Promise.all([
          reservationService.getReservations({ statut: 'CHECKED_IN', limit: 100 }),
          reservationService.getReservations({ statut: 'EN_COURS', limit: 100 }),
        ]);
        const reservations = [...checkedIn, ...inProgress];
        const groups = await Promise.all(reservations.map(async (reservation) => {
          const orders = await reservationService.getReservationRoomOrders(reservation.id);
          return orders.filter((order) => order.module === 'RESTAURANT').map((order) => ({
            orderId: order.id,
            name: [reservation.client?.prenom, reservation.client?.nom].filter(Boolean).join(' ').trim()
              || `${reservation.client_prenom || ''} ${reservation.client_nom || ''}`.trim()
              || 'Client chambre',
            room: reservation.room?.numero || reservation.room_numero || '',
            items: order.items.map((item) => `${item.quantity} × ${item.name}`),
            total: Number(order.total) || 0,
          }));
        }));
        if (active) setRoomChargeDetails(groups.flat());
      } catch (error) {
        console.error('Erreur chargement des consommations Restaurant de chambre:', error);
        if (active) setRoomChargeDetails([]);
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setIsLoadingReport(true);
    setSaveMessage(null);
    void restaurantService.getActiveRestaurantReport()
      .then((saved) => {
        if (!active || !saved) return;
        setPersonnel((current) => ({ ...current, ...(saved.personnel || {}) }));
        setManual((current) => ({ ...current, ...(saved.manual || {}) }));
      })
      .catch((error) => console.error('Erreur chargement rapport restaurant:', error))
      .finally(() => { if (active) setIsLoadingReport(false); });
    return () => { active = false; };
  }, []);

  const metrics = useMemo(() => {
    const isRoomChargeOrder = (order: Order) =>
      String(order.location_type || '').trim().toUpperCase() === 'CHAMBRE'
      || Number(order.hotel_reservation_id) > 0
      || Number(order.room_id) > 0;
    // This list excludes explicitly closed orders, not orders from prior dates.
    const batchOrders = orders.filter((order) =>
      !isRoomChargeOrder(order)
      && order.statut !== 'ANNULEE'
      && String(order.statut).toUpperCase() !== 'CLOTUREE'
      && !Number(order.cloturee)
      && !order.cloture_at
    );
    const paymentHistory = batchOrders.flatMap((order) => (order.payments || []).map((payment) => ({
      ...payment,
      order_id: order.id,
      location_type: order.location_type,
      table_numero: order.table?.numero || order.table_numero || null,
      date_paiement: payment.date_paiement || order.paid_at || order.created_at,
    })));
    const isFreeLocation = (order: Order) => ['GRATUIT', 'POKER GRATUIT', 'POCKER GRATUIT', 'GRATUIT POCKER', 'POKER', 'POCKER'].includes(String(order.location_type || '').trim().toUpperCase());
    const freeLocationOrderIds = new Set(batchOrders.filter(isFreeLocation).map((order) => Number(order.id)));
    const isFreePayment = (payment: typeof paymentHistory[number]) =>
      String(payment.moyen_paiement || '').toUpperCase() === 'GRATUIT' || freeLocationOrderIds.has(Number(payment.order_id));
    const amountByPayment = (method: string) => paymentHistory
      .filter((payment) => String(payment.moyen_paiement || '').toUpperCase() === method && !isFreePayment(payment))
      .reduce((sum, payment) => sum + Number(payment.montant || 0), 0);
    const freeAmount = paymentHistory
      .filter(isFreePayment)
      .reduce((sum, payment) => sum + Number(payment.montant || 0), 0);
    const gratuitDetails = mergeGratuitDetails(batchOrders
      .filter((order) =>
        (isFreeLocation(order) && ['PAYE', 'PAYEE'].includes(order.statut))
        || (order.payments || []).some((payment) => String(payment.moyen_paiement || '').toUpperCase() === 'GRATUIT')
      )
      .map((order) => {
        const location = String(order.location_type || '').trim().toUpperCase();
        const isPoker = ['POKER', 'POCKER', 'POKER GRATUIT', 'POCKER GRATUIT', 'GRATUIT POCKER'].includes(location);
        const clientName = [order.client_prenom, order.client_nom].filter(Boolean).join(' ').trim()
          || order.special_person_name?.trim();
        const totalFromPayments = paymentHistory
          .filter((payment) => Number(payment.order_id) === Number(order.id) && isFreePayment(payment))
          .reduce((sum, payment) => sum + Number(payment.montant || 0), 0);
        return {
          orderId: order.id,
          name: isPoker ? 'Poker gratuit' : clientName || `Commande #${order.id}`,
          table: order.table?.numero || order.table_numero || '',
          items: (order.items || []).map((item) =>
            `${Number(item.quantite || 0)} × ${item.product_nom || item.product?.nom || `Article #${item.product_id}`}`
          ),
          total: totalFromPayments || Number(order.montant_total || 0),
        };
      }));
    const unpaidOrders = batchOrders.filter((order) =>
      !['PAYE', 'PAYEE', 'ANNULEE'].includes(String(order.statut).trim().toUpperCase())
    );
    const unpaidAmount = (order: Order) => {
      const total = Number(order.montant_total) || 0;
      const paid = Number(order.montant_paye)
        || (order.payments || []).reduce((sum, payment) => sum + Number(payment.montant || 0), 0);
      return Math.max(0, Number(order.solde_restant ?? total - paid) || 0);
    };
    const occupiedTableOrders = unpaidOrders.filter((order) => Number(order.table_id) > 0);
    const creditDetails = paymentHistory
      .filter((payment) => !isFreePayment(payment) && String(payment.moyen_paiement || '').toUpperCase() === 'CREDIT' && Number(payment.montant) > 0)
      .map((payment) => ({
        orderId: payment.order_id,
        person: payment.credit_person?.trim() || 'Nom non renseigné',
        table: payment.table_numero,
        date: payment.date_paiement,
        amount: Number(payment.montant || 0),
      }));
    return {
      c1: amountByPayment('ESPECES'),
      mvola: amountByPayment('MVOLA'),
      tpe: amountByPayment('TPE'),
      orangeMoney: amountByPayment('ORANGE_MONEY'),
      gratuit: Math.max(freeAmount, gratuitDetails.reduce((sum, order) => sum + order.total, 0)),
      gratuitDetails,
      tableOccupee: new Set(occupiedTableOrders.map((order) => Number(order.table_id))).size,
      np: unpaidOrders.reduce((sum, order) => sum + unpaidAmount(order), 0),
      credit: amountByPayment('CREDIT'),
      pourboire: manual.pourboire || '0',
      creditDetails,
      roomChargeDetails,
      roomChargeTotal: roomChargeDetails.reduce((sum, order) => sum + order.total, 0),
      bouteilles: stock.filter((item) => /bouteille/i.test(item.unite || '')).reduce((sum, item) => sum + Number(item.quantite || 0), 0),
    };
  }, [orders, stock, roomChargeDetails, manual.pourboire]);

  const buildReportText = () => [
    'RAPPORT JOURNALIER - RESTAURANT',
    '', 'PERSONNEL PRESENT',
    `Gerante : ${personnel.gerante || '-'}`, `Hotesse : ${personnel.hotesse || '-'}`, `Cuisine : ${personnel.cuisine || '-'}`, `Accueil : ${personnel.accueil || '-'}`, `Securite : ${personnel.securite || '-'}`,
    '', 'INDICATEURS DE LA CAISSE OUVERTE',
    `C1 : ${formatCurrency(metrics.c1)}`, `Mvola : ${formatCurrency(metrics.mvola)}`, `TPE : ${formatCurrency(metrics.tpe)}`, `Orange Money : ${formatCurrency(metrics.orangeMoney)}`, `Gratuit : ${formatCurrency(metrics.gratuit)}`, `Tables occupees : ${metrics.tableOccupee}`, `NP : ${formatCurrency(metrics.np)}`, `Credit : ${formatCurrency(metrics.credit)}`,
    '', 'DETAIL DES COMMANDES GRATUITES',
    ...(metrics.gratuitDetails.length
      ? metrics.gratuitDetails.map((order) => `${order.name}${order.table ? ` - ${order.table}` : ''}${order.items.length ? ` - ${order.items.join(', ')}` : ''} : ${formatCurrency(order.total)}`)
      : ['Aucune commande gratuite']),
    '', 'DETAIL DES CREDITS',
    ...(metrics.creditDetails.length
      ? metrics.creditDetails.map((payment) => `${payment.person} : ${formatCurrency(payment.amount)}`)
      : ['Aucun paiement à crédit']),
    '', 'DETAIL DES COMMANDES RESTAURANT À LA CHAMBRE',
    ...(metrics.roomChargeDetails.length
      ? metrics.roomChargeDetails.map((order) => `Commande #${order.orderId} - ${order.name}${order.room ? ` - Chambre ${order.room}` : ''}${order.items.length ? ` - ${order.items.join(', ')}` : ''} : ${formatCurrency(order.total)}`)
      : ['Aucune consommation Restaurant à la chambre']),
    `Bouteilles : ${manual.bouteille || metrics.bouteilles}`, `Depense : ${manual.depense || '0'}`, `Pourboire : ${manual.pourboire || '0'}`,
  ].join('\n');

  const saveReport = async () => {
    setIsSaving(true); setSaveMessage(null);
    try {
      await restaurantService.saveRestaurantDailyReport({ reportDate: madagascarDate(), personnel, manual, metrics });
      setSavedReportText(buildReportText()); setCopied(false); setSaveMessage('Rapport enregistré dans la base de données.');
    } catch (error) { console.error('Erreur enregistrement rapport restaurant:', error); setSaveMessage('Impossible d’enregistrer le rapport.'); }
    finally { setIsSaving(false); }
  };

  const updatePersonnel = (key: keyof typeof personnel, value: string) => setPersonnel((current) => ({ ...current, [key]: value }));
  const updateManual = (key: keyof typeof manual, value: string) => setManual((current) => ({ ...current, [key]: value }));

  return (
    <section className="space-y-4">
      <div className="print:hidden"><p className="text-[11px] uppercase tracking-[0.2em] text-accent font-semibold">Restaurant</p><h2 className="text-2xl font-bold text-primary">Rapports</h2></div>
      <div className="space-y-5 rounded-xl border border-base bg-surface p-5">
        <div><h4 className="mb-3 font-semibold text-primary">Personnel présent</h4><div className="grid gap-3 md:grid-cols-2">{personnelFields.map(([key, label]) => <label key={key} className="text-xs text-secondary"><span className="mb-1 block font-semibold">{label}</span><input value={personnel[key]} onChange={(event) => updatePersonnel(key, event.target.value)} placeholder="Noms séparés par des virgules" className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent" /></label>)}</div></div>
        <div><h4 className="mb-3 font-semibold text-primary">Indicateurs de la caisse ouverte</h4><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{([['C1', metrics.c1], ['Mvola', metrics.mvola], ['TPE', metrics.tpe], ['Orange Money', metrics.orangeMoney], ['Gratuit', metrics.gratuit], ['Pourboire', metrics.pourboire], ['Tables occupées', metrics.tableOccupee], ['NP', metrics.np], ['Crédit', metrics.credit], ['Bouteilles', metrics.bouteilles]] as const).map(([label, value]) => <div key={label} className="rounded-lg border border-base bg-surface-2 p-3"><p className="text-xs text-muted">{label}</p><p className="mt-1 text-lg font-semibold text-accent">{label === 'Pourboire' ? formatCurrency(Number(String(value).replace(/\s/g, '').replace(',', '.')) || 0) : typeof value === 'number' && label !== 'Tables occupées' && label !== 'Bouteilles' ? formatCurrency(value) : value}</p></div>)}{([['Dépense', 'depense'], ['Bouteille vendue', 'bouteille'], ['Pourboire', 'pourboire']] as const).map(([label, key]) => <label key={key} className="text-xs text-secondary"><span className="mb-1 block font-semibold">{label}</span><input value={manual[key]} onChange={(event) => updateManual(key, event.target.value)} placeholder="Montant ou détail" className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent" /></label>)}</div></div>
        <div className="rounded-lg border border-base bg-surface-2 p-4">
          <h4 className="mb-3 font-semibold text-primary">Détail des commandes gratuites</h4>
          {metrics.gratuitDetails.length > 0 ? <div className="space-y-2">{metrics.gratuitDetails.map((order, index) => <div key={`${order.name}-${index}`} className="flex flex-col gap-1 border-b border-base/60 pb-2 text-sm sm:flex-row sm:items-start sm:justify-between"><div><p className="font-medium text-secondary">{order.name}{order.table ? ` · ${order.table}` : ''}</p>{order.items.length > 0 && <p className="text-xs text-muted">{order.items.join(', ')}</p>}</div><strong className="text-accent">{formatCurrency(order.total)}</strong></div>)}</div> : <p className="text-sm text-muted">Aucune commande gratuite.</p>}
        </div>
        <div className="rounded-lg border border-base bg-surface-2 p-4">
          <h4 className="mb-3 font-semibold text-primary">Détail des paiements à crédit</h4>
          {metrics.creditDetails.length > 0 ? <div className="space-y-2">{metrics.creditDetails.map((payment, index) => <div key={`${payment.orderId}-${index}`} className="flex items-center justify-between gap-2 border-b border-base/60 pb-2 text-sm"><span className="text-secondary">{payment.person}</span><strong className="text-accent">{formatCurrency(payment.amount)}</strong></div>)}</div> : <p className="text-sm text-muted">Aucun paiement à crédit.</p>}
        </div>
        <div className="rounded-lg border border-base bg-surface-2 p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h4 className="font-semibold text-primary">Détail des commandes Restaurant à la chambre</h4>
            <strong className="text-accent">{formatCurrency(metrics.roomChargeTotal)}</strong>
          </div>
          {metrics.roomChargeDetails.length > 0 ? <div className="space-y-2">{metrics.roomChargeDetails.map((order) => <div key={order.orderId} className="border-b border-base/60 pb-2 text-sm"><p className="font-medium text-secondary">Commande #{order.orderId} · {order.name}{order.room ? ` · Chambre ${order.room}` : ''}</p>{order.items.length > 0 && <p className="text-xs text-muted">{order.items.join(', ')}</p>}<strong className="text-accent">{formatCurrency(order.total)}</strong></div>)}</div> : <p className="text-sm text-muted">Aucune consommation Restaurant à la chambre.</p>}
        </div>
                {saveMessage && <p className={`text-sm ${saveMessage.startsWith('Rapport') ? 'text-emerald-400' : 'text-red-400'}`}>{saveMessage}</p>}
        <div className="flex flex-col gap-3 border-t border-base pt-4 print:hidden sm:flex-row sm:items-center sm:justify-between"><div><p className="text-sm font-semibold text-primary">Actions du rapport</p><p className="text-xs text-muted">Enregistrez vos modifications ou préparez une version papier.</p></div><div className="flex flex-col gap-2 sm:flex-row"><button type="button" onClick={() => void saveReport()} disabled={isSaving || isLoadingReport} aria-label="Enregistrer le rapport Restaurant" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-black shadow-lg shadow-accent/20 transition-all hover:-translate-y-0.5 hover:shadow-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0"><Save size={17} aria-hidden="true" /> {isSaving ? 'Enregistrement en cours…' : 'Enregistrer le rapport'}</button><button type="button" onClick={() => printThermalText('Rapport Restaurant', buildReportText())}  aria-label="Imprimer le rapport Restaurant" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-base bg-surface-2 px-4 py-2.5 text-sm font-semibold text-primary transition-all hover:-translate-y-0.5 hover:border-accent hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface"><Printer size={17} aria-hidden="true" /> Imprimer le rapport</button></div></div>
        {savedReportText && <div className="space-y-2 print:hidden"><div className="flex items-center justify-between gap-2"><h4 className="font-semibold text-primary">Rapport texte copiable</h4><button type="button" className="action secondary" onClick={() => void navigator.clipboard.writeText(savedReportText).then(() => setCopied(true))}><Clipboard size={15} /> {copied ? 'Copié' : 'Copier'}</button></div><textarea readOnly value={savedReportText} aria-label="Rapport Restaurant généré" className="min-h-[420px] w-full resize-y rounded-xl border border-base bg-surface-2 p-4 text-sm leading-6 text-primary outline-none" /></div>}
      </div>
    </section>
  );
};
