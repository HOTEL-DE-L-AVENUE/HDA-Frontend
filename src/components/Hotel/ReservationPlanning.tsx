import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, CircleCheck, DoorOpen, MoreHorizontal, RefreshCw, Wrench, X } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { useReservations } from '../../hooks/useReservations';
import { useRooms } from '../../hooks/useRooms';
import { reservationService } from '../../services/reservation.service';
import { roomService } from '../../services/room.service';
import type { Reservation, Room } from '../../types/hotel.types';

interface ReservationPlanningProps {
  onCreate: (prefill: Pick<Reservation, 'room_id' | 'date_arrivee' | 'date_depart'>, selections?: Array<Pick<Reservation, 'room_id' | 'date_arrivee' | 'date_depart'>>) => void;
  onDetails: (reservation: Reservation) => void;
  onDataChange?: () => void;
  refreshTrigger?: number;
  clearSelectionTrigger?: number;
}

const DAY_MS = 86_400_000;
const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const parseDate = (value: string) => new Date(`${value.slice(0, 10)}T12:00:00`);
const addDays = (value: string, amount: number) => dateKey(new Date(parseDate(value).getTime() + amount * DAY_MS));
const dayDistance = (from: string, to: string) => Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / DAY_MS);
const isActive = (reservation: Reservation) => !['ANNULEE', 'NO_SHOW', 'TERMINEE'].includes(reservation.statut);
const reservationForDay = (reservations: Reservation[], roomId: number, day: string) => reservations.find((reservation) =>
  reservation.room_id === roomId
  && isActive(reservation)
  && reservation.date_arrivee.slice(0, 10) <= day
  && reservation.date_depart.slice(0, 10) > day
);

const statusLabel: Record<Reservation['statut'], string> = {
  EN_ATTENTE: 'En attente', CONFIRMEE: 'Confirmée', CHECKED_IN: 'Arrivée', EN_COURS: 'En cours',
  ANNULEE: 'Annulée', TERMINEE: 'Terminée', NO_SHOW: 'No-show',
};
const statusStyle: Record<Reservation['statut'], string> = {
  EN_ATTENTE: 'border-amber-400/40 bg-amber-400/15 text-amber-700',
  CONFIRMEE: 'border-blue-400/40 bg-blue-400/15 text-blue-700',
  CHECKED_IN: 'border-emerald-400/40 bg-emerald-400/15 text-emerald-700',
  EN_COURS: 'border-emerald-400/40 bg-emerald-400/15 text-emerald-700',
  ANNULEE: 'border-red-400/40 bg-red-400/15 text-red-700',
  TERMINEE: 'border-slate-400/40 bg-slate-400/15 text-slate-700',
  NO_SHOW: 'border-slate-400/40 bg-slate-400/15 text-slate-700',
};
const roomColors = [
  'color-mix(in srgb, #3b82f6 10%, var(--color-surface))',
  'color-mix(in srgb, #10b981 10%, var(--color-surface))',
  'color-mix(in srgb, #8b5cf6 10%, var(--color-surface))',
  'color-mix(in srgb, #f97316 10%, var(--color-surface))',
  'color-mix(in srgb, #f43f5e 10%, var(--color-surface))',
  'color-mix(in srgb, #06b6d4 10%, var(--color-surface))',
];
const clientName = (reservation: Reservation) => [reservation.client?.prenom || reservation.client_prenom, reservation.client?.nom || reservation.client_nom].filter(Boolean).join(' ') || `Réservation #${reservation.id}`;

