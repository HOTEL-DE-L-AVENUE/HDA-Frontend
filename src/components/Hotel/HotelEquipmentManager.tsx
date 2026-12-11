// hotel/EquipmentManager.tsx
import React, { useState, useEffect } from 'react';
import { Equipment, RoomEquipment, Room } from '../../types/hotel.types';
import { Plus, Edit, Trash2, Check, X, Wrench, Loader, AlertCircle, History, Search } from 'lucide-react';
import { AssignEquipmentModal } from './Modal/AssignEquipmentModal';

import { useEquipment } from '../../hooks/useEquipment';
import { useRooms } from '../../hooks/useRooms';
import { toast } from 'react-hot-toast';
import { EquipmentFormModal } from './Modal/EquipmentFormModal';
import { formatCurrency } from '../../utils/data';
import { equipmentService, EquipmentAssignmentHistoryEntry } from '../../services/equipment.service';
import AuthService from '../../services/authService';
import { isAdmin, isManager } from '../../utils/permissions';

interface EquipmentManagerProps {
  initialRoomId?: number | null;
}

export const EquipmentManager: React.FC<EquipmentManagerProps> = ({ initialRoomId = null }) => {
  const { 
    equipments, 
    roomEquipments, 
    loading, 
    error,
    loadAll,
    createEquipment,
    updateEquipment,
    deleteEquipment,
    assignEquipment,
    updateRoomEquipment,
    deleteRoomEquipment
  } = useEquipment();

  const { rooms, loadRooms } = useRooms();

  const [isEquipmentModalOpen, setIsEquipmentModalOpen] = useState(false);
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [selectedEquipment, setSelectedEquipment] = useState<Equipment | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [equipmentToDelete, setEquipmentToDelete] = useState<Equipment | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [editingEquipment, setEditingEquipment] = useState<Equipment | null>(null);
  const [stats, setStats] = useState<any>(null);
  const [selectedRoomId, setSelectedRoomId] = useState<number | ''>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'TOUS' | 'ASSIGNED' | 'BON' | 'EN_PANNE'>('TOUS');
  const [showAssignmentHistory, setShowAssignmentHistory] = useState(false);
  const [assignmentHistory, setAssignmentHistory] = useState<EquipmentAssignmentHistoryEntry[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [pendingHistoryDelete, setPendingHistoryDelete] = useState<EquipmentAssignmentHistoryEntry | null>(null);
  const [isDeletingHistory, setIsDeletingHistory] = useState(false);
  const currentUser = AuthService.getCurrentUser();
  const canDeleteAssignmentHistory = isAdmin(currentUser) || isManager(currentUser);

  useEffect(() => {
    if (initialRoomId) setSelectedRoomId(initialRoomId);
  }, [initialRoomId]);

  // Charger les données
  useEffect(() => {
    loadAll();
    loadRooms();
  }, []);

  useEffect(() => {
    if (!showAssignmentHistory) return;
    setHistoryLoading(true);
    equipmentService.getAssignmentHistory()
      .then(setAssignmentHistory)
      .catch(() => toast.error('Impossible de charger l’historique des affectations.'))
      .finally(() => setHistoryLoading(false));
  }, [showAssignmentHistory]);

  const filteredAssignmentHistory = React.useMemo(() => {
    const query = historySearch.trim().toLocaleLowerCase('fr-FR');
    if (!query) return assignmentHistory;
    return assignmentHistory.filter((entry) => [
      entry.equipment_name,
      entry.room_number,
      entry.zone === 'SALLE_DE_BAIN' ? 'salle de bain' : 'chambre',
      entry.action,
      entry.statut || '',
    ].join(' ').toLocaleLowerCase('fr-FR').includes(query));
  }, [assignmentHistory, historySearch]);

  const handleDeleteAssignmentHistory = async () => {
    if (!pendingHistoryDelete) return;
    setIsDeletingHistory(true);
    try {
      await equipmentService.deleteAssignmentHistoryEntry(pendingHistoryDelete.id);
      setAssignmentHistory((current) => current.filter((entry) => entry.id !== pendingHistoryDelete.id));
      setPendingHistoryDelete(null);
      toast.success('Événement supprimé de l’historique.');
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Impossible de supprimer cet événement.');
    } finally {
      setIsDeletingHistory(false);
    }
  };

  // Charger les stats
  useEffect(() => {
    if (equipments.length > 0) {
      const total = equipments.length;
      const assigned = roomEquipments.length;
      setStats({ total, assigned });
    }
  }, [equipments, roomEquipments]);

  // Gestion de la suppression
  const handleDeleteClick = (equipment: Equipment) => {
    setEquipmentToDelete(equipment);
    setIsDeleteModalOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!equipmentToDelete) return;
    
    setIsDeleting(true);
    try {
      await deleteEquipment(equipmentToDelete.id);
      toast.success('Équipement supprimé avec succès');
      setIsDeleteModalOpen(false);
      setEquipmentToDelete(null);
      await loadAll();
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Erreur lors de la suppression');
    } finally {
      setIsDeleting(false);
    }
  };

  const groupedRoomEquipments = React.useMemo(() => {
    const map = new Map<string, RoomEquipment>();

    for (const item of roomEquipments) {
      const normalizedZone = item.zone || 'CHAMBRE';
      const key = `${item.room_id}:${item.equipment_id}:${normalizedZone}`;
      const existing = map.get(key);

      if (existing) {
        map.set(key, {
          ...existing,
          quantite: Number(existing.quantite || 0) + Number(item.quantite || 0),
          statut: existing.statut || item.statut || 'BON',
        });
      } else {
        map.set(key, { ...item, zone: normalizedZone, quantite: Number(item.quantite || 0) });
      }
    }

    return map;
  }, [roomEquipments]);

  const filteredEquipments = React.useMemo(() => {
    const query = categoryFilter.trim().toLowerCase();
    const assignmentsByEquipment = Array.from(groupedRoomEquipments.values());

    return equipments.filter((eq: Equipment) => {
      if (query && !(eq.categorie || '').toLowerCase().includes(query)) return false;

      if (statusFilter === 'TOUS') return true;
      const assigned = assignmentsByEquipment.filter(re => re.equipment_id === eq.id);
      if (statusFilter === 'ASSIGNED') return assigned.length > 0;
      return assigned.some(re => re.statut === statusFilter);
    });
  }, [equipments, categoryFilter, statusFilter, groupedRoomEquipments]);

  // Gestion de l'assignation
  const handleAssign = async (roomId: number, quantity: number, zone: 'CHAMBRE' | 'SALLE_DE_BAIN') => {
    if (!selectedEquipment) return;

    try {
      const existing = roomEquipments.find((item) => {
        return item.room_id === roomId && item.equipment_id === selectedEquipment.id && (item.zone || 'CHAMBRE') === zone;
      });

      if (existing) {
        const nextQuantity = Number(existing.quantite || 0) + Number(quantity || 0);
        await updateRoomEquipment(existing.id, {
          room_id: roomId,
          equipment_id: selectedEquipment.id,
          quantite: nextQuantity,
          zone,
          statut: existing.statut || 'BON'
        });
      } else {
        await assignEquipment({
          room_id: roomId,
          equipment_id: selectedEquipment.id,
          quantite: quantity,
          zone,
          statut: 'BON'
        });
      }

      toast.success('Équipement assigné avec succès');
      setIsAssignModalOpen(false);
      setSelectedEquipment(null);
      await loadAll();
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Erreur lors de l\'assignation');
    }
  };

  // Gestion de la création/modification
  const handleSaveEquipment = async (data: any) => {
    try {
      if (editingEquipment) {
        await updateEquipment(editingEquipment.id, data);
        toast.success('Équipement modifié avec succès');
      } else {
        await createEquipment(data);
        toast.success('Équipement créé avec succès');
      }
      setIsEquipmentModalOpen(false);
      setEditingEquipment(null);
      await loadAll();
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Erreur lors de la sauvegarde');
    }
  };

  // Affichage du chargement
  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader size={32} className="animate-spin text-accent" />
        <span className="ml-3 text-muted">Chargement des équipements...</span>
      </div>
    );
  }

  // Affichage de l'erreur
  if (error) {
    return (
      <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-6 text-red-400 text-center">
        <AlertCircle size={40} className="mx-auto mb-3" />
        <p className="text-lg font-medium">{error}</p>
        <button 
          onClick={() => loadAll()}
          className="mt-3 px-4 py-2 bg-accent text-black rounded-lg hover:bg-accent-2 transition"
        >
          Réessayer
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 text-primary">
      <section className="rounded-2xl border border-base bg-white p-5 shadow-soft-sm md:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex-1">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-accent">Inventaire hôtel</p>
            <h3 className="text-xl font-bold text-primary md:text-2xl">Gestion des équipements</h3>
            <p className="mt-1 text-sm text-muted">Consultez l’inventaire et suivez les équipements affectés aux chambres.</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingEquipment(null);
              setIsEquipmentModalOpen(true);
            }}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white shadow-soft-sm transition hover:bg-amber-800"
          >
            <Plus size={18} />
            Nouvel équipement
          </button>
        </div>

        <div className="mt-5 inline-flex rounded-xl bg-surface-2 p-1" role="tablist" aria-label="Vue des équipements">
          <button type="button" role="tab" aria-selected={!showAssignmentHistory} onClick={() => setShowAssignmentHistory(false)} className={`rounded-lg px-4 py-2 text-sm font-medium transition ${!showAssignmentHistory ? 'bg-white text-primary shadow-sm' : 'text-secondary hover:text-primary'}`}>
            Inventaire
          </button>
          <button type="button" role="tab" aria-selected={showAssignmentHistory} onClick={() => setShowAssignmentHistory(true)} className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${showAssignmentHistory ? 'bg-white text-primary shadow-sm' : 'text-secondary hover:text-primary'}`}>
            <History size={15} /> Historique des affectations
          </button>
        </div>

        {!showAssignmentHistory && <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-[0.12em] text-secondary">
              Afficher par chambre
            </label>
            <select
              value={selectedRoomId}
              onChange={(e) => setSelectedRoomId(e.target.value ? Number(e.target.value) : '')}
              className="w-full rounded-xl border border-strong bg-white px-3 py-2.5 text-sm text-primary outline-none transition focus:border-accent"
            >
              <option value="">Sélectionner une chambre</option>
              {rooms.map(room => (
                <option key={room.id} value={room.id}>Chambre {room.numero}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-[0.12em] text-secondary">
              Filtrer par catégorie
            </label>
            <input
              type="text"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              placeholder="Rechercher par catégorie..."
              className="w-full rounded-xl border border-strong bg-white px-3 py-2.5 text-sm text-primary outline-none transition focus:border-accent"
            />
          </div>

        </div>}

        {!showAssignmentHistory && selectedRoomId !== '' && (() => {
          const assigned = Array.from(groupedRoomEquipments.values()).filter(item => item.room_id === selectedRoomId);
          const renderZone = (zone: 'CHAMBRE' | 'SALLE_DE_BAIN') => assigned.filter(item => (item.zone || 'CHAMBRE') === zone);
          return (
            <div className="mt-5 grid gap-4 md:grid-cols-2">
              {(['CHAMBRE', 'SALLE_DE_BAIN'] as const).map(zone => (
                <div key={zone} className="rounded-2xl border border-base bg-surface-2 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-primary">
                      {zone === 'CHAMBRE' ? 'Chambre' : 'Salle de bain'}
                    </h4>
                    <span className="rounded-full border border-base bg-white px-2.5 py-1 text-xs font-medium text-secondary">
                      {renderZone(zone).length} élément{renderZone(zone).length > 1 ? 's' : ''}
                    </span>
                  </div>

                  {renderZone(zone).length === 0 ? (
                    <p className="rounded-xl border border-dashed border-strong bg-white px-3 py-4 text-sm text-muted">
                      Aucun équipement
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {renderZone(zone).map(item => {
                        const equipment = equipments.find(entry => entry.id === item.equipment_id);
                        return (
                          <div
                            key={`${item.room_id}-${item.equipment_id}-${item.zone || 'CHAMBRE'}`}
                            className="flex items-center justify-between rounded-xl border border-base bg-white px-3 py-2 text-sm"
                          >
                            <span className="font-medium text-primary">
                              {equipment?.nom || `Équipement #${item.equipment_id}`}
                            </span>
                            <span className="rounded-full bg-accent-4 px-2 py-1 text-xs font-semibold text-accent">
                              x{item.quantite}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          );
        })()}
      </section>

      {showAssignmentHistory ? (
        <section className="overflow-hidden rounded-2xl border border-base bg-white shadow-soft-sm">
          <div className="flex flex-col gap-4 border-b border-base p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div>
              <h4 className="font-semibold text-primary">Historique des affectations</h4>
              <p className="mt-1 text-sm text-muted">Affectations, changements de quantité et retours au stock.</p>
            </div>
            <label className="relative block w-full sm:max-w-xs">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input value={historySearch} onChange={(event) => setHistorySearch(event.target.value)} placeholder="Équipement ou chambre..." className="w-full rounded-xl border border-base py-2.5 pl-9 pr-3 text-sm text-primary outline-none focus:border-accent" />
            </label>
          </div>
          {historyLoading ? (
            <div className="flex items-center justify-center gap-2 p-10 text-sm text-muted"><Loader size={18} className="animate-spin" /> Chargement de l’historique...</div>
          ) : filteredAssignmentHistory.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted">{historySearch ? 'Aucun résultat pour cette recherche.' : 'Aucune affectation enregistrée.'}</div>
          ) : (
            <div className="divide-y divide-base">
              {filteredAssignmentHistory.map((entry) => {
                const actionLabel = entry.action === 'AFFECTATION' ? 'Affectation' : entry.action === 'RETOUR' ? 'Retour au stock' : 'Modification';
                const actionStyle = entry.action === 'AFFECTATION' ? 'bg-success/10 text-success' : entry.action === 'RETOUR' ? 'bg-warning/10 text-warning' : 'bg-info/10 text-info';
                return (
                  <article key={entry.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h5 className="font-semibold text-primary">{entry.equipment_name}</h5>
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${actionStyle}`}>{actionLabel}</span>
                      </div>
                      <p className="mt-1 text-sm text-secondary">Chambre {entry.room_number} · {entry.zone === 'SALLE_DE_BAIN' ? 'Salle de bain' : 'Chambre'} · {entry.quantite} unité{entry.quantite > 1 ? 's' : ''}</p>
                      <p className="mt-1 text-xs text-muted">{new Date(entry.created_at).toLocaleString('fr-FR')}</p>
                    </div>
                    <div className="flex items-center gap-2 self-start sm:self-auto">
                      {entry.statut && <span className="rounded-full border border-base px-2.5 py-1 text-xs text-secondary">{entry.statut.replace('_', ' ')}</span>}
                      {canDeleteAssignmentHistory && <button type="button" onClick={() => setPendingHistoryDelete(entry)} disabled={isDeletingHistory} title="Supprimer cet événement de l’historique" aria-label={`Supprimer l’affectation de ${entry.equipment_name} pour la chambre ${entry.room_number}`} className="rounded-lg p-2 text-muted transition hover:bg-danger/10 hover:text-danger disabled:opacity-50"><Trash2 size={16} /></button>}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : <>
      {stats && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <button
            type="button"
            onClick={() => setStatusFilter('TOUS')}
            className={`rounded-2xl border p-4 text-left transition ${
              statusFilter === 'TOUS'
              ? 'border-accent bg-accent-4 ring-1 ring-accent/25'
                : 'border-base bg-white hover:border-strong'
            }`}
          >
            <p className="text-[10px] uppercase tracking-[0.18em] text-secondary">Total</p>
            <p className="mt-2 text-2xl font-bold text-primary">{stats.total || 0}</p>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'ASSIGNED' ? 'TOUS' : 'ASSIGNED')}
            className={`rounded-2xl border p-4 text-left transition ${
              statusFilter === 'ASSIGNED'
              ? 'border-info bg-info/10 ring-1 ring-info/20'
                : 'border-base bg-white hover:border-strong'
            }`}
          >
            <p className="text-[10px] uppercase tracking-[0.18em] text-secondary">Assignés</p>
            <p className="mt-2 text-2xl font-bold text-primary">{stats.assigned || 0}</p>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'BON' ? 'TOUS' : 'BON')}
            className={`rounded-2xl border p-4 text-left transition ${
              statusFilter === 'BON'
              ? 'border-success bg-success/10 ring-1 ring-success/20'
                : 'border-base bg-white hover:border-strong'
            }`}
          >
            <p className="text-[10px] uppercase tracking-[0.18em] text-secondary">Bon état</p>
            <p className="mt-2 text-2xl font-bold text-primary">
              {roomEquipments.filter(re => re.statut === 'BON').length || 0}
            </p>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'EN_PANNE' ? 'TOUS' : 'EN_PANNE')}
            className={`rounded-2xl border p-4 text-left transition ${
              statusFilter === 'EN_PANNE'
              ? 'border-danger bg-danger/10 ring-1 ring-danger/20'
                : 'border-base bg-white hover:border-strong'
            }`}
          >
            <p className="text-[10px] uppercase tracking-[0.18em] text-secondary">En panne</p>
            <p className="mt-2 text-2xl font-bold text-primary">
              {roomEquipments.filter(re => re.statut === 'EN_PANNE').length || 0}
            </p>
          </button>
        </div>
      )}
      {equipments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-strong bg-white py-14 text-center">
          <Wrench size={48} className="mx-auto mb-4 text-muted" />
          <p className="text-lg font-semibold text-primary">Aucun équipement trouvé</p>
          <p className="mt-2 text-sm text-secondary">Commencez par ajouter votre premier élément d’inventaire.</p>
          <button
            type="button"
            onClick={() => {
              setEditingEquipment(null);
              setIsEquipmentModalOpen(true);
            }}
            className="mt-5 inline-flex items-center gap-2 rounded-xl border border-amber-400/60 bg-amber-500/10 px-4 py-2 text-sm font-medium text-amber-300 transition hover:bg-amber-500/20"
          >
            <Plus size={16} />
            Ajouter un équipement
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredEquipments.map(eq => {
            const assigned = Array.from(groupedRoomEquipments.values()).filter(re => re.equipment_id === eq.id);
            const assignedCount = assigned.length;
            const assignedQuantity = assigned.reduce((total, item) => total + Number(item.quantite || 0), 0);
            const availableQuantity = Math.max(0, Number(eq.quantite || 0) - assignedQuantity);

            return (
              <div
                key={eq.id}
                className="group rounded-2xl border border-base bg-white p-5 shadow-soft-sm transition hover:-translate-y-0.5 hover:border-accent"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h4 className="truncate text-base font-semibold text-primary">{eq.nom}</h4>
                      {eq.code && (
                        <span className="rounded-full border border-base bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-secondary">
                          #{eq.code}
                        </span>
                      )}
                      {eq.is_consumable && (
                        <span className="rounded-full border border-success bg-success/10 px-1.5 py-0.5 text-[10px] font-medium text-success">
                          Consommable
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-secondary">Catégorie : {eq.categorie || 'Non catégorisé'}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-xs text-muted">Quantité totale enregistrée : {eq.quantite || 0} unité{Number(eq.quantite || 0) > 1 ? 's' : ''}</span>
                    </div>
                    <p className="mt-2 text-sm font-semibold text-accent">
                      Prix unitaire : {formatCurrency(Number(eq.prix_achat) || 0)}
                    </p>
                    {eq.description && (
                      <p className="mt-2 line-clamp-2 text-xs text-muted">{eq.description}</p>
                    )}
                  </div>

                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedEquipment(eq);
                        setIsAssignModalOpen(true);
                      }}
                      disabled={availableQuantity === 0}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-success bg-success/10 text-success transition hover:bg-success/20 disabled:cursor-not-allowed disabled:opacity-40"
                      title="Assigner à une chambre"
                      aria-label="Assigner à une chambre"
                    >
                      <Plus size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingEquipment(eq);
                        setIsEquipmentModalOpen(true);
                      }}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-info bg-info/10 text-info transition hover:bg-info/20"
                      title="Modifier"
                      aria-label="Modifier"
                    >
                      <Edit size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteClick(eq)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-danger bg-danger/10 text-danger transition hover:bg-danger/20"
                      title="Supprimer"
                      aria-label="Supprimer"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>

                <div className="mt-4 rounded-xl border border-base bg-surface-2 p-3">
                  <div className="mb-2 flex items-center justify-between text-xs text-secondary">
                    <span>Quantité affectée aux chambres</span>
                    <span className="font-semibold text-primary">{assignedQuantity} sur {Number(eq.quantite || 0)} unité{Number(eq.quantite || 0) > 1 ? 's' : ''}</span>
                  </div>
                  <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-white">
                    <div className="h-full rounded-full bg-success transition-all" style={{ width: `${Number(eq.quantite) > 0 ? Math.min(100, (assignedQuantity / Number(eq.quantite)) * 100) : 0}%` }} />
                  </div>
                  <p className={`mb-2 text-xs font-semibold ${availableQuantity > 0 ? 'text-success' : 'text-muted'}`}>
                    {availableQuantity} unité{availableQuantity > 1 ? 's' : ''} encore en stock, non affectée{availableQuantity > 1 ? 's' : ''}
                  </p>

                  {assignedCount > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {assigned.slice(0, 3).map(re => {
                        const room = rooms.find(r => r.id === re.room_id);
                        return (
                          <span
                            key={`${re.room_id}-${re.equipment_id}-${re.zone || 'CHAMBRE'}`}
                            className="rounded-lg border border-base bg-white px-2.5 py-1.5 text-xs text-secondary"
                          >
                            Chambre {room?.numero || `#${re.room_id}`} · {re.zone === 'SALLE_DE_BAIN' ? 'Salle de bain' : 'Chambre'} : <strong className="text-primary">{re.quantite} unité{re.quantite > 1 ? 's' : ''}</strong>
                          </span>
                        );
                      })}
                      {assignedCount > 3 && (
                        <span className="rounded-full bg-white px-2 py-1 text-[10px] font-medium text-secondary">
                          +{assignedCount - 3} autre{assignedCount - 3 > 1 ? 's' : ''} chambre{assignedCount - 3 > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-muted">Aucune chambre affectée</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      </>}

      {/* Modal d'assignation */}
      <AssignEquipmentModal
        isOpen={isAssignModalOpen}
        onClose={() => {
          setIsAssignModalOpen(false);
          setSelectedEquipment(null);
        }}
        equipment={selectedEquipment}
        rooms={rooms}
        availableQuantity={selectedEquipment ? Math.max(
          0,
          Number(selectedEquipment.quantite || 0) - Array.from(groupedRoomEquipments.values())
            .filter(item => item.equipment_id === selectedEquipment.id)
            .reduce((total, item) => total + Number(item.quantite || 0), 0)
        ) : 0}
        onAssign={handleAssign}
      />

      {/* Modal de création/modification */}
      <EquipmentFormModal
        isOpen={isEquipmentModalOpen}
        onClose={() => {
          setIsEquipmentModalOpen(false);
          setEditingEquipment(null);
        }}
        initialData={editingEquipment}
        categories={[]}
        onSave={handleSaveEquipment}
      />

      {/* Modal de confirmation de suppression */}
      {isDeleteModalOpen && equipmentToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-base bg-white p-6 shadow-soft-lg">
            <div className="text-center">
              <AlertCircle size={32} className="mx-auto mb-3 text-danger" />
              <h3 className="mb-2 font-bold text-primary">Confirmer la suppression</h3>
              <p className="text-sm text-secondary">
                Supprimer l'équipement <br />
                <strong className="text-primary">
                  {equipmentToDelete.nom}
                </strong>
              </p>
              <p className="mt-2 text-xs text-danger">
                ⚠️ Cette action est irréversible
              </p>
              <div className="flex gap-3 mt-4">
                <button
                  onClick={() => {
                    setIsDeleteModalOpen(false);
                    setEquipmentToDelete(null);
                  }}
                  className="flex-1 rounded-lg border border-base bg-white px-4 py-2 text-sm text-secondary transition hover:bg-surface-2"
                >
                  Annuler
                </button>
                <button
                  onClick={handleConfirmDelete}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-danger px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90"
                  disabled={isDeleting}
                >
                  {isDeleting ? (
                    <>
                      <Loader size={16} className="animate-spin" />
                      Suppression...
                    </>
                  ) : (
                    <>
                      <Trash2 size={16} />
                      Supprimer
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {pendingHistoryDelete && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" className="w-full max-w-sm rounded-2xl border border-base bg-white p-5 shadow-2xl sm:p-6">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-danger/10 text-danger"><Trash2 size={20} /></div>
            <h3 className="text-center text-lg font-bold text-primary">Supprimer cet événement ?</h3>
            <p className="mt-2 text-center text-sm text-secondary">
              {pendingHistoryDelete.equipment_name} · Chambre {pendingHistoryDelete.room_number} · {pendingHistoryDelete.quantite} unité{pendingHistoryDelete.quantite > 1 ? 's' : ''}
            </p>
              <p className="mt-2 text-center text-xs text-muted">
                {pendingHistoryDelete.action === 'RETOUR'
                  ? 'Le retour sera annulé : la quantité sera réaffectée à la chambre et retirée du stock hôtel, si le stock disponible le permet.'
                  : 'L’affectation sera annulée : la quantité encore présente dans la chambre sera retirée de celle-ci et réintégrée au stock hôtel.'}
              </p>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row">
              <button type="button" onClick={() => setPendingHistoryDelete(null)} disabled={isDeletingHistory} className="min-h-10 flex-1 rounded-xl border border-base px-4 text-sm font-medium text-secondary hover:bg-surface-2 disabled:opacity-50">Annuler</button>
              <button type="button" onClick={handleDeleteAssignmentHistory} disabled={isDeletingHistory} className="min-h-10 flex-1 rounded-xl bg-danger px-4 text-sm font-semibold text-white hover:bg-danger/90 disabled:opacity-50">{isDeletingHistory ? 'Suppression…' : 'Supprimer'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
