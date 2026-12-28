import React, { useEffect, useMemo, useState } from 'react';
import type { BarCommande, BarStockItem } from '../../types/bar.type';
import { formatCurrency } from '../../utils/data';
import { printThermalText } from '../../utils/thermalPrint';
import { Clipboard, Printer, Save } from 'lucide-react';
import barService, { getBarBusinessModule } from '../../services/bar.service';
import { reservationService } from '../../services/reservation.service';
import { madagascarDate } from '../../lib/timezone';

interface Props {
  commandes: BarCommande[];
  stock: BarStockItem[];
}

const defaultPersonnel = {
  gerante: 'Mme Malala',
  hotesse: '',
  cuisine: '',
  accueil: '',
  securite: '',
};

const defaultManual = { depense: '', bouteille: '', pourboire: '' };

const normalizePersonName = (value: string) =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('fr-FR');

const mergeGratuitDetails = (details: Array<{ name: string; items: string[]; total: number }>) => {
  const merged = new Map<string, { name: string; items: string[]; total: number }>();
  for (const detail of details) {
    const name = detail.name.trim() || 'Nom non renseigné';
    const key = normalizePersonName(name);
    const current = merged.get(key);
    if (!current) {
      merged.set(key, { name, items: [...detail.items], total: detail.total });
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

const getEffectivePayments = (order: BarCommande) => {
  if (order.payments && order.payments.length > 0) {
    return order.payments.filter((payment) =>
      Number(payment.montant) > 0
      && !payment.is_reversed
      && !payment.reversal_of_payment_id
    );
  }
  if (order.statut !== 'Encaissée') return [];
  return [{
    moyen_paiement: order.moyen_paiement || 'ESPECES',
    montant: Number(order.total || 0),
    credit_person: null,
    date_paiement: order.created_at,
  }];
};

export const BarReports: React.FC<Props> = ({ commandes, stock }) => {
  const moduleLabel = getBarBusinessModule() === 'vip' ? 'VIP' : 'Bar';
  // Bar orders returned here are from the active cashier batch. The batch
  // stays open across midnight and resets only when the cashier closes it.
  const commandesDuJour = commandes;
  const [personnel, setPersonnel] = useState(defaultPersonnel);
  const [manual, setManual] = useState(defaultManual);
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
          return orders.filter((order) => order.module === 'BAR').map((order) => ({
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
        console.error('Erreur chargement des consommations Bar de chambre:', error);
        if (active) setRoomChargeDetails([]);
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setPersonnel(defaultPersonnel);
    setManual(defaultManual);
    setSavedReportText('');
    setCopied(false);
    setIsLoadingReport(true);
    setSaveMessage(null);
    void barService.getActiveBarReport()
      .then((saved) => {
        if (!active || !saved || !('personnel' in saved)) return;
        setPersonnel((current) => ({ ...current, ...(saved.personnel || {}) }));
        setManual((current) => ({ ...current, ...(saved.manual || {}) }));
      })
      .catch((error) => console.error('Erreur chargement rapport bar:', error))
      .finally(() => {
        if (active) setIsLoadingReport(false);
      });
    return () => { active = false; };
  }, []);

  const metrics = useMemo(() => {
    const isRoomChargeOrder = (order: BarCommande) =>
      String(order.observation || '').trim().toUpperCase() === 'CHAMBRE'
      || Number(order.hotel_reservation_id) > 0
      || Number(order.room_id) > 0;
    const ordersForDate = commandesDuJour.filter((order) => !isRoomChargeOrder(order));
    const paymentsForDate = commandesDuJour.flatMap((order) => getEffectivePayments(order)
      .map((payment) => ({ order, payment })));
    const gratuitOrderIds = new Set(paymentsForDate
      .filter(({ order, payment }) => {
        const observation = String(order.observation || '').trim().toUpperCase();
        return String(payment.moyen_paiement || '').toUpperCase() === 'GRATUIT'
          || ['GRATUIT', 'POKER', 'POCKER', 'POKER GRATUIT', 'POCKER GRATUIT', 'GRATUIT POCKER'].includes(observation);
      })
      .map(({ order }) => order.id));
    const amountByPayment = (method: string) => paymentsForDate
      .filter(({ order, payment }) => !gratuitOrderIds.has(order.id) && String(payment.moyen_paiement || 'ESPECES').toUpperCase() === method)
      .reduce((sum, { payment }) => sum + Number(payment.montant || 0), 0);
    const creditDetails = paymentsForDate
      .filter(({ order, payment }) => !gratuitOrderIds.has(order.id) && String(payment.moyen_paiement || '').toUpperCase() === 'CREDIT')
      .map(({ order, payment }) => ({
        orderId: order.id,
        person: payment.credit_person?.trim() || 'Nom non renseigné',
        table: order.table,
        date: payment.date_paiement || order.created_at,
        amount: Number(payment.montant || 0),
      }));

    const gratuitDetails = mergeGratuitDetails([...new Map(paymentsForDate
      .filter(({ order }) => gratuitOrderIds.has(order.id))
      .map(({ order }) => [order.id, order])).values()].map((order) => {
      const clientName = order.client?.trim() || 'Client anonyme';
      const obs = order.observation?.trim().toUpperCase();
      const isPoker = obs === 'POCKER' || obs === 'POKER' || obs === 'POCKER GRATUIT' || obs === 'POKER GRATUIT';
      const freePayments = paymentsForDate
        .filter(({ order: paidOrder }) => paidOrder.id === order.id)
        .reduce((sum, { payment }) => sum + Number(payment.montant || 0), 0);
      return {
        name: isPoker ? 'Poker gratuit' : clientName,
        items: (order.items || []).map((item) => `${Number(item.quantite || 0)} × ${item.nom || `Article #${item.product_id}`}`),
        total: freePayments,
      };
    }));

    const unpaidOrders = ordersForDate.filter((order) =>
      !['encaissée', 'annulée'].includes(String(order.statut).trim().toLocaleLowerCase('fr-FR'))
    );
    const unpaidAmount = (order: BarCommande) => {
      const total = Number(order.total) || 0;
      const paid = Number(order.montant_paye)
        || (order.payments || []).reduce((sum, payment) => sum + Number(payment.montant || 0), 0);
      return Math.max(0, Number(order.solde_restant ?? total - paid) || 0);
    };
    const paidOrdersForDate = [...new Map(paymentsForDate.map(({ order }) => [order.id, order])).values()];
    return {
      c1: amountByPayment('ESPECES'),
      mvola: amountByPayment('MVOLA'),
      tpe: amountByPayment('TPE'),
      orangeMoney: amountByPayment('ORANGE_MONEY'),
      gratuit: gratuitDetails.reduce((sum, order) => sum + order.total, 0),
      gratuitDetails,
      creditDetails,
      tableOccupee: new Set(paidOrdersForDate.map((order) => order.table).filter((table) => Number(table) > 0)).size,
      np: unpaidOrders.reduce((sum, order) => sum + unpaidAmount(order), 0),
      credit: amountByPayment('CREDIT'),
      pourboire: manual.pourboire || '0',
      roomChargeDetails,
      roomChargeTotal: roomChargeDetails.reduce((sum, order) => sum + order.total, 0),
      bouteilles: stock.filter((item) => /bouteille/i.test(item.unite || '')).reduce((sum, item) => sum + item.quantite, 0),
    };
  }, [commandesDuJour, stock, roomChargeDetails, manual.pourboire]);

  const saveReport = async () => {
    setIsSaving(true);
    setSaveMessage(null);
    try {
      await barService.saveBarDailyReport({ reportDate: madagascarDate(), personnel, manual, metrics });
      setSavedReportText(buildReportText());
      setCopied(false);
      setSaveMessage('Rapport enregistré dans la base de données.');
    } catch (error) {
      console.error('Erreur enregistrement rapport bar:', error);
      setSaveMessage('Impossible d’enregistrer le rapport.');
    } finally {
      setIsSaving(false);
    }
  };

  const buildReportText = () => [
    'RAPPORT JOURNALIER - LE POINT D\'EXCLAMATION BAR',
    '',
    'PERSONNEL PRESENT',
    `Gerante : ${personnel.gerante || '-'}`,
    `Hotesse : ${personnel.hotesse || '-'}`,
    `Cuisine : ${personnel.cuisine || '-'}`,
    `Accueil : ${personnel.accueil || '-'}`,
    `Securite : ${personnel.securite || '-'}`,
    '',
    'INDICATEURS DE LA CAISSE OUVERTE',
    `C1 : ${formatCurrency(metrics.c1)}`,
    `Mvola : ${formatCurrency(metrics.mvola)}`,
    `TPE : ${formatCurrency(metrics.tpe)}`,
    `Orange Money : ${formatCurrency(metrics.orangeMoney)}`,
    `Gratuit : ${formatCurrency(metrics.gratuit)}`,
    '',
    'DETAIL DES COMMANDES GRATUITES',
    ...((metrics.gratuitDetails && metrics.gratuitDetails.length)
      ? metrics.gratuitDetails.map((order, index) => `${index + 1} - ${order.name}${order.items?.length ? ` : ${order.items.join(', ')}` : ''} : ${formatCurrency(order.total)}`)
      : ['Aucune commande gratuite']),
    `Tables occupees : ${metrics.tableOccupee}`,
    `NP : ${formatCurrency(metrics.np)}`,
    `Credit : ${formatCurrency(metrics.credit)}`,
    '',
    'DETAIL DES CREDITS',
    ...((metrics.creditDetails && metrics.creditDetails.length)
      ? metrics.creditDetails.map((payment) => `${payment.person} : ${formatCurrency(payment.amount)}`)
      : ['Aucun paiement à crédit']),
    '',
    'DETAIL DES COMMANDES BAR À LA CHAMBRE',
    ...(metrics.roomChargeDetails.length
      ? metrics.roomChargeDetails.map((order) => `Commande #${order.orderId} - ${order.name}${order.room ? ` - Chambre ${order.room}` : ''}${order.items.length ? ` - ${order.items.join(', ')}` : ''} : ${formatCurrency(order.total)}`)
      : ['Aucune consommation Bar à la chambre']),
    `Bouteilles : ${manual.bouteille || metrics.bouteilles}`,
    `Depense : ${manual.depense || '0'}`,
    `Pourboire : ${manual.pourboire || '0'}`,
  ].join('\n');

  const copyReport = async () => {
    if (!savedReportText) return;
    await navigator.clipboard.writeText(savedReportText);
    setCopied(true);
  };

  const printReport = () => printThermalText(`Rapport ${moduleLabel}`, buildReportText());
  const updatePersonnel = (key: keyof typeof personnel, value: string) => setPersonnel((current) => ({ ...current, [key]: value }));
  const updateManual = (key: keyof typeof manual, value: string) => setManual((current) => ({ ...current, [key]: value }));
  const statuses: Array<{ label: string; value: BarCommande['statut'] }> = [
    { label: 'En attente', value: 'En attente' },
    { label: 'En cours', value: 'En préparation' },
    { label: 'Prête', value: 'Prête' },
    { label: 'Servie', value: 'Servie' },
    { label: 'Encaissée', value: 'Encaissée' },
  ];

  return (
    <section className="space-y-4">
      <div className="print:hidden">
        <p className="text-[11px] uppercase tracking-[0.2em] text-accent font-semibold">{moduleLabel === 'VIP' ? 'VIP' : 'Bar & Lounge'}</p>
        <h2 className="text-2xl font-bold text-primary">Rapports</h2>
      </div>
      <div className="space-y-5 rounded-xl border border-base bg-surface p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div><h3 className="text-lg font-semibold text-primary">Rapport de caisse ? Le point d?exclamation bar</h3><p className="text-xs text-muted">Encaissements cumul?s depuis la derni?re cl?ture de caisse.</p></div>
        </div>
        <div><h4 className="mb-3 font-semibold text-primary">Personnel présent</h4><div className="grid gap-3 md:grid-cols-2">
          {([['gerante', 'Gérante'], ['hotesse', 'Hôtesses'], ['cuisine', 'Cuisine'], ['accueil', 'Accueil'], ['securite', 'Sécurité']] as const).map(([key, label]) => <label key={key} className="text-xs text-secondary"><span className="mb-1 block font-semibold">{label}</span><input value={personnel[key]} onChange={(event) => updatePersonnel(key, event.target.value)} placeholder="Noms séparés par des virgules" className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent" /></label>)}
        </div></div>
        <div><h4 className="mb-3 font-semibold text-primary">Indicateurs de la caisse ouverte</h4><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {([['C1', metrics.c1], ['Mvola', metrics.mvola], ['TPE', metrics.tpe], ['Orange Money', metrics.orangeMoney], ['Gratuit', metrics.gratuit], ['Pourboire', metrics.pourboire], ['Tables occupées', metrics.tableOccupee], ['NP', metrics.np], ['Crédit', metrics.credit], ['Bouteilles', metrics.bouteilles]] as const).map(([label, value]) => <div key={label} className="rounded-lg border border-base bg-surface-2 p-3"><p className="text-xs text-muted">{label}</p><p className="mt-1 text-lg font-semibold text-accent">{label === 'Pourboire' ? formatCurrency(Number(String(value).replace(/\s/g, '').replace(',', '.')) || 0) : typeof value === 'number' && label !== 'Tables occupées' && label !== 'Bouteilles' ? formatCurrency(value) : value}</p></div>)}
          {([['Dépense', 'depense'], ['Bouteille vendue', 'bouteille'], ['Pourboire', 'pourboire']] as const).map(([label, key]) => <label key={key} className="text-xs text-secondary"><span className="mb-1 block font-semibold">{label}</span><input value={manual[key]} onChange={(event) => updateManual(key, event.target.value)} placeholder="Montant ou détail" className="w-full rounded-lg border border-base bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent" /></label>)}
        </div></div>
        <div className="rounded-lg border border-base bg-surface-2 p-4">
          <h4 className="mb-3 font-semibold text-primary">Détail des commandes gratuites</h4>
          {metrics.gratuitDetails && metrics.gratuitDetails.length > 0 ? <div className="space-y-2">{metrics.gratuitDetails.map((order, index) => <div key={`${order.name}-${index}`} className="flex items-start justify-between gap-3 border-b border-base/60 pb-2 text-sm"><div><span className="font-medium text-secondary">{order.name}</span>{order.items?.length > 0 && <p className="text-xs text-muted">{order.items.join(', ')}</p>}</div><strong className="text-accent">{formatCurrency(order.total)}</strong></div>)}</div> : <p className="text-sm text-muted">Aucune commande gratuite.</p>}
        </div>
        <div className="rounded-lg border border-base bg-surface-2 p-4">
          <h4 className="mb-3 font-semibold text-primary">Détail des paiements à crédit</h4>
          {metrics.creditDetails.length > 0 ? <div className="space-y-2">{metrics.creditDetails.map((payment, index) => <div key={`${payment.orderId}-${index}`} className="flex items-center justify-between gap-2 border-b border-base/60 pb-2 text-sm"><span className="text-secondary">{payment.person}</span><strong className="text-accent">{formatCurrency(payment.amount)}</strong></div>)}</div> : <p className="text-sm text-muted">Aucun paiement à crédit.</p>}
        </div>
        <div className="rounded-lg border border-base bg-surface-2 p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h4 className="font-semibold text-primary">Détail des commandes {moduleLabel} à la chambre</h4>
            <strong className="text-accent">{formatCurrency(metrics.roomChargeTotal)}</strong>
          </div>
          {metrics.roomChargeDetails.length > 0 ? <div className="space-y-2">{metrics.roomChargeDetails.map((order) => <div key={order.orderId} className="border-b border-base/60 pb-2 text-sm"><p className="font-medium text-secondary">Commande #{order.orderId} · {order.name}{order.room ? ` · Chambre ${order.room}` : ''}</p>{order.items.length > 0 && <p className="text-xs text-muted">{order.items.join(', ')}</p>}<strong className="text-accent">{formatCurrency(order.total)}</strong></div>)}</div> : <p className="text-sm text-muted">Aucune consommation Bar à la chambre.</p>}
        </div>
        {saveMessage && <p className={`text-sm ${saveMessage.startsWith('Rapport') ? 'text-emerald-400' : 'text-red-400'}`}>{saveMessage}</p>}
        <div className="flex justify-end gap-2 print:hidden"><button type="button" onClick={() => void saveReport()} disabled={isSaving || isLoadingReport} className="action secondary"><Save size={15} /> {isSaving ? 'Enregistrement...' : 'Enregistrer le rapport'}</button><button type="button" onClick={printReport} className="action"><Printer size={15} /> Imprimer</button></div>
        {savedReportText && <div className="space-y-2 print:hidden"><div className="flex items-center justify-between gap-2"><h4 className="font-semibold text-primary">Rapport texte copiable</h4><button type="button" className="action secondary" onClick={() => void copyReport()}><Clipboard size={15} /> {copied ? 'Copié' : 'Copier'}</button></div><textarea readOnly value={savedReportText} aria-label="Rapport Bar généré" className="min-h-[420px] w-full resize-y rounded-xl border border-base bg-surface-2 p-4 text-sm leading-6 text-primary outline-none" /></div>}
      </div>
    </section>
  );
};
