import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, ClipboardList, Coins, Download, FileText, History, Printer, Shield, WalletCards } from 'lucide-react';
import { PlayersSheet } from '../components/Casino/sheets/PlayersSheet';
import { PlayerSetupSheet } from '../components/Casino/sheets/PlayerSetupSheet';
import { ChipsSheet } from '../components/Casino/sheets/ChipsSheet';
import { FinalCalculationSheet } from '../components/Casino/sheets/FinalCalculationSheet';
import { IdentityVerificationsManagement } from '../components/Casino/sheets/IdentityVerificationsManagement';
import { DailyReportSheet } from '../components/Casino/sheets/DailyReportSheet';
import { FinalResultsSheet, defaultFinalResultsRange, type FinalResultsRange } from '../components/Casino/sheets/FinalResultsSheet';
import { CHIP_VALUES, CasinoView, ChipLine, PlayerLine, RackCheck, casinoBorder, casinoCurrency, createPlayerLine, parseCasinoAmount } from '../components/Casino/sheets/types';
import { casinoPlayersApi, CasinoRegisteredPlayer, playerSheetApi, identityVerificationApi, tablesJeuApi } from '../services/casinoTablesJeu.service';
import type { TableJeu } from '../types/casinoTablesJeu.types';
import AuthService from '../services/authService';
import { isAdmin } from '../utils/permissions';
import { useHDA } from '../context/HDAContext';
import { onRealtimeChange, publishRealtimeChange } from '../services/realtime.service';
import { BarCommandeView } from '../components/Bar/BarCommande';
import barService from '../services/bar.service';
import * as restaurantService from '../services/restaurantService';
import type { BarCommande, BarProduct, BarPaymentAllocation, BarPaymentMethod } from '../types/bar.type';

const getCurrentTime = () => {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
};

const createInitialPlayers = (): PlayerLine[] => [];
const DEFAULT_TABLE_NUMBERS = Array.from({ length: 10 }, (_, index) => String(index + 1));
const createInitialRackChecks = (): RackCheck[] => [{ id: Date.now(), date: new Date().toISOString().slice(0, 10), time: getCurrentTime(), type: 'Cash check', expected: 0, actual: '', missing: '', verified: false, variance: '' }];
const LAST_CASINO_TABLE_KEY = 'hda-casino-last-table';

const setFirstPlayerTimeIfMissing = (players: PlayerLine[]) => {
  if (!players.length) return players;
  const firstPlayer = players[0];
  if (firstPlayer.time.trim() && firstPlayer.departure.trim()) return players;
  const currentTime = getCurrentTime();
  return players.map((player, index) => index === 0 ? {
    ...player,
    time: player.time.trim() || currentTime,
    departure: player.departure.trim() || currentTime,
  } : player);
};

