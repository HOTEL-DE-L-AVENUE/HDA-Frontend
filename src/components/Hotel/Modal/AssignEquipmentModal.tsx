import React, { useEffect, useMemo, useState } from 'react';
import { Check, Minus, Plus, Search, X } from 'lucide-react';
import { Equipment, Room } from '../../../types/hotel.types';
import { Modal } from '../../Modal';

interface AssignEquipmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  equipment: Equipment | null;
  rooms: Room[];
  availableQuantity: number;
  onAssign: (roomId: number, quantity: number, zone: 'CHAMBRE' | 'SALLE_DE_BAIN') => void;
}

export const AssignEquipmentModal: React.FC<AssignEquipmentModalProps> = ({
  isOpen,
  onClose,
  equipment,
  rooms,
  availableQuantity,
  onAssign,
}) => {
  const [roomId, setRoomId] = useState<number | ''>('');
  const [roomSearch, setRoomSearch] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [zone, setZone] = useState<'CHAMBRE' | 'SALLE_DE_BAIN'>('CHAMBRE');

  useEffect(() => {
    if (isOpen) {
      setRoomId('');
      setRoomSearch('');
      setQuantity(1);
      setZone('CHAMBRE');
    }
  }, [isOpen, equipment?.id]);

  const filteredRooms = useMemo(() => {
    const query = roomSearch.trim().toLowerCase();
    return rooms.filter((room) => {
      const label = `chambre ${room.numero} ${room.room_type?.nom || 'standard'}`.toLowerCase();
      return !query || label.includes(query);
    });
  }, [rooms, roomSearch]);

  const stockQuantity = Math.max(0, Number(availableQuantity) || 0);
  const canSubmit = Boolean(equipment && roomId !== '' && stockQuantity > 0 && quantity > 0 && quantity <= stockQuantity);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (canSubmit && roomId !== '') onAssign(Number(roomId), quantity, zone);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-soft-lg">
        <div className="flex items-start justify-between border-b border-base px-5 py-4 sm:px-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-accent">Affectation équipement</p>
            <h3 className="mt-1 text-lg font-bold text-primary">{equipment?.nom || 'Choisir un équipement'}</h3>
            <p className="mt-1 text-sm text-secondary">Sélectionnez une chambre, une zone et la quantité à affecter.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-lg p-2 text-muted transition hover:bg-surface-2 hover:text-primary">
            <X size={19} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 px-5 py-5 sm:px-6">
          <div className={`flex items-center justify-between rounded-xl border px-4 py-3 ${stockQuantity > 0 ? 'border-success/30 bg-success/5' : 'border-danger/30 bg-danger/5'}`}>
            <div>
              <p className="text-xs font-medium text-secondary">Disponible à affecter</p>
              <p className={`mt-0.5 text-xl font-bold ${stockQuantity > 0 ? 'text-success' : 'text-danger'}`}>{stockQuantity} <span className="text-sm font-medium">unité{stockQuantity > 1 ? 's' : ''}</span></p>
            </div>
            <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-secondary">Stock restant</span>
          </div>

          <div>
            <label className="mb-2 block text-sm font-semibold text-primary">1. Chambre</label>
            <div className="relative mb-2">
              <Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={roomSearch}
                onChange={(event) => setRoomSearch(event.target.value)}
                placeholder="Rechercher par numéro de chambre..."
                className="w-full rounded-xl border border-base bg-white py-2.5 pl-9 pr-3 text-sm text-primary outline-none transition placeholder:text-muted focus:border-accent"
              />
            </div>
            {filteredRooms.length ? (
              <div className="grid max-h-36 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
                {filteredRooms.map((room) => {
                  const isSelected = roomId === room.id;
                  return (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => setRoomId(room.id)}
                      aria-pressed={isSelected}
                      className={`flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm transition ${isSelected ? 'border-accent bg-accent-4 font-semibold text-primary ring-1 ring-accent/20' : 'border-base bg-white text-secondary hover:border-strong hover:bg-surface-2'}`}
                    >
                      <span className="truncate">Ch. {room.numero}</span>
                      {isSelected && <Check size={15} className="shrink-0 text-accent" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-base px-3 py-4 text-center text-sm text-muted">Aucune chambre trouvée.</p>
            )}
          </div>

          <div>
            <label className="mb-2 block text-sm font-semibold text-primary">2. Emplacement</label>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-surface-2 p-1">
              {([
                ['CHAMBRE', 'Chambre'],
                ['SALLE_DE_BAIN', 'Salle de bain'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setZone(value)}
                  aria-pressed={zone === value}
                  className={`min-h-10 rounded-lg px-3 text-sm font-medium transition ${zone === value ? 'bg-white text-primary shadow-sm' : 'text-secondary hover:text-primary'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-sm font-semibold text-primary">3. Quantité</label>
              <span className="text-xs text-muted">Maximum : {stockQuantity}</span>
            </div>
            <div className="flex items-center rounded-xl border border-base bg-white p-1">
              <button type="button" onClick={() => setQuantity((current) => Math.max(1, current - 1))} disabled={quantity <= 1} aria-label="Diminuer la quantité" className="flex h-10 w-10 items-center justify-center rounded-lg text-secondary transition hover:bg-surface-2 disabled:opacity-40">
                <Minus size={17} />
              </button>
              <input
                type="number"
                value={quantity}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  setQuantity(Number.isFinite(next) ? Math.min(stockQuantity || 1, Math.max(1, next)) : 1);
                }}
                min="1"
                max={stockQuantity}
                disabled={stockQuantity === 0}
                className="min-w-0 flex-1 border-0 bg-transparent text-center text-lg font-bold text-primary outline-none"
                aria-label="Quantité à affecter"
              />
              <button type="button" onClick={() => setQuantity((current) => Math.min(stockQuantity, current + 1))} disabled={quantity >= stockQuantity} aria-label="Augmenter la quantité" className="flex h-10 w-10 items-center justify-center rounded-lg text-secondary transition hover:bg-surface-2 disabled:opacity-40">
                <Plus size={17} />
              </button>
            </div>
            {stockQuantity === 0 && <p className="mt-2 text-xs font-medium text-danger">Tout le stock est déjà affecté.</p>}
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-base pt-4 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="min-h-10 rounded-xl border border-base px-4 text-sm font-medium text-secondary transition hover:bg-surface-2">Annuler</button>
            <button type="submit" disabled={!canSubmit} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-white transition hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50">
              <Check size={16} /> Affecter l’équipement
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
};