export const ReservationPlanning: React.FC<ReservationPlanningProps> = ({ onCreate, onDetails, onDataChange, refreshTrigger, clearSelectionTrigger }) => {
  const { rooms, loading: roomsLoading, loadRooms } = useRooms();
  const { reservations, loading: reservationsLoading, loadReservations } = useReservations();
  const [mode, setMode] = useState<'fortnight' | 'month'>('fortnight');
  const [anchorDate, setAnchorDate] = useState(() => dateKey(new Date()));
  const [search, setSearch] = useState('');
  const [reservationStatus, setReservationStatus] = useState('TOUS');
  const [roomStatus, setRoomStatus] = useState('TOUS');
  const [multiSelect, setMultiSelect] = useState(false);
  const [selectedCells, setSelectedCells] = useState<Set<string>>(new Set());
  const [draggedReservation, setDraggedReservation] = useState<Reservation | null>(null);
  const [moving, setMoving] = useState(false);
  const [context, setContext] = useState<{ x: number; y: number; room: Room; day: string; reservation?: Reservation } | null>(null);

  useEffect(() => { void Promise.all([loadRooms(), loadReservations()]); }, [loadRooms, loadReservations, refreshTrigger]);
  useEffect(() => { setSelectedCells(new Set()); setMultiSelect(false); }, [clearSelectionTrigger]);
  useEffect(() => {
    const close = () => setContext(null);
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    return () => { window.removeEventListener('click', close); window.removeEventListener('scroll', close, true); };
  }, []);

  const days = useMemo(() => {
    const start = mode === 'month' ? `${anchorDate.slice(0, 7)}-01` : anchorDate;
    return Array.from({ length: mode === 'month' ? 35 : 14 }, (_, index) => addDays(start, index));
  }, [anchorDate, mode]);
  const visibleRooms = useMemo(() => rooms.filter((room) =>
    (!search || room.numero.toLowerCase().includes(search.toLowerCase()) || (room.room_type?.nom || '').toLowerCase().includes(search.toLowerCase()))
    && (roomStatus === 'TOUS' || room.statut === roomStatus)
  ), [rooms, search, roomStatus]);
  const visibleReservations = useMemo(() => reservations.filter((reservation) => reservationStatus === 'TOUS' || reservation.statut === reservationStatus), [reservations, reservationStatus]);
  const roomColor = useMemo(() => {
    const types = Array.from(new Set(visibleRooms.map((room) => room.room_type?.nom || 'Type non défini')));
    return new Map(visibleRooms.map((room) => [room.id, roomColors[types.indexOf(room.room_type?.nom || 'Type non défini') % roomColors.length]]));
  }, [visibleRooms]);
  const availableRoomCountByDay = useMemo(() => new Map(days.map((day) => [day, visibleRooms.filter((room) =>
    !['MAINTENANCE', 'HORS_SERVICE'].includes(room.statut) && !reservationForDay(reservations, room.id, day)
  ).length])), [days, reservations, visibleRooms]);
  const selectedRooms = useMemo(() => visibleRooms.filter((room) => [...selectedCells].some((cell) => cell.startsWith(`${room.id}:`))), [visibleRooms, selectedCells]);
  const selectedCellForReservation = useMemo(() => {
    const cells = [...selectedCells]
      .map((cell) => {
        const [roomId, day] = cell.split(':');
        return { roomId: Number(roomId), day };
      })
      .filter((cell) => Number.isInteger(cell.roomId) && cell.day)
      .sort((a, b) => a.day.localeCompare(b.day) || a.roomId - b.roomId);
    return cells[0] || null;
  }, [selectedCells]);
  const selectedPlanningSelections = useMemo(() => [...selectedCells]
    .map((cell) => { const [roomId, day] = cell.split(':'); return { room_id: Number(roomId), date_arrivee: day, date_depart: addDays(day, 1) }; })
    .filter((selection) => Number.isInteger(selection.room_id) && selection.date_arrivee)
    .sort((a, b) => a.date_arrivee.localeCompare(b.date_arrivee) || a.room_id - b.room_id), [selectedCells]);

  const changePeriod = (direction: number) => setAnchorDate(addDays(anchorDate, direction * (mode === 'month' ? 35 : 14)));
  const onDrop = async (room: Room, day: string) => {
    const reservation = draggedReservation;
    setDraggedReservation(null);
    if (!reservation || moving || !isActive(reservation)) return;
    const duration = Math.max(1, dayDistance(reservation.date_arrivee, reservation.date_depart));
    const departure = addDays(day, duration);
    const conflict = visibleReservations.some((item) => item.id !== reservation.id && item.room_id === room.id && isActive(item) && item.date_arrivee.slice(0, 10) < departure && item.date_depart.slice(0, 10) > day);
    if (conflict) { toast.error('Cette chambre est déjà réservée sur cette période.'); return; }
    if (room.statut === 'MAINTENANCE' || room.statut === 'HORS_SERVICE') { toast.error('Cette chambre n’est pas disponible pour un déplacement.'); return; }
    if (reservation.room_id === room.id && reservation.date_arrivee.slice(0, 10) === day) return;
    try {
      setMoving(true);
      await reservationService.updateReservation(reservation.id, { room_id: room.id, date_arrivee: day, date_depart: departure });
      toast.success('Réservation déplacée.');
      await Promise.all([loadRooms(), loadReservations()]);
      onDataChange?.();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Déplacement impossible.');
    } finally { setMoving(false); }
  };
  const applyRoomStatus = async (status: 'LIBRE' | 'MAINTENANCE' | 'HORS_SERVICE') => {
    if (!selectedRooms.length) return;
    try {
      await Promise.all(selectedRooms.map((room) => roomService.updateRoomStatus(room.id, status)));
      toast.success('État des chambres mis à jour.');
      setSelectedCells(new Set());
      await loadRooms();
      onDataChange?.();
    } catch (error: any) { toast.error(error?.response?.data?.message || 'Mise à jour impossible.'); }
  };
  const runAction = async (action: 'block' | 'maintenance' | 'release' | 'checkin' | 'checkout') => {
    if (!context) return;
    try {
      setMoving(true);
      if (action === 'checkin' && context.reservation) await reservationService.checkIn(context.reservation.id);
      else if (action === 'checkout' && context.reservation) {
        const stays = await reservationService.getStays({ reservation_id: context.reservation.id });
        const stay = stays.find((item) => !item.checkout_at) || stays[0];
        if (!stay) throw new Error('Aucun séjour actif pour cette réservation.');
        await reservationService.checkOut(stay.id);
      } else await roomService.updateRoomStatus(context.room.id, action === 'block' ? 'HORS_SERVICE' : action === 'maintenance' ? 'MAINTENANCE' : 'LIBRE');
      toast.success('Action effectuée.');
      setContext(null);
      await Promise.all([loadRooms(), loadReservations()]);
      onDataChange?.();
    } catch (error: any) { toast.error(error?.response?.data?.message || error?.message || 'Action impossible.'); }
    finally { setMoving(false); }
  };

  return <section className="rounded-2xl border border-base bg-surface p-3 md:p-5">
    <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
      <div><h2 className="flex items-center gap-2 text-lg font-bold text-primary"><CalendarDays size={20} className="text-accent" />Planning des réservations</h2><p className="mt-1 text-xs text-muted">Glissez une réservation vers une chambre et une date libres pour déplacer le séjour. La durée est conservée.</p></div>
      <div className="flex flex-wrap items-center gap-2"><button type="button" onClick={() => setMultiSelect((value) => !value)} className={`rounded-lg px-3 py-2 text-xs font-medium ${multiSelect ? 'bg-accent text-black' : 'bg-surface-2 text-muted'}`}>Sélection multiple</button><button type="button" onClick={() => setMode('fortnight')} className={`rounded-lg px-3 py-2 text-xs font-medium ${mode === 'fortnight' ? 'bg-accent text-black' : 'bg-surface-2 text-muted'}`}>14 jours</button><button type="button" onClick={() => setMode('month')} className={`rounded-lg px-3 py-2 text-xs font-medium ${mode === 'month' ? 'bg-accent text-black' : 'bg-surface-2 text-muted'}`}>Mois</button><button type="button" title="Actualiser" onClick={() => void Promise.all([loadRooms(), loadReservations()])} className="rounded-lg bg-surface-2 p-2 text-muted hover:text-primary"><RefreshCw size={16} /></button></div>
    </div>
    <div className="mb-4 grid gap-2 lg:grid-cols-[1fr_1fr_1fr_auto]">
      <input aria-label="Rechercher une chambre" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher une chambre..." className="input-field rounded-lg px-3 py-2.5 text-sm" />
      <select aria-label="Filtrer les réservations" value={reservationStatus} onChange={(event) => setReservationStatus(event.target.value)} className="input-field rounded-lg px-3 py-2.5 text-sm"><option value="TOUS">Toutes les réservations</option>{Object.entries(statusLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      <select aria-label="Filtrer les états de chambre" value={roomStatus} onChange={(event) => setRoomStatus(event.target.value)} className="input-field rounded-lg px-3 py-2.5 text-sm"><option value="TOUS">Tous les états chambre</option>{['LIBRE', 'RESERVEE', 'OCCUPEE', 'NETTOYAGE', 'MAINTENANCE', 'HORS_SERVICE'].map((value) => <option key={value} value={value}>{value.replace('_', ' ')}</option>)}</select>
      <div className="flex items-center justify-between rounded-lg bg-surface-2 px-1"><button type="button" aria-label="Période précédente" onClick={() => changePeriod(-1)} className="p-2 text-muted hover:text-primary"><ChevronLeft size={17} /></button><span className="min-w-32 text-center text-xs font-semibold text-primary">{parseDate(days[0]).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} - {parseDate(days.at(-1)!).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span><button type="button" aria-label="Période suivante" onClick={() => changePeriod(1)} className="p-2 text-muted hover:text-primary"><ChevronRight size={17} /></button></div>
    </div>
    {multiSelect && selectedCells.size > 0 && <div className="mb-3 w-full max-w-[350px] rounded-xl border border-primary bg-surface p-2 text-xs shadow-soft-sm"><div className="grid grid-cols-[minmax(0,1fr)_173px] gap-2"><p className="self-center leading-4 text-primary"><strong>{selectedCells.size}</strong> cellule(s) sélectionnée(s), <strong>{selectedRooms.length}</strong> chambre(s) concernée(s). <span className="text-muted">Ctrl/Cmd + clic pour ajouter.</span></p><div className="grid grid-cols-2 gap-1.5"><button type="button" onClick={() => { if (!selectedCellForReservation) return; onCreate({ room_id: selectedCellForReservation.roomId, date_arrivee: selectedCellForReservation.day, date_depart: addDays(selectedCellForReservation.day, 1) }, selectedPlanningSelections); }} className="col-span-2 rounded-lg bg-accent px-2 py-2 text-[11px] font-semibold text-black hover:bg-accent/90">Créer les réservations ({selectedCells.size})</button><button type="button" onClick={() => void applyRoomStatus('LIBRE')} className="rounded-lg bg-emerald-500/15 px-2 py-1.5 text-[11px] text-emerald-700">Libérer</button><button type="button" onClick={() => void applyRoomStatus('MAINTENANCE')} className="rounded-lg bg-amber-500/15 px-2 py-1.5 text-[11px] text-amber-700">Maintenance</button><button type="button" onClick={() => void applyRoomStatus('HORS_SERVICE')} className="rounded-lg bg-red-500/15 px-2 py-1.5 text-[11px] text-red-700">Bloquer</button><button type="button" onClick={() => setSelectedCells(new Set())} className="rounded-lg bg-surface-2 px-2 py-1.5 text-[11px] text-muted">Annuler</button></div></div></div>}
    {(roomsLoading || reservationsLoading) ? (
      <div className="py-14 text-center text-sm text-muted">Chargement du planning…</div>
    ) : (
      <div className="h-[calc(100dvh-15rem)] min-h-[480px] overflow-auto rounded-xl border border-base">
        <div className="h-full min-w-max">
          <div
            className="grid h-full"
            style={{
              gridTemplateColumns: `180px repeat(${days.length}, minmax(108px, 1fr))`,
              gridTemplateRows: `auto repeat(${visibleRooms.length}, auto) minmax(48px, 1fr) auto`,
            }}
          >
            <div
              className="sticky left-0 top-0 z-30 border-b border-r border-base bg-surface-2 p-3 text-xs font-bold text-primary"
              style={{ gridColumn: 1, gridRow: 1 }}
            >
              Chambre
            </div>
            {days.map((day, dayIndex) => (
              <div
                key={day}
                className="sticky top-0 z-20 border-b border-base bg-surface-2 p-3 text-center text-xs font-semibold capitalize text-primary"
                style={{ gridColumn: dayIndex + 2, gridRow: 1 }}
              >
                {parseDate(day).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })}
              </div>
            ))}
            {visibleRooms.map((room, roomIndex) => (
              <React.Fragment key={room.id}>
                <div
                  className="sticky left-0 z-10 flex min-h-12 items-center gap-2 border-b border-r border-base px-3 py-2"
                  style={{
                    gridColumn: 1,
                    gridRow: roomIndex + 2,
                    backgroundColor: roomColor.get(room.id) || roomColors[0],
                  }}
                >
                  <DoorOpen size={16} className="text-accent" />
                  <span>
                    <span className="block text-sm font-bold text-primary">{room.numero}</span>
                    <span className="block text-[10px] text-muted">{room.room_type?.nom || 'Type non défini'}</span>
                  </span>
                </div>
                {days.map((day, dayIndex) => {
                  const reservation = reservationForDay(visibleReservations, room.id, day);
                  const unavailable = room.statut === 'MAINTENANCE' || room.statut === 'HORS_SERVICE';
                  const cellKey = `${room.id}:${day}`;
                  return (
                    <div
                      key={`${room.id}-${day}`}
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={() => void onDrop(room, day)}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        setContext({
                          x: Math.min(event.clientX, window.innerWidth - 250),
                          y: Math.min(event.clientY, window.innerHeight - 300),
                          room,
                          day,
                          reservation,
                        });
                      }}
                      onClick={(event) => {
                        const selecting = multiSelect || event.ctrlKey || event.metaKey;
                        if (selecting) {
                          if (!multiSelect) setMultiSelect(true);
                          setSelectedCells((previous) => {
                            const next = new Set(previous);
                            next.has(cellKey) ? next.delete(cellKey) : next.add(cellKey);
                            return next;
                          });
                        } else if (!reservation) {
                          onCreate({ room_id: room.id, date_arrivee: day, date_depart: addDays(day, 1) });
                        }
                      }}
                      className={`min-h-12 border-b border-r border-base p-1.5 ${unavailable ? 'bg-red-500/5' : 'bg-surface'} ${selectedCells.has(cellKey) ? 'ring-2 ring-inset ring-accent bg-accent/10' : ''} ${draggedReservation ? 'hover:bg-accent/10' : ''}`}
                      style={{ gridColumn: dayIndex + 2, gridRow: roomIndex + 2 }}
                    >
                      {reservation ? (
                        <button
                          type="button"
                          draggable={isActive(reservation)}
                          onDragStart={() => setDraggedReservation(reservation)}
                          onDragEnd={() => setDraggedReservation(null)}
                          onClick={(event) => {
                            event.stopPropagation();
                            onDetails(reservation);
                          }}
                          className={`h-full w-full rounded-lg border px-2 py-1 text-left text-[11px] font-semibold ${statusStyle[reservation.statut]}`}
                          title="Glisser pour déplacer ou cliquer pour modifier"
                        >
                          <span className="block truncate">
                            {reservation.date_arrivee.slice(0, 10) === day ? clientName(reservation) : '↳ séjour en cours'}
                          </span>
                          <span className="mt-1 block text-[10px] font-normal">{statusLabel[reservation.statut]}</span>
                        </button>
                      ) : (
                        <span className={`block pt-2 text-[10px] ${unavailable ? 'text-red-600' : 'text-muted'}`}>
                          {unavailable ? room.statut === 'MAINTENANCE' ? 'Maintenance' : 'Hors service' : 'Disponible'}
                        </span>
                      )}
                    </div>
                  );
                })}
              </React.Fragment>
            ))}
            <div className="col-span-full" aria-hidden="true" style={{ gridRow: visibleRooms.length + 2 }} />
            <div
              className="sticky bottom-0 left-0 z-20 border-r border-t border-base px-3 py-2 text-xs font-bold text-primary"
              style={{
                gridColumn: 1,
                gridRow: visibleRooms.length + 3,
                backgroundColor: 'color-mix(in srgb, #10b981 15%, var(--color-surface))',
              }}
            >
              Disponibles
            </div>
            {days.map((day, dayIndex) => (
              <div
                key={`available-${day}`}
                className="sticky bottom-0 z-10 border-l border-t border-base py-2 text-center text-base font-bold text-emerald-700"
                style={{
                  gridColumn: dayIndex + 2,
                  gridRow: visibleRooms.length + 3,
                  backgroundColor: 'color-mix(in srgb, #10b981 15%, var(--color-surface))',
                }}
              >
                {availableRoomCountByDay.get(day) || 0}
              </div>
            ))}
          </div>
        </div>
      </div>
    )}
    {!roomsLoading && visibleRooms.length === 0 && <p className="py-8 text-center text-sm text-muted">Aucune chambre ne correspond aux filtres.</p>}
    {context && <div className="fixed z-[80] w-60 rounded-xl border border-base bg-surface p-1.5 shadow-2xl" style={{ left: context.x, top: context.y }} onClick={(event) => event.stopPropagation()}><div className="flex items-center justify-between border-b border-base px-3 py-2"><span className="text-xs font-bold text-primary">Chambre {context.room.numero}</span><button type="button" onClick={() => setContext(null)} className="text-muted"><X size={14} /></button></div><button type="button" disabled={Boolean(context.reservation)} onClick={() => { onCreate({ room_id: context.room.id, date_arrivee: context.day, date_depart: addDays(context.day, 1) }); setContext(null); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-accent/10 disabled:opacity-40"><CalendarDays size={15} />Nouvelle réservation</button>{context.reservation && <button type="button" onClick={() => { onDetails(context.reservation!); setContext(null); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-accent/10"><MoreHorizontal size={15} />Voir les détails</button>}{context.reservation?.statut === 'CONFIRMEE' && <button type="button" disabled={moving} onClick={() => void runAction('checkin')} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-accent/10 disabled:opacity-40"><CircleCheck size={15} />Check-in</button>}{context.reservation && ['CHECKED_IN', 'EN_COURS'].includes(context.reservation.statut) && <button type="button" disabled={moving} onClick={() => void runAction('checkout')} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-accent/10 disabled:opacity-40"><CircleCheck size={15} />Check-out</button>}<button type="button" disabled={moving || Boolean(context.reservation)} onClick={() => void runAction(context.room.statut === 'HORS_SERVICE' ? 'release' : 'block')} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-accent/10 disabled:opacity-40"><DoorOpen size={15} />{context.room.statut === 'HORS_SERVICE' ? 'Débloquer la chambre' : 'Bloquer la chambre'}</button><button type="button" disabled={moving || Boolean(context.reservation)} onClick={() => void runAction(context.room.statut === 'MAINTENANCE' ? 'release' : 'maintenance')} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-accent/10 disabled:opacity-40"><Wrench size={15} />{context.room.statut === 'MAINTENANCE' ? 'Terminer maintenance' : 'Mettre en maintenance'}</button></div>}
  </section>;
};