export const CasinoPage: React.FC = () => {
  const { addNotification } = useHDA();
  const currentUser = AuthService.getCurrentUser();
  const userRole = currentUser?.role?.toLowerCase() || '';
  const userIsAdmin = isAdmin(currentUser);
  const canManageCasino = userIsAdmin || ['croupier', 'manager', 'caisse', 'caissier'].includes(userRole);
  // Le croupier dispose des mêmes actions opérationnelles que les responsables de table.
  const canViewFinalResults = userIsAdmin || ['manager', 'caisse', 'caissier', 'croupier'].includes(userRole);
  const [finalResultsRange, setFinalResultsRange] = useState<FinalResultsRange>(defaultFinalResultsRange);
  const [sheetSaveCount, setSheetSaveCount] = useState(0);
  const [view, setView] = useState<CasinoView>('table');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [table, setTable] = useState(() => window.localStorage.getItem(LAST_CASINO_TABLE_KEY) || '');
  const [gameTables, setGameTables] = useState<TableJeu[]>([]);
  const [tablesLoading, setTablesLoading] = useState(true);
  const [tablesError, setTablesError] = useState<string | null>(null);
  const [players, setPlayers] = useState<PlayerLine[]>(createInitialPlayers);
  const playersRef = useRef<PlayerLine[]>(players);
  // Dernière version enregistrée des fiches joueurs : le calcul final ne
  // reflète les modifications qu'après l'enregistrement de la fiche joueur.
  const [savedPlayers, setSavedPlayers] = useState<PlayerLine[]>(players);
  const resultPaymentOverridesRef = useRef<Record<string, string>>({});
  const [restaurantPayments, setRestaurantPayments] = useState({ especes: false, tpe: false });
  const [cashingPaymentMethod, setCashingPaymentMethod] = useState('');
  const [endGameTime, setEndGameTime] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [chips, setChips] = useState<ChipLine[]>(() => CHIP_VALUES.map((value) => ({ value, previous: '', opening: '', closing: '', withdrawn: '' })));
  const [rackChecks, setRackChecks] = useState<RackCheck[]>(createInitialRackChecks);
  const rackChecksRef = useRef<RackCheck[]>(rackChecks);
  const [finalsByPlayer, setFinalsByPlayer] = useState<Record<string, Record<string, string>>>({});
  const finalsByPlayerRef = useRef<Record<string, Record<string, string>>>({});
  const [isGameFinished, setIsGameFinished] = useState(false);
  const [gameFinishedAt, setGameFinishedAt] = useState('');
  const [isFinishingGame, setIsFinishingGame] = useState(false);
  const [selectedFinalPlayerId, setSelectedFinalPlayerId] = useState(players[0]?.ficheId ?? players[0]?.id ?? 0);
  const [showIdentityVerifications, setShowIdentityVerifications] = useState(true);
  const [identityVerifications, setIdentityVerifications] = useState<Record<number, { id?: number; full_name: string; id_type: string; id_number: string; issue_date: string; transaction_type: string; amount: number; verified_at: string }>>({});
  const [registeredPlayers, setRegisteredPlayers] = useState<CasinoRegisteredPlayer[]>([]);
  const [calculationRevision, setCalculationRevision] = useState(0);
  const sheetLoadKeyRef = useRef('');
  const sheetLoadedRef = useRef(false);
  const lastHourlyReportAlertRef = useRef('');
  const [casinoOrders, setCasinoOrders] = useState<BarCommande[]>([]);
  const [casinoBarProducts, setCasinoBarProducts] = useState<BarProduct[]>([]);
  const [casinoBarStock, setCasinoBarStock] = useState<Record<number, { quantite: number; unite: string }>>({});
  const [casinoOrderHistory, setCasinoOrderHistory] = useState<BarCommande[]>([]);

  useEffect(() => {
    if (!table) return undefined;

    const checkHourlyReportReminder = () => {
      const now = new Date();
      if (now.getMinutes() !== 0) return;
      const alertKey = `${date}|${table}|${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}`;
      if (lastHourlyReportAlertRef.current === alertKey) return;
      lastHourlyReportAlertRef.current = alertKey;
      addNotification(
        'warning',
        `Rappel horaire : envoyez le rapport de la table ${table} pour la fiche du ${date}.`,
        'Casino',
        '/casino?view=report',
      );
    };

    checkHourlyReportReminder();
    const interval = window.setInterval(checkHourlyReportReminder, 30 * 1000);
    return () => window.clearInterval(interval);
  }, [addNotification, date, table]);

  useEffect(() => {
    let active = true;
    const loadGameTables = () => tablesJeuApi.list().then((rows) => {
      if (!active) return;
      const allTables = [...rows].sort((first, second) =>
        first.numero.localeCompare(second.numero, undefined, { numeric: true, sensitivity: 'base' })
      );
      setGameTables(allTables);
    }).catch(() => {
      if (active) setTablesError('Impossible de charger les tables de jeu.');
    }).finally(() => {
      if (active) setTablesLoading(false);
    });
    void loadGameTables();
    const fallbackTimer = window.setInterval(() => void loadGameTables(), 30_000);
    const unsubscribeRealtime = onRealtimeChange(({ module }) => {
      if (module === 'casino' || module === 'global') void loadGameTables();
    });
    return () => {
      active = false;
      window.clearInterval(fallbackTimer);
      unsubscribeRealtime();
    };
  }, []);

  useEffect(() => {
    if (table) window.localStorage.setItem(LAST_CASINO_TABLE_KEY, table);
  }, [table]);

  const loadCasinoOrders = async () => {
    const statusLabels: Record<string, BarCommande['statut']> = {
      EN_ATTENTE: 'En attente',
      EN_PREPARATION: 'En préparation',
      PRETE: 'Prête',
      SERVIE: 'Servie',
      ENCAISSEE: 'Encaissée',
      ANNULEE: 'Annulée',
    };
    try {
      const [orders, restaurantResponse] = await Promise.all([
        barService.getBarOrders(),
        restaurantService.getOrders({ source_module: 'RESTAURANT' }),
      ]);
      const barOrders = (Array.isArray(orders) ? orders : []).map((order: any) => ({
        id: Number(order.id),
        client: order.client || '',
        table: Number(order.table || 0),
        nombre_personnes: Number(order.nombre_personnes || 1),
        moyen_paiement: order.moyen_paiement,
        observation: order.observation,
        statut: statusLabels[String(order.statut).toUpperCase()] || 'En attente',
        total: Number(order.total || 0),
        montant_paye: Number(order.montant_paye || 0),
        solde_restant: Number(order.solde_restant ?? order.total ?? 0),
        payments: order.payments || [],
        items: (order.items || []).map((item: any) => ({
          id: item.id,
          product_id: item.product_id,
          source_module: item.source_module,
          nom: item.nom,
          quantite: Number(item.quantite || 0),
          prix: Number(item.prix ?? item.prix_unitaire ?? 0),
          unite_consommation: item.unite_consommation,
          statut_traitement: item.statut_traitement,
          ready_at: item.ready_at,
          served_at: item.served_at,
        })),
        created_at: order.created_at,
        created_by: order.created_by,
        creator_nom: order.creator_nom,
        creator_prenom: order.creator_prenom,
      }));

      const restaurantRows = restaurantResponse?.success && Array.isArray(restaurantResponse.data)
        ? restaurantResponse.data
        : [];
      const restaurantCasinoOrders = restaurantRows
        .filter((order: any) => String(order.location_type || '').trim().toUpperCase().startsWith('CASINO'))
        .filter((order: any) => !['ANNULEE', 'PAYE', 'PAYEE', 'CLOTUREE'].includes(String(order.statut).trim().toUpperCase()))
        .map((order: any): BarCommande => ({
          id: Number(order.id) * -1,
          client: order.special_person_name || [order.client_prenom, order.client_nom].filter(Boolean).join(' ') || 'Client anonyme',
          table: 0,
          nombre_personnes: Number(order.nombre_personnes || 1),
          moyen_paiement: (order.moyen_paiement || order.moyen_paiement_prevu || 'ESPECES') as BarPaymentMethod,
          observation: order.location_type,
          statut: String(order.statut).toUpperCase() === 'EN_COURS'
            ? 'En préparation'
            : String(order.statut).toUpperCase() === 'PRETE'
              ? 'Prête'
              : String(order.statut).toUpperCase() === 'SERVIE'
                ? 'Servie'
                : 'En attente',
          total: Number(order.montant_total || 0),
          montant_paye: Number(order.montant_paye || 0),
          solde_restant: Number(order.solde_restant ?? order.montant_total ?? 0),
          created_at: order.created_at,
          created_by: order.created_by,
          creator_nom: order.creator_nom,
          creator_prenom: order.creator_prenom,
          items: (order.items || []).map((item: any) => ({
            id: item.id,
            product_id: item.product_id,
            restaurant_product_id: item.product_id,
            source_module: 'RESTAURANT',
            nom: item.product_nom || item.product?.nom || `Article #${item.product_id}`,
            quantite: Number(item.quantite || 0),
            prix: Number(item.prix_unitaire || item.prix || 0),
          })),
        }));

      setCasinoOrders([
        ...barOrders.filter((order) => String(order.observation || '').trim().toUpperCase().startsWith('CASINO')),
        ...restaurantCasinoOrders,
      ]);
    } catch (error) {
      console.error('Impossible de charger les commandes du Casino:', error);
    }
  };

  const deleteCasinoHistoryOrder = async (order: BarCommande) => {
    if (!canManageCasino) return;
    if (!window.confirm(`Supprimer définitivement la commande historique #${Math.abs(order.id)} ?`)) return;
    try {
      if (order.id < 0) {
        await restaurantService.deleteOrder(Math.abs(order.id));
      } else {
        await barService.deleteBarOrder(order.id);
      }
      setCasinoOrderHistory((current) => current.filter((entry) => entry.id !== order.id));
      await Promise.all([loadCasinoOrders(), loadCasinoOrderHistory()]);
    } catch (error: any) {
      console.error('Impossible de supprimer la commande Casino:', error);
    }
  };

  const loadCasinoOrderHistory = async () => {
    const statusLabels: Record<string, BarCommande['statut']> = {
      EN_ATTENTE: 'En attente',
      EN_PREPARATION: 'En préparation',
      PRETE: 'Prête',
      SERVIE: 'Servie',
      ENCAISSEE: 'Encaissée',
      CLOTUREE: 'Encaissée',
      ANNULEE: 'Annulée',
    };
    try {
      const [history, restaurantResponse] = await Promise.all([
        barService.getBarHistory(true),
        restaurantService.getOrders({ source_module: 'RESTAURANT' }),
      ]);
      const barHistory = (Array.isArray(history) ? history : []).map((order: any) => ({
        id: Number(order.id),
        client: order.client || '',
        table: Number(order.table || 0),
        nombre_personnes: Number(order.nombre_personnes || 1),
        moyen_paiement: order.moyen_paiement,
        observation: order.observation,
        statut: statusLabels[String(order.statut).toUpperCase()] || 'Encaissée',
        total: Number(order.total || 0),
        montant_paye: Number(order.montant_paye || 0),
        solde_restant: Number(order.solde_restant ?? 0),
        created_at: order.created_at,
        paid_at: order.paid_at,
        cloture_at: order.cloture_at,
        creator_nom: order.creator_nom,
        creator_prenom: order.creator_prenom,
        items: (order.items || []).map((item: any) => ({
          id: item.id,
          product_id: item.product_id,
          source_module: item.source_module,
          nom: item.nom || item.product_nom,
          quantite: Number(item.quantite || 0),
          prix: Number(item.prix ?? item.prix_unitaire ?? 0),
        })),
      }));

      const restaurantRows = restaurantResponse?.success && Array.isArray(restaurantResponse.data)
        ? restaurantResponse.data
        : [];
      const restaurantHistory = restaurantRows
        .filter((order: any) => String(order.location_type || '').trim().toUpperCase().startsWith('CASINO'))
        .filter((order: any) => ['PAYE', 'PAYEE', 'CLOTUREE', 'ANNULEE'].includes(String(order.statut).trim().toUpperCase()))
        .map((order: any): BarCommande => ({
          id: -Number(order.id),
          client: order.special_person_name || [order.client_prenom, order.client_nom].filter(Boolean).join(' ') || 'Client anonyme',
          table: 0,
          moyen_paiement: (order.moyen_paiement || order.moyen_paiement_prevu || 'ESPECES') as BarPaymentMethod,
          observation: order.location_type,
          statut: String(order.statut).toUpperCase() === 'ANNULEE' ? 'Annulée' : 'Encaissée',
          total: Number(order.montant_total || 0),
          montant_paye: Number(order.montant_paye || 0),
          solde_restant: Number(order.solde_restant ?? 0),
          created_at: order.created_at,
          paid_at: order.paid_at,
          cloture_at: order.cloture_at,
          items: (order.items || []).map((item: any) => ({
            id: item.id,
            product_id: item.product_id,
            restaurant_product_id: item.product_id,
            source_module: 'RESTAURANT',
            nom: item.product_nom || item.product?.nom || `Article #${item.product_id}`,
            quantite: Number(item.quantite || 0),
            prix: Number(item.prix_unitaire || item.prix || 0),
          })),
        }));

      setCasinoOrderHistory([...barHistory, ...restaurantHistory]);
    } catch (error) {
      console.error('Impossible de charger l’historique des commandes du Casino:', error);
    }
  };

  useEffect(() => {
    let active = true;
    const loadCasinoCommandData = async () => {
      try {
        const [barProducts, restaurantProducts, barStock] = await Promise.all([
          barService.getBarProducts(),
          restaurantService.getProducts({ actif: true }),
          barService.getBarStock(),
        ]);
        if (!active) return;
        const barRows = Array.isArray(barProducts)
          ? barProducts
          : ((barProducts as any)?.data?.length ? (barProducts as any).data : []);
        const stockRows = Array.isArray(barStock)
          ? barStock
          : ((barStock as any)?.data?.length ? (barStock as any).data : []);
        setCasinoBarStock(Object.fromEntries(stockRows.map((item: any) => [
          Number(item.product_id),
          { quantite: Number(item.quantite || 0), unite: item.unite || 'unités' },
        ])));
        const restaurantRows = restaurantProducts?.success && Array.isArray(restaurantProducts.data)
          ? restaurantProducts.data
          : [];
        const restaurantMenu = restaurantRows
          .filter((product: any) => Number(product.actif) === 1)
          .map((product: any): BarProduct => ({
            id: -Number(product.id),
            restaurant_product_id: Number(product.id),
            source_module: 'RESTAURANT',
            nom: product.nom,
            ingredients: '',
            prix: Number(product.prix_vente || 0),
            categorie: product.category_nom || product.category?.nom || 'Restaurant',
            alcool: false,
            quantite: product.quantite_stock == null ? null : Number(product.quantite_stock),
            stock_suivi_recette: product.stock_suivi_recette,
          }));
        setCasinoBarProducts([...barRows, ...restaurantMenu]);
      } catch (error) {
        if (active) console.error('Impossible de charger les articles du Casino:', error);
      }
    };
    void loadCasinoOrders();
    void loadCasinoOrderHistory();
    void loadCasinoCommandData();
    const stockRefreshTimer = window.setInterval(() => {
      if (active) void loadCasinoCommandData();
    }, 30_000);
    const unsubscribeRealtime = onRealtimeChange(({ module }) => {
      if (['bar', 'restaurant', 'casino', 'global'].includes(module)) {
        void loadCasinoOrders();
        void loadCasinoOrderHistory();
        void loadCasinoCommandData();
      }
    });
    return () => {
      active = false;
      window.clearInterval(stockRefreshTimer);
      unsubscribeRealtime();
    };
  }, []);

  const changeGameDate = (value: string) => {
    if (value === date) return;
    sheetLoadedRef.current = false;
    setSaveState('idle');
    const initialPlayers = createInitialPlayers();
    setPlayers(initialPlayers);
    setSavedPlayers(initialPlayers);
    setSelectedFinalPlayerId(0);
    setChips(CHIP_VALUES.map((chipValue) => ({ value: chipValue, previous: '', opening: '', closing: '', withdrawn: '' })));
    setRackChecks(createInitialRackChecks());
    setRestaurantPayments({ especes: false, tpe: false });
    setCashingPaymentMethod('');
    setEndGameTime('');
    setFinalsByPlayer({});
    setIsGameFinished(false);
    setGameFinishedAt('');
    setIdentityVerifications({});
    setDate(value);
  };

  const openingTotal = useMemo(() => chips.reduce((total, line) => total + line.value * (Number(line.opening) || 0), 0), [chips]);
  const closingTotal = useMemo(() => chips.reduce((total, line) => total + line.value * (Number(line.closing) || 0), 0), [chips]);
  const withdrawnTotal = useMemo(() => chips.reduce((total, line) => total + line.value * parseCasinoAmount(line.withdrawn), 0), [chips]);

  const parsePaymentEntries = (value?: string): Array<{ option: string; amount: number }> => {
    try {
      const parsed = JSON.parse(value || '[]');
      if (!Array.isArray(parsed)) return [];
      return parsed.flatMap((entry) => {
        if (typeof entry === 'string') return [{ option: entry, amount: 0 }];
        if (entry && typeof entry.option === 'string') return [{ option: entry.option, amount: Number(entry.amount) || 0 }];
        return [];
      });
    } catch {
      return [];
    }
  };

  const getPlayerPaymentTotal = (player: PlayerLine, option: string): number => {
    const payments = parsePaymentEntries(player.resultPaymentOptions).filter((entry) => entry.option === option);
    return payments.reduce((total, entry) => total + (entry.amount || 0), 0);
  };

  const playerResults = useMemo(() => players
    .filter((player, index, lines) => lines.findIndex((line) => (line.ficheId ?? line.id) === (player.ficheId ?? player.id)) === index)
    .map((player) => {
      const playerId = player.ficheId ?? player.id;
      const playerLines = players.filter((line) => (line.ficheId ?? line.id) === playerId);
      const cavesTotal = playerLines.reduce((total, line) => total + parseCasinoAmount(line.caves) * parseCasinoAmount(line.amount), 0);
      const cashing = parseCasinoAmount(playerLines.find((line) => line.cashing.trim())?.cashing);
      const result = cashing - cavesTotal;
      return {
        name: player.name || `Joueur ${playerId}`,
        result,
        paymentEntries: parsePaymentEntries(player.resultPaymentOptions),
        depositTotal: getPlayerPaymentTotal(player, 'Dépôt'),
        creditTotal: getPlayerPaymentTotal(player, 'Crédit'),
      };
    }), [players]);

  const depositResults = useMemo(() => players
    .filter((player, index, lines) => lines.findIndex((line) => (line.ficheId ?? line.id) === (player.ficheId ?? player.id)) === index)
    .flatMap((player) => {
      const playerId = player.ficheId ?? player.id;
      const playerLines = players.filter((line) => (line.ficheId ?? line.id) === playerId);
      const result = parseCasinoAmount(playerLines.find((line) => line.cashing.trim())?.cashing) - playerLines.reduce((total, line) => total + parseCasinoAmount(line.caves) * parseCasinoAmount(line.amount), 0);
      const total = getPlayerPaymentTotal(player, 'Dépôt');
      return result > 0 && total > 0 ? [`${player.name || `Joueur ${playerId}`} : ${casinoCurrency.format(total)}`] : [];
    })
    .join(' - '), [players]);

  const creditResults = useMemo(() => players
    .filter((player, index, lines) => lines.findIndex((line) => (line.ficheId ?? line.id) === (player.ficheId ?? player.id)) === index)
    .flatMap((player) => {
      const playerId = player.ficheId ?? player.id;
      const playerLines = players.filter((line) => (line.ficheId ?? line.id) === playerId);
      const result = parseCasinoAmount(playerLines.find((line) => line.cashing.trim())?.cashing) - playerLines.reduce((total, line) => total + parseCasinoAmount(line.caves) * parseCasinoAmount(line.amount), 0);
      const total = getPlayerPaymentTotal(player, 'Crédit');
      return result < 0 && total > 0 ? [`${player.name || `Joueur ${playerId}`} : ${casinoCurrency.format(total)}`] : [];
    })
    .join(' - '), [players]);

  useEffect(() => {
    let active = true;
    const sheetKey = `${date}|${table}`;
    sheetLoadKeyRef.current = sheetKey;
    sheetLoadedRef.current = false;
    if (!table) {
      setSaveState('idle');
      sheetLoadedRef.current = true;
      return () => { active = false; };
    }
    setSaveState('idle');
    setIsGameFinished(false);
    setGameFinishedAt('');
    playerSheetApi.get(date, table).then((sheet) => {
      if (!active) return;
      if (sheet) {
        const loadedPlayers = setFirstPlayerTimeIfMissing(sheet.players);
        setPlayers(loadedPlayers);
        setSavedPlayers(loadedPlayers);
        if (loadedPlayers.some((player) => Boolean(player.casinoPlayerId || player.name.trim()))) {
          setView('players');
        }
        setChips(sheet.chips || CHIP_VALUES.map((value) => ({ value, previous: '', opening: '', closing: '', withdrawn: '' })));
        setRackChecks(sheet.rackChecks?.length ? sheet.rackChecks : createInitialRackChecks());
        setRestaurantPayments(sheet.restaurantPayments || { especes: false, tpe: false });
        setCashingPaymentMethod(sheet.cashingPaymentMethod || '');
        setEndGameTime(sheet.endGameTime || '');
        const loadedFinals = sheet.finals || {};
        // Compatibilité avec les signatures précédemment enregistrées dans une fiche joueur.
        const previousSignature = Object.values(loadedFinals).find((entry) => entry?.signature)?.signature;
        const normalizedFinals = previousSignature && !loadedFinals._global
          ? { ...loadedFinals, _global: { signature: previousSignature } }
          : loadedFinals;
        finalsByPlayerRef.current = normalizedFinals;
        setFinalsByPlayer(normalizedFinals);
        const firstLoadedPlayer = loadedPlayers.find((player) => player.ficheId ?? player.id);
        if (firstLoadedPlayer) setSelectedFinalPlayerId(firstLoadedPlayer.ficheId ?? firstLoadedPlayer.id);
        setIsGameFinished(Boolean(sheet.isFinished));
        setGameFinishedAt(sheet.finishedAt || '');
      } else {
        const initialPlayers = createInitialPlayers();
        setPlayers(initialPlayers);
        setSavedPlayers(initialPlayers);
        setChips(CHIP_VALUES.map((value) => ({ value, previous: '', opening: '', closing: '', withdrawn: '' })));
        setRackChecks(createInitialRackChecks());
        setRestaurantPayments({ especes: false, tpe: false });
        setCashingPaymentMethod('');
        setEndGameTime('');
        finalsByPlayerRef.current = {};
        setFinalsByPlayer({});
        setIsGameFinished(false);
        setGameFinishedAt('');
      }
      sheetLoadedRef.current = true;
    }).catch(() => {
      if (active) setSaveState('error');
    });
    return () => {
      active = false;
    };
  }, [date, table]);

  useEffect(() => {
    let active = true;
    casinoPlayersApi.list().then((rows) => {
      if (active) setRegisteredPlayers(Array.isArray(rows) ? rows : []);
    }).catch(() => {
      if (active) setRegisteredPlayers([]);
    });
    return () => { active = false; };
  }, []);

  const registerCasinoPlayer = async (player: { nom: string; prenom: string; surnom: string; whatsapp: string; whatsapp_fiche_consent: boolean; whatsapp_fiche_consent_signature: string; telephone: string; identite_type: string; identite_numero: string; identite_nom_complet: string; identite_date_emission: string; identite_verifiee: boolean; identite_fichiers_urls: string; date_inscription: string; depot: string; credit: string; mode_jeu: 'EN_ATTENTE' | 'EN_JEU' }) => {
    if (!canManageCasino) return;
    const created = await casinoPlayersApi.create({ ...player, depot: parseCasinoAmount(player.depot), credit: parseCasinoAmount(player.credit), statut: 'ACTIF' });
    setRegisteredPlayers((current) => [...current, created]);
  };

  const updateRegisteredCasinoPlayer = async (id: number, player: Partial<CasinoRegisteredPlayer>) => {
    if (!userIsAdmin) return;

    const normalizedPlayer = {
      ...player,
      depot: parseCasinoAmount(player.depot),
      credit: parseCasinoAmount(player.credit),
    };

    const updated = await casinoPlayersApi.update(id, normalizedPlayer);
    const nextDeposit = updated.depot == null ? '' : String(updated.depot);
    const nextCredit = updated.credit == null ? '' : String(updated.credit);
    const nextName = [updated.nom, updated.prenom].filter(Boolean).join(' ');

    setRegisteredPlayers((current) => current.map((registeredPlayer) => registeredPlayer.id === id ? updated : registeredPlayer));
    const nextPlayers = playersRef.current.map((line) =>
      line.casinoPlayerId === id
        ? { ...line, name: nextName, surnom: updated.surnom || '', whatsapp: updated.whatsapp || '', initialDeposit: nextDeposit, initialCredit: nextCredit }
        : line
    );
    setPlayers(nextPlayers);
    await savePlayerSheet(nextPlayers);
  };

  const deleteRegisteredCasinoPlayer = async (player: CasinoRegisteredPlayer) => {
    if (!userIsAdmin) return;
    await casinoPlayersApi.remove(player.id);
    const nextPlayers = players.filter((line) => line.casinoPlayerId !== player.id);
    setRegisteredPlayers((current) => current.filter((registeredPlayer) => registeredPlayer.id !== player.id));
    if (nextPlayers.length !== players.length) {
      setPlayers(nextPlayers);
      await savePlayerSheet(nextPlayers);
    }
  };

  const addRegisteredPlayerToGame = async (player: CasinoRegisteredPlayer, deposit = String(player.depot || ''), credit = String(player.credit || '')) => {
    if (!canManageCasino) return;
    const initialDeposit = parseCasinoAmount(deposit) || parseCasinoAmount(player.depot);
    const initialCredit = parseCasinoAmount(credit) || parseCasinoAmount(player.credit);
    const game = await casinoPlayersApi.play(player.id, { game_date: date, table_name: table, depot: initialDeposit, credit: initialCredit });
    const ficheId = Math.max(0, ...players.map((line) => line.ficheId ?? line.id)) + 1;
    const lineId = Math.max(0, ...players.map((line) => line.id)) + 1;
    const name = [player.nom, player.prenom].filter(Boolean).join(' ');
    const nextPlayers = [...players, { ...createPlayerLine(lineId, ficheId), casinoPlayerId: player.id, casinoPlayerGameId: game.id, time: getCurrentTime(), name, surnom: player.surnom || '', whatsapp: player.whatsapp || '', initialDeposit: String(initialDeposit), initialCredit: String(initialCredit) }];
    setPlayers(nextPlayers);
    await savePlayerSheet(nextPlayers);
  };

  const updatePlayerLine = (id: number, key: keyof PlayerLine, value: string) => {
    setSaveState('idle');
    const shouldRecalculateResultPayments = key === 'caves' || key === 'amount' || key === 'cashing';
    if (shouldRecalculateResultPayments || key === 'payment' || key === 'paymentMethod') {
      setCalculationRevision((revision) => revision + 1);
    }
    const sourceLine = playersRef.current.find((line) => line.id === id);
    const casinoPlayerId = sourceLine?.casinoPlayerId;
    const ficheId = sourceLine?.ficheId ?? sourceLine?.id;
    const isDeposit = key === 'initialDeposit';
    const isCredit = key === 'initialCredit';
    const resetResultPaymentAmounts = (paymentOptions: string) => {
      try {
        const parsed = JSON.parse(paymentOptions || '[]');
        if (!Array.isArray(parsed)) return paymentOptions;
        return JSON.stringify(parsed.map((payment) => (
          payment && typeof payment === 'object' && typeof payment.option === 'string'
            ? { ...payment, amount: 0 }
            : payment
        )));
      } catch {
        return paymentOptions;
      }
    };
    if (key === 'resultPaymentOptions' && value.startsWith('__restore_remove__:')) {
      const restoredPayment = value.slice('__restore_remove__:'.length);
      const nextPlayers = playersRef.current
        .filter((line) => line.id !== id)
        .map((line) => (line.ficheId ?? line.id) === ficheId ? { ...line, resultPaymentOptions: restoredPayment } : line);
      resultPaymentOverridesRef.current[String(ficheId)] = restoredPayment;
      playersRef.current = nextPlayers;
      setPlayers(nextPlayers);
      void savePlayerSheet(nextPlayers);
      return;
    }
    if (key === 'resultPaymentOptions') {
      resultPaymentOverridesRef.current[String(ficheId)] = value;
    }
    const nextPlayers = playersRef.current.map((line) => {
      const sameFiche = (line.ficheId ?? line.id) === ficheId;
      if ((isDeposit || isCredit) && sameFiche) {
        return {
          ...line,
          [key]: value,
          ...(shouldRecalculateResultPayments ? { resultPaymentOptions: resetResultPaymentAmounts(line.resultPaymentOptions) } : {}),
        };
      }
      return key === 'resultPaymentOptions' && sameFiche
        ? { ...line, [key]: value }
        : line.id === id
          ? { ...line, [key]: value, ...(shouldRecalculateResultPayments ? { resultPaymentOptions: resetResultPaymentAmounts(line.resultPaymentOptions) } : {}) }
          : shouldRecalculateResultPayments && sameFiche
            ? { ...line, resultPaymentOptions: resetResultPaymentAmounts(line.resultPaymentOptions) }
            : line;
    });
    playersRef.current = nextPlayers;
    setPlayers(nextPlayers);
    if (!casinoPlayerId || (!isDeposit && !isCredit)) return;
    setRegisteredPlayers((current) => current.map((player) => player.id === casinoPlayerId
      ? {
        ...player,
        ...(isDeposit ? { depot: parseCasinoAmount(value) } : {}),
        ...(isCredit ? { credit: parseCasinoAmount(value) } : {}),
      }
      : player
    ));
  };

  useEffect(() => {
    let active = true;
    if (!table) return () => { active = false; };
    identityVerificationApi.list({ date_from: date, date_to: date }).then((rows) => {
      if (!active) return;
      const map: Record<number, { id?: number; full_name: string; id_type: string; id_number: string; issue_date: string; transaction_type: string; amount: number; verified_at: string }> = {};
      for (const row of rows) {
        map[row.fiche_id] = {
          id: row.id,
          full_name: row.full_name,
          id_type: row.id_type,
          id_number: row.id_number,
          issue_date: row.issue_date,
          transaction_type: row.transaction_type,
          amount: Number(row.amount),
          verified_at: row.verified_at,
        };
      }
      setIdentityVerifications(map);
    }).catch(() => { });
    return () => { active = false; };
  }, [date, table]);

  useEffect(() => {
    playersRef.current = players;
  }, [players]);

  useEffect(() => {
    finalsByPlayerRef.current = finalsByPlayer;
  }, [finalsByPlayer]);

  useEffect(() => {
    rackChecksRef.current = rackChecks;
  }, [rackChecks]);

  const savePlayerSheet = async (playersToSave?: PlayerLine[] | unknown, finalValues?: Record<string, string>): Promise<boolean> => {
    const sheetKey = `${date}|${table}`;
    if (!sheetLoadedRef.current || sheetLoadKeyRef.current !== sheetKey) return false;
    setSaveState('saving');
    try {
      const playersList = Array.isArray(playersToSave) ? playersToSave : playersRef.current;
      const accumulatedTotals: Record<string, number> = {};
      const playersWithAccumulatedCaves = playersList.map((player) => {
        const ficheId = String(player.ficheId ?? player.id);
        const lineTotal = parseCasinoAmount(player.caves) * parseCasinoAmount(player.amount);
        accumulatedTotals[ficheId] = (accumulatedTotals[ficheId] || 0) + lineTotal;
        const resultPaymentOptions = resultPaymentOverridesRef.current[ficheId] ?? player.resultPaymentOptions;
        return { ...player, resultPaymentOptions, total: String(lineTotal), accumulated: String(accumulatedTotals[ficheId]) };
      });
      const currentFinals = finalsByPlayerRef.current;
      // Le dernier résultat final enregistré est aussi copié dans `_global` : c'est
      // la valeur de la fiche (date + table) reprise par le rapport financier.
      const finalsToSave = finalValues
        ? {
            ...currentFinals,
            [String(selectedFinalPlayerId)]: {
              ...(currentFinals[String(selectedFinalPlayerId)] || {}),
              ...finalValues,
            },
            _global: {
              ...(currentFinals._global || {}),
              ...(finalValues.resultatFinalValue !== undefined
                ? {
                    resultatFinal: finalValues.resultatFinal,
                    resultatFinalValue: finalValues.resultatFinalValue,
                    totalEspecesCaisse: finalValues.totalEspecesCaisse,
                    ...(finalValues.totalEspecesCaisseManual !== undefined
                      ? { totalEspecesCaisseManual: finalValues.totalEspecesCaisseManual }
                      : {}),
                  }
                : {}),
            },
          }
        : currentFinals;
      const saved = await playerSheetApi.save({ date, table_name: table, players: playersWithAccumulatedCaves, chips, rackChecks: rackChecksRef.current, restaurantPayments, finals: finalsToSave, endGameTime, cashingPaymentMethod, isFinished: isGameFinished, finishedAt: gameFinishedAt });
      finalsByPlayerRef.current = finalsToSave;
      resultPaymentOverridesRef.current = {};
      setSavedPlayers(playersWithAccumulatedCaves);
      setRegisteredPlayers((current) => current.map((registeredPlayer) => {
        const savedPlayer = playersWithAccumulatedCaves.find((player) => player.casinoPlayerId === registeredPlayer.id);
        return savedPlayer
          ? { ...registeredPlayer, depot: parseCasinoAmount(savedPlayer.initialDeposit), credit: parseCasinoAmount(savedPlayer.initialCredit) }
          : registeredPlayer;
      }));
      setSaveState('saved');
      setSheetSaveCount((count) => count + 1);
      // Les vérifications d'identité sont liées à la fiche, mais leur échec
      // ne doit pas bloquer l'enregistrement principal de la fiche.
      const sheetId = saved.id;
      if (sheetId) {
        const verificationsToSave = Object.entries(identityVerifications)
          .filter(([, v]) => v && (v.full_name || v.id_number))
          .map(([ficheId, v]) => ({
            id: v.id,
            player_sheet_id: sheetId,
            fiche_id: Number(ficheId),
            full_name: v.full_name,
            id_type: v.id_type,
            id_number: v.id_number,
            issue_date: v.issue_date,
            transaction_type: v.transaction_type,
            amount: v.amount,
          }));
        for (const v of verificationsToSave) {
          try {
            if (v.id) {
              await identityVerificationApi.update(v.id, { full_name: v.full_name, id_type: v.id_type, id_number: v.id_number, issue_date: v.issue_date, transaction_type: v.transaction_type as 'ACHAT' | 'APPORT' | 'ECHANGE', amount: v.amount });
            } else {
              await identityVerificationApi.create({ player_sheet_id: v.player_sheet_id, fiche_id: v.fiche_id, full_name: v.full_name, id_type: v.id_type, id_number: v.id_number, issue_date: v.issue_date, transaction_type: v.transaction_type as 'ACHAT' | 'APPORT' | 'ECHANGE', amount: v.amount });
            }
          } catch (verificationError) {
            console.error('Erreur lors de la sauvegarde de la vérification d\'identité :', verificationError);
          }
        }
      }
      return true;
    } catch (error) {
      console.error('Erreur lors de l\'enregistrement de la fiche :', error);
      setSaveState('error');
      return false;
    }
  };

  const saveFinalCalculation = (finalValues?: Record<string, string>) => {
    void savePlayerSheet(undefined, finalValues);
  };

  const updateFinalCalculationValue = (key: string, value: string) => {
    setSaveState('idle');
    const playerKey = String(selectedFinalPlayerId);
    const currentFinals = finalsByPlayerRef.current;
    const nextValues = {
      ...(currentFinals[playerKey] || {}),
      [key]: value,
    };
    const nextFinals = key === 'signature'
      ? { ...currentFinals, _global: { ...(currentFinals._global || {}), signature: value } }
      : key === 'totalEspecesCaisseManual'
        ? {
            ...currentFinals,
            [playerKey]: nextValues,
            _global: { ...(currentFinals._global || {}), totalEspecesCaisseManual: value },
          }
        : { ...currentFinals, [playerKey]: nextValues };
    finalsByPlayerRef.current = nextFinals;
    setFinalsByPlayer(nextFinals);
  };

  const finishGame = async () => {
    if (!canManageCasino || isGameFinished || isFinishingGame) return;
    if (!window.confirm('Terminer ce jeu ? Les joueurs passeront hors jeu, mais toutes les fiches et le calcul final resteront enregistrés.')) return;
    setIsFinishingGame(true);
    const saved = await savePlayerSheet();
    if (!saved) {
      setIsFinishingGame(false);
      return;
    }
    try {
      const result = await playerSheetApi.finish(date, table);
      setIsGameFinished(true);
      setGameFinishedAt(result.finishedAt);
      setRegisteredPlayers((current) => current.map((player) => result.playerIds.includes(player.id) ? { ...player, statut_jeu: 'ARRETE' } : player));
    } catch {
      setSaveState('error');
    } finally {
      setIsFinishingGame(false);
    }
  };

  const removePlayerLines = (lineIds: number[]) => {
    if (!userIsAdmin) return;
    const previousPlayers = playersRef.current;
    const nextPlayers = previousPlayers.filter((line) => !lineIds.includes(line.id));
    playersRef.current = nextPlayers;
    setPlayers(nextPlayers);
    void savePlayerSheet(nextPlayers).then((saved) => {
      if (!saved) {
        playersRef.current = previousPlayers;
        setPlayers(previousPlayers);
      }
    });
  };

  const handleCreateCasinoOrder = async (draft: {
    client: string;
    table: number;
    nombre_personnes: number;
    moyen_paiement: BarPaymentMethod;
    observation?: string;
    items: BarCommande['items'];
  }) => {
    const normalizeCategory = (value: string) =>
      value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    const isDrinkCategory = (item: BarCommande['items'][number]) => {
      const category = normalizeCategory(item.categorie || '');
      const name = normalizeCategory(item.nom || '');
      const drinkCategories = ['boisson', 'beverage', 'boissons', 'spiritueux', 'vin', 'biere', 'bière', 'soft', 'sirop', 'champagne', 'cocktail', 'alcool'];
      const drinkNames = ['coca', 'fanta', 'sprite', 'jus', 'eau', 'biere', 'bière', 'vin', 'whisky', 'vodka', 'cocktail', 'soda'];
      return drinkCategories.some((value) => category.includes(value))
        || drinkNames.some((value) => name.includes(value));
    };

    const normalizedItems = draft.items
      .map((item) => ({
        product_id: Number(item.source_module === 'RESTAURANT'
          ? item.restaurant_product_id ?? item.product_id
          : item.product_id ?? 0),
        source_module: (item.source_module === 'RESTAURANT' ? 'RESTAURANT' : 'BAR') as 'BAR' | 'RESTAURANT',
        nom: String(item.nom || '').trim(),
        quantite: Number(item.quantite) || 1,
        prix: Number(item.prix) || 0,
        prix_unitaire: Number(item.prix) || 0,
        categorie: item.categorie || '',
      }))
      .filter((item) => item.product_id > 0 && item.nom);
    if (!normalizedItems.length) throw new Error('La commande doit contenir au moins un article.');

    const barItems = normalizedItems.filter((item) =>
      item.source_module === 'BAR' || isDrinkCategory(item)
    );
    const restaurantItems = normalizedItems.filter((item) =>
      item.source_module === 'RESTAURANT' && !isDrinkCategory(item)
    );

    if (restaurantItems.length > 0) {
      const restaurantResponse = await restaurantService.createOrder({
        table_id: undefined,
        client_id: undefined,
        location_type: `CASINO - Table ${draft.table || 'T2'}`,
        special_person_name: draft.client?.trim() || undefined,
        moyen_paiement: draft.moyen_paiement,
        items: restaurantItems.map((item) => ({
          product_id: item.product_id,
          source_module: 'RESTAURANT',
          nom: item.nom,
          quantite: item.quantite,
          prix_unitaire: item.prix,
        })),
      });
      if (!restaurantResponse.success) {
        throw new Error(restaurantResponse.message || 'La commande Restaurant du Casino n’a pas pu être créée.');
      }
    }

    if (barItems.length > 0) {
      await barService.createBarOrder({
        client: draft.client,
        table: 0,
        nombre_personnes: Number(draft.nombre_personnes) || 1,
        moyen_paiement: draft.moyen_paiement,
        observation: `CASINO - Table ${draft.table || 'T2'}`,
        items: barItems.map((item) => ({
          product_id: item.product_id,
          source_module: item.source_module,
          nom: item.nom,
          quantite: item.quantite,
          prix: item.prix,
          prix_unitaire: item.prix_unitaire,
        })),
      });
    }
    publishRealtimeChange({ module: 'restaurant', action: 'casino-order-created' });
    publishRealtimeChange({ module: 'bar', action: 'casino-order-created' });
    publishRealtimeChange({ module: 'casino', action: 'casino-order-created' });
    await loadCasinoOrders();
  };

  const handleUpdateCasinoOrder = async (draft: {
    id: number;
    client: string;
    table?: number;
    nombre_personnes: number;
    moyen_paiement: BarPaymentMethod;
    observation?: string;
    items: BarCommande['items'];
  }) => {
    const items = draft.items
      .map((item) => ({
        product_id: Number(item.source_module === 'RESTAURANT'
          ? item.restaurant_product_id ?? item.product_id
          : item.product_id ?? 0),
        source_module: (item.source_module === 'RESTAURANT' ? 'RESTAURANT' : 'BAR') as 'BAR' | 'RESTAURANT',
        nom: String(item.nom || '').trim(),
        quantite: Number(item.quantite) || 1,
        prix: Number(item.prix) || 0,
        prix_unitaire: Number(item.prix) || 0,
      }))
      .filter((item) => item.product_id > 0 && item.nom);
    if (draft.id < 0) {
      await restaurantService.updateOrder(Math.abs(draft.id), {
        table_id: undefined,
        items: items.map((item) => ({
          product_id: item.product_id,
          source_module: 'RESTAURANT',
          nom: item.nom,
          quantite: item.quantite,
          prix_unitaire: item.prix,
        })),
        location_type: draft.observation,
        special_person_name: draft.client,
        moyen_paiement: draft.moyen_paiement,
      });
      await loadCasinoOrders();
      return;
    }
    await barService.updateBarOrder(draft.id, {
      client: draft.client,
      table: draft.table,
      nombre_personnes: Number(draft.nombre_personnes) || 1,
      moyen_paiement: draft.moyen_paiement,
      observation: draft.observation,
      items,
    });
    await loadCasinoOrders();
  };

  const tableOptions = Array.from(new Set([
    ...DEFAULT_TABLE_NUMBERS,
    ...gameTables.map((gameTable) => gameTable.numero),
  ]));
  const hasSelectedTable = Boolean(table);
  const navigation: { id: CasinoView; label: string; help: string; icon: React.ReactNode }[] = [
    { id: 'table', label: '1. Choix de table', help: 'Sélectionner la table à jouer', icon: <ClipboardList size={18} /> },
    { id: 'setup', label: '2. Joueurs', help: 'Informations de début de jeu', icon: <ClipboardList size={18} /> },
    { id: 'players', label: '3. Fiche de jeu', help: 'Caves, paiements et signatures', icon: <ClipboardList size={18} /> },
    { id: 'chips', label: '4. Comptage jetons', help: 'Ouverture / fermeture', icon: <Coins size={18} /> },
    { id: 'orders', label: '5. Commandes', help: 'Articles Bar et Restaurant', icon: <ClipboardList size={18} /> },
    { id: 'history', label: '6. Historique', help: 'Commandes encaissées ou clôturées', icon: <History size={18} /> },
    { id: 'final', label: '7. Calcul final', help: 'Clôture de caisse', icon: <Calculator size={18} /> },
    { id: 'management', label: '8. Vérifications', help: 'Gérer les identités', icon: <Shield size={18} /> },
    { id: 'report', label: '9. Rapport', help: 'Générer le rapport de la table', icon: <FileText size={18} /> },
    ...(canViewFinalResults
      ? [{ id: 'results' as CasinoView, label: '10. Résultats finaux', help: 'Vérifier les montants du rapport financier', icon: <WalletCards size={18} /> }]
      : []),
  ];
  // Sections consultables sans table sélectionnée.
  const viewsWithoutTable: CasinoView[] = ['table', 'history', 'results'];

  return <div className="flex flex-col gap-5 w-full">
    <header className="rounded-3xl p-5 md:p-7 print:hidden" style={{ background: 'linear-gradient(120deg, var(--color-surface) 0%, var(--color-accent-4) 100%)', ...casinoBorder }}>
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-5"><div><p className="text-accent text-xs font-bold uppercase tracking-[.18em]">Poker Night</p><h1 className="text-primary text-3xl font-bold mt-2" style={{ fontFamily: 'Playfair Display, serif' }}>Gestion casino</h1><p className="text-muted text-sm mt-2">Suivi des tables, des joueurs et des fiches de jeu.</p></div><div className="flex gap-2"><button type="button" onClick={() => window.print()} className="action secondary"><Printer size={15} /> Imprimer</button><button type="button" disabled={!hasSelectedTable} onClick={() => setView('report')} className={`action ${hasSelectedTable ? '' : 'secondary cursor-not-allowed'}`}><Download size={15} /> Rapport</button></div></div>
    </header>
    <nav className="grid gap-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 print:hidden">{navigation.map((item) => {
      const isDisabled = !viewsWithoutTable.includes(item.id) && !hasSelectedTable;
      const isActive = view === item.id;
      return (
        <button
          type="button"
          key={item.id}
          aria-current={isActive ? 'page' : undefined}
          disabled={isDisabled}
          onClick={() => setView(item.id)}
          className="casino-nav-button flex gap-3 items-center rounded-2xl p-4 text-left disabled:cursor-not-allowed"
          style={{
            backgroundColor: isActive ? 'var(--color-accent-4)' : isDisabled ? 'var(--color-bg)' : 'var(--color-surface)',
            color: isActive ? 'var(--color-accent-2)' : isDisabled ? 'var(--color-muted)' : undefined,
            ...casinoBorder,
          }}
        >
          {item.icon}
          <span>
            <b className="block text-sm">{item.label}</b>
            <small className={isDisabled ? '' : 'opacity-70'}>{item.help}</small>
          </span>
        </button>
      );
    })}</nav>
    <section aria-label="Fiche de jeu du casino" className="rounded-2xl overflow-hidden" style={{ backgroundColor: 'var(--color-surface)', ...casinoBorder }}>
      <div className="p-4 md:p-5 flex flex-col sm:flex-row gap-3 justify-between print:hidden" style={{ borderBottom: '1px solid var(--color-border)' }}><div className="flex flex-col sm:flex-row gap-3"><label className="field">Table sélectionnée<input value={table || 'Aucune table sélectionnée'} readOnly /></label><label className="field">Date<input type="date" value={date} onChange={(event) => changeGameDate(event.target.value)} /></label></div><div className="flex items-center gap-3"><label className="flex items-center gap-2 text-xs font-semibold cursor-pointer"><input type="checkbox" checked={showIdentityVerifications} onChange={(event) => setShowIdentityVerifications(event.target.checked)} /> Vérifications identité</label>{saveState === 'saving' && <p role="status" className="text-muted text-xs self-end">Enregistrement en cours...</p>}{saveState === 'saved' && <p role="status" className="text-green-400 text-xs self-end">Fiche enregistrée dans la base de données.</p>}{saveState === 'error' && <p role="alert" className="text-red-400 text-xs self-end">Échec de l'enregistrement de la fiche.</p>}</div></div>
      <div className="p-4 md:p-5"><div className="hidden print:block text-center mb-5"><h1>{table}</h1><p>Date : {date}</p></div>
        {view === 'table' && <section className="flex flex-col gap-4"><div><h2 className="text-primary text-xl font-bold">Choix de la table</h2><p className="text-muted text-sm mt-1">Choisissez la table avant de commencer. Chaque table conserve ses propres joueurs et sa propre fiche.</p></div>{tablesError && <p className="text-red-400 text-sm">{tablesError}</p>}{tablesLoading ? <p className="text-muted text-sm">Chargement des tables…</p> : <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">{tableOptions.map((tableNumber) => { const gameTable = gameTables.find((candidate) => candidate.numero === tableNumber); const isSelected = table === tableNumber; return <button key={tableNumber} type="button" aria-pressed={isSelected} onClick={() => { setTable(tableNumber); setView('setup'); }} className="flex min-h-24 flex-col items-center justify-center rounded-xl px-4 py-3 text-center transition-all hover:-translate-y-0.5 hover:border-[var(--color-accent)]" style={{ backgroundColor: isSelected ? 'var(--color-accent)' : 'var(--color-bg)', color: isSelected ? '#000' : undefined, border: isSelected ? '2px solid var(--color-accent)' : '1px solid var(--color-border)', boxShadow: isSelected ? 'var(--shadow-accent)' : 'none' }}><span className="text-base font-bold">Table {tableNumber}</span>{gameTable ? <><span className="mt-1 text-[11px] opacity-75">{gameTable.type_jeu} · {gameTable.nombre_places} places</span><span className="mt-1 text-[11px] font-semibold">{gameTable.statut === 'OUVERTE' ? 'Ouverte' : gameTable.statut === 'FERMEE' ? 'Fermée' : 'Archivée'}</span></> : <span className="mt-1 text-[11px] opacity-75">Disponible</span>}</button>; })}</div>}</section>}
        {view === 'setup' && <PlayerSetupSheet players={players} isAdmin={canManageCasino} canManageGame={canManageCasino} saveState={saveState} registeredPlayers={registeredPlayers} onRegister={registerCasinoPlayer} onUpdateRegisteredPlayer={updateRegisteredCasinoPlayer} onDeleteRegisteredPlayer={deleteRegisteredCasinoPlayer} onPlay={addRegisteredPlayerToGame} onUpdate={updatePlayerLine} onAdd={() => { const firstId = Math.max(0, ...players.map((line) => line.id)) + 1; setPlayers((lines) => [...lines, createPlayerLine(firstId)]); }} onRemove={(ficheId) => removePlayerLines(players.filter((line) => (line.ficheId ?? line.id) === ficheId).map((line) => line.id))} onSave={savePlayerSheet} />}
        {view === 'players' && <PlayersSheet date={date} players={players} registeredPlayers={registeredPlayers} cashingPaymentMethod={cashingPaymentMethod} restaurantPayments={restaurantPayments} saveState={saveState} isAdmin={canManageCasino} canDeletePlayerLine={canManageCasino} onDateChange={changeGameDate} onUpdate={updatePlayerLine} onPaymentChange={(payment, checked) => { setSaveState('idle'); setRestaurantPayments((current) => ({ ...current, [payment]: checked })); }} onCashingPaymentMethodChange={(value) => { setSaveState('idle'); setCashingPaymentMethod(value); }} onSave={savePlayerSheet} onAdd={(ficheId, name = '') => { const firstId = Math.max(0, ...players.map((line) => line.id)) + 1; const newFicheId = ficheId ?? firstId; const newLines = ficheId ? [createPlayerLine(firstId, newFicheId)] : Array.from({ length: 5 }, (_, index) => createPlayerLine(firstId + index, newFicheId)); setPlayers((lines) => [...lines, ...newLines.map((line) => name ? { ...line, name } : line)]); return newFicheId; }} onDuplicate={(source) => { if (!canManageCasino) return; setSaveState('idle'); setPlayers((lines) => { const lineId = Math.max(0, ...lines.map((line) => line.id)) + 1; return [...lines, { ...createPlayerLine(lineId, source.ficheId ?? source.id), name: source.name, time: source.time, caves: source.caves, amount: source.amount, payment: source.payment, paymentMethod: source.paymentMethod }]; }); }} onGoToRegisteredPlayers={() => setView('setup')} onRemove={(id) => { if (!canManageCasino) return; const previousPlayers = players; const nextPlayers = players.filter((line) => line.id !== id); setPlayers(nextPlayers); void savePlayerSheet(nextPlayers).then((saved) => { if (!saved) setPlayers(previousPlayers); }); }} showIdentityVerifications={showIdentityVerifications} identityVerifications={identityVerifications} onIdentityVerified={(ficheId, data, verificationId) => { setIdentityVerifications((current) => ({ ...current, [ficheId]: { id: verificationId ?? current[ficheId]?.id, full_name: data.fullName, id_type: data.idType, id_number: data.idNumber, issue_date: data.issueDate, transaction_type: data.transactionType.toUpperCase(), amount: data.amount, verified_at: data.verifiedAt } })); }} />}
        {view === 'chips' && <ChipsSheet date={date} chips={chips} players={players} rackChecks={rackChecks} endGameTime={endGameTime} openingTotal={openingTotal} closingTotal={closingTotal} saveState={saveState} onUpdate={(value, key, content) => { setSaveState('idle'); setChips((lines) => lines.map((line) => line.value === value ? { ...line, [key]: content } : line)); }} onRackChecksChange={(checks) => { setSaveState('idle'); rackChecksRef.current = checks; setRackChecks(checks); }} onEndGameTimeChange={(value) => { setSaveState('idle'); setEndGameTime(value); }} onSave={savePlayerSheet} />}
        {view === 'orders' && (
          <BarCommandeView
            visible
            commandes={casinoOrders}
            cocktails={casinoBarProducts}
            stockMap={casinoBarStock}
            onCreateCommande={handleCreateCasinoOrder}
            onUpdateCommande={handleUpdateCasinoOrder}
            onDeleteCommande={async (id) => {
              if (id < 0) await restaurantService.deleteOrder(Math.abs(id));
              else await barService.deleteBarOrder(id);
              await loadCasinoOrders();
              await loadCasinoOrderHistory();
            }}
            onDeleteTicketItem={async (orderId, itemId) => {
              if (orderId >= 0) await barService.deleteBarOrderItem(orderId, itemId);
              await loadCasinoOrders();
            }}
            onUpdateStatut={async (id, statut, moyenPaiement) => {
              const statusMap: Record<BarCommande['statut'], 'EN_ATTENTE' | 'EN_PREPARATION' | 'PRETE' | 'SERVIE' | 'ENCAISSEE' | 'ANNULEE'> = {
                'En attente': 'EN_ATTENTE',
                'En préparation': 'EN_PREPARATION',
                'Prête': 'PRETE',
                'Servie': 'SERVIE',
                'Encaissée': 'ENCAISSEE',
                'Annulée': 'ANNULEE',
              };
              if (id < 0) {
                const restaurantStatus = statut === 'En préparation'
                  ? 'EN_COURS'
                  : statut === 'Annulée'
                    ? 'ANNULEE'
                    : statut === 'Servie'
                      ? 'SERVIE'
                      : statut === 'En attente'
                        ? 'EN_ATTENTE'
                        : 'PRETE';
                await restaurantService.updateOrderStatus(Math.abs(id), restaurantStatus);
              } else {
                await barService.updateBarOrderStatus(id, statusMap[statut], moyenPaiement);
              }
              await loadCasinoOrders();
              await loadCasinoOrderHistory();
            }}
            onUpdateItemStatus={async (itemId, statut) => {
              await barService.updateBarOrderItemStatus(itemId, statut);
              await loadCasinoOrders();
            }}
            onMergeCommandes={async (sourceOrderId, targetOrderId) => { await barService.mergeBarOrders(sourceOrderId, targetOrderId); await loadCasinoOrders(); }}
            onAppendItemsToTable={async (tableId, items) => {
              await barService.appendBarItemsToActiveTable(tableId, items.map((item) => ({
                product_id: Number(item.source_module === 'RESTAURANT'
                  ? item.restaurant_product_id ?? item.product_id
                  : item.product_id || 0),
                source_module: (item.source_module === 'RESTAURANT' ? 'RESTAURANT' : 'BAR') as 'BAR' | 'RESTAURANT',
                nom: item.nom,
                quantite: Number(item.quantite) || 1,
                prix: Number(item.prix) || 0,
              })));
              await loadCasinoOrders();
            }}
            onEncaisserCommande={async (id, payments: BarPaymentAllocation[]) => {
              if (id < 0) {
                await restaurantService.processPayment({
                  order_id: Math.abs(id),
                  payments: payments.map((payment) => ({
                    moyen_paiement: payment.moyen_paiement,
                    montant: Number(payment.montant),
                    credit_person: payment.credit_person,
                  })),
                });
              } else {
                await barService.recordBarOrderPayments(id, payments);
              }
              await loadCasinoOrders();
              await loadCasinoOrderHistory();
            }}
          />
        )}
        {view === 'history' && (
          <section className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-xl font-bold text-primary">Historique des commandes</h2>
                <p className="mt-1 text-xs text-muted">Commandes encaissées, clôturées ou annulées.</p>
              </div>
              <button type="button" onClick={() => void loadCasinoOrderHistory()} className="action secondary justify-center">
                Actualiser
              </button>
            </div>
            {casinoOrderHistory.length === 0 ? (
              <p className="rounded-xl border border-base bg-surface-2 p-6 text-center text-sm text-muted">Aucune commande dans l’historique.</p>
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {casinoOrderHistory
                    .filter((order) => !table || Number(order.table) === Number(table))
                  .map((order) => (
                    <article key={order.id} className="rounded-xl border border-base bg-surface-2 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-primary">Commande #{order.id}</p>
                          <p className="mt-1 text-xs text-muted">
                            Table {order.table || '—'} · {order.client || 'Client anonyme'}
                          </p>
                        </div>
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${order.statut === 'Annulée' ? 'bg-red-500/15 text-red-400' : 'bg-emerald-500/15 text-emerald-400'}`}>
                          {order.statut}
                        </span>
                      </div>
                      {order.items.length > 0 && (
                        <div className="mt-3 space-y-1 border-t border-base pt-3">
                          {order.items.map((item, index) => (
                            <div key={`${order.id}-${item.id ?? index}`} className="flex items-center justify-between gap-3 text-sm">
                              <span className="text-secondary">
                                {item.quantite} × {item.nom}
                                {item.source_module === 'RESTAURANT' && <span className="ml-1 text-xs text-orange-300">(Restaurant)</span>}
                              </span>
                              <span className="shrink-0 font-semibold text-accent">{casinoCurrency.format(Number(item.prix) * Number(item.quantite))}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="mt-3 flex items-center justify-between border-t border-base pt-3 text-sm">
                        <span className="text-muted">
                          {order.paid_at || order.cloture_at || order.created_at
                            ? new Date(order.paid_at || order.cloture_at || order.created_at || '').toLocaleString('fr-FR')
                            : 'Date inconnue'}
                        </span>
                        <div className="flex items-center gap-2">
                          <strong className="text-accent">{casinoCurrency.format(order.total)}</strong>
                          {canManageCasino && (
                            <button
                              type="button"
                              onClick={() => void deleteCasinoHistoryOrder(order)}
                              className="inline-flex min-h-9 items-center justify-center rounded-lg border border-red-500/30 bg-red-500/10 px-3 text-xs font-semibold text-red-400 hover:bg-red-500/20"
                              title="Supprimer cette commande historique"
                            >
                              Supprimer
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
              </div>
            )}
          </section>
        )}
        {view === 'final' && <FinalCalculationSheet players={players} selectedPlayerId={selectedFinalPlayerId} calculationRevision={calculationRevision} values={{ ...(finalsByPlayer[String(selectedFinalPlayerId)] || {}), totalEspecesCaisseManual: finalsByPlayer._global?.totalEspecesCaisseManual ?? finalsByPlayer[String(selectedFinalPlayerId)]?.totalEspecesCaisseManual, signature: finalsByPlayer._global?.signature || finalsByPlayer[String(selectedFinalPlayerId)]?.signature || '' }} withdrawnTotal={withdrawnTotal} depositResults={depositResults} creditResults={creditResults} saveState={saveState} onPlayerChange={setSelectedFinalPlayerId} onUpdate={updateFinalCalculationValue} onSave={saveFinalCalculation} showIdentityVerifications={showIdentityVerifications} identityVerifications={identityVerifications} />}
        {view === 'management' && <IdentityVerificationsManagement verifications={Object.entries(identityVerifications).map(([ficheId, v]) => ({ ...v, fiche_id: Number(ficheId) }))} onUpdate={(updated) => { const map: Record<number, any> = {}; for (const v of updated) { map[v.fiche_id ?? 0] = v; } setIdentityVerifications(map); }} />}
        {view === 'results' && canViewFinalResults && <FinalResultsSheet range={finalResultsRange} onRangeChange={setFinalResultsRange} refreshTrigger={sheetSaveCount} onOpenSheet={(sheetDate, sheetTable) => { setTable(sheetTable); changeGameDate(sheetDate); setView('final'); }} />}
        {view === 'report' && <DailyReportSheet date={date} table={table} players={players} chips={chips} rackChecks={rackChecks} restaurantPayments={restaurantPayments} finals={finalsByPlayer} registeredPlayers={registeredPlayers} />}
      </div>
    </section>
    <style>{`.action{display:inline-flex;align-items:center;gap:.5rem;border-radius:.75rem;padding:.65rem .9rem;font-size:.75rem;font-weight:600;background:var(--color-accent);color:#000}.action.secondary{background:var(--color-bg);color:var(--color-primary);border:1px solid var(--color-border)}.casino-nav-button{transition:background-color .2s ease,color .2s ease}.casino-nav-button:hover{background-color:var(--color-surface-2)!important;color:var(--color-primary)!important}.casino-nav-button[aria-current=page]{border-color:var(--color-accent)!important}.field{font-size:.75rem;color:var(--color-secondary);font-weight:600}.field input{display:block;margin-top:.25rem;padding:.5rem .65rem;border-radius:.7rem;background:var(--color-bg);border:1px solid var(--color-border);color:var(--color-primary);outline:none}@page{size:A4 landscape;margin:8mm}@media print{.print\\:hidden{display:none!important}body{background:#fff!important}.player-sheet-print{background:#fff!important;color:#000!important;width:100%!important;padding:0!important}.player-sheet-print table{min-width:0!important;width:100%!important;font-size:9px!important;table-layout:fixed!important}.player-sheet-print th,.player-sheet-print td,.player-sheet-print label,.player-sheet-print p,.player-sheet-print span{color:#000!important}.player-sheet-print input,.player-sheet-print select{color:#000!important;background:#fff!important}.player-sheet-print input::placeholder{color:#555!important}.player-sheet-print .text-white{color:#000!important}.player-sheet-print .overflow-x-auto{overflow:visible!important}.player-sheet-print th,.player-sheet-print td{padding:5px 4px!important;overflow-wrap:anywhere!important}.player-sheet-print canvas{max-width:100%!important;height:auto!important}}`}</style>
  </div>;
};

const parseResultPaymentOptions = (value?: string): string[] => {
  try {
    const options = JSON.parse(value || '[]');
    return Array.isArray(options) ? options.flatMap((option) => {
      if (typeof option === 'string') return [option];
      return option && typeof option.option === 'string' ? [option.option] : [];
    }) : [];
  } catch {
    return [];
  }
};

export default CasinoPage;
