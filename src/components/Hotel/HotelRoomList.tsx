// hotel/RoomList.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { HousekeepingTask, Room, RoomEquipment, RoomMaintenance, RoomType, Reservation } from '../../types/hotel.types';
import {
  DoorOpen,
  Edit,
  Loader,
  Trash2,
  AlertTriangle,
  CheckCircle,
  Clock,
  Ban,
  Users,
  Home,
  Search,
  Filter,
  XCircle,
  Settings,
  Wrench,
  Brush,
  Eye,
  PackageCheck
} from 'lucide-react';
import { formatCurrency } from '../../utils/data';
import { RoomStatusModal } from './Modal/RoomStatusModal';
import { useRooms } from '../../hooks/useRooms';
import { useReservations } from '../../hooks/useReservations';
import { roomTypeService } from '../../services/room.service';
import { housekeepingService } from '../../services/housekeeping.service';
import { maintenanceService } from '../../services/maintenance.service';
import { useEquipment } from '../../hooks/useEquipment';
import AuthService from '../../services/authService';
import { isAdmin, isManager } from '../../utils/permissions';
import { toast } from 'react-hot-toast';

interface RoomListProps {
  rooms?: Room[];
  onEdit?: (room: Room) => void;
  onDelete?: (roomId: number) => void;
  onStatusChange?: (roomId: number, newStatus: string) => void;
  refreshTrigger?: number;
  onViewEquipment?: (room: Room) => void;
  onViewHousekeeping?: (room: Room) => void;
  onViewMaintenance?: (room: Room) => void;
}

export const RoomList: React.FC<RoomListProps> = ({ onEdit, onDelete, refreshTrigger, onViewEquipment, onViewHousekeeping, onViewMaintenance }) => {
  const {
    rooms,
    loading,
    error,
    updateRoomStatus,
    updateRoom,
    deleteRoom,
    refresh
  } = useRooms();

  const { reservations, loading: reservationsLoading } = useReservations();
  const {
    equipments: hotelEquipments,
    roomEquipments,
    loading: equipmentLoading,
    deleteRoomEquipment,
  } = useEquipment();
  const currentUser = AuthService.getCurrentUser();
  const canManageRoomEquipment = isAdmin(currentUser) || isManager(currentUser);

  const [roomTypes, setRoomTypes] = useState<RoomType[]>([]);
  const [activeHousekeepingTasks, setActiveHousekeepingTasks] = useState<HousekeepingTask[]>([]);
  const [activeMaintenanceByRoom, setActiveMaintenanceByRoom] = useState<Map<number, RoomMaintenance['statut']>>(new Map());
  const [loadingTypes, setLoadingTypes] = useState(true);
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);
  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [roomToDelete, setRoomToDelete] = useState<Room | null>(null);
  const [processingId, setProcessingId] = useState<number | null>(null);
  const [isNavigationModalOpen, setIsNavigationModalOpen] = useState(false);
  const [navigationRoom, setNavigationRoom] = useState<Room | null>(null);
  const [detailsRoom, setDetailsRoom] = useState<Room | null>(null);
  const [assignmentToRemove, setAssignmentToRemove] = useState<RoomEquipment | null>(null);
  const [isRemovingAssignment, setIsRemovingAssignment] = useState(false);

  // États pour la recherche et le filtrage
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('TOUS');
  const [filterType, setFilterType] = useState<string>('TOUS');
  const [filterFromDate, setFilterFromDate] = useState('');
  const [filterToDate, setFilterToDate] = useState('');

  const loadOperationalStatuses = useCallback(async () => {
    try {
      const [housekeepingToDo, housekeepingInProgress, maintenanceOpen, maintenanceInProgress] = await Promise.all([
        housekeepingService.getTasks({ statut: 'A_FAIRE' }),
        housekeepingService.getTasks({ statut: 'EN_COURS' }),
        maintenanceService.getMaintenances({ statut: 'OUVERT' }),
        maintenanceService.getMaintenances({ statut: 'EN_COURS' }),
      ]);

      setActiveHousekeepingTasks([...housekeepingToDo, ...housekeepingInProgress]);
      const maintenanceByRoom = new Map<number, RoomMaintenance['statut']>();
      maintenanceOpen.forEach((maintenance: RoomMaintenance) => {
        if (Number.isInteger(maintenance.room_id)) maintenanceByRoom.set(maintenance.room_id, 'OUVERT');
      });
      maintenanceInProgress.forEach((maintenance: RoomMaintenance) => {
        if (Number.isInteger(maintenance.room_id)) maintenanceByRoom.set(maintenance.room_id, 'EN_COURS');
      });
      setActiveMaintenanceByRoom(maintenanceByRoom);
    } catch (err) {
      console.error('❌ Erreur chargement des statuts opérationnels:', err);
    }
  }, []);

  const getHousekeepingTask = (roomId: number) => activeHousekeepingTasks
    .filter(task => task.room_id === roomId)
    .sort((a, b) => Number(b.statut === 'EN_COURS') - Number(a.statut === 'EN_COURS'))[0];

  // Get current or upcoming reservation for a room
  const getRoomReservation = (roomId: number): Reservation | null => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    // Find reservations for this room that are active or upcoming
    const roomReservations = reservations.filter(res => 
      res.room_id === roomId && 
      !['ANNULEE', 'NO_SHOW'].includes(res.statut) &&
      new Date(res.date_depart) >= today
    ).sort((a, b) => new Date(a.date_arrivee).getTime() - new Date(b.date_arrivee).getTime());
    
    return roomReservations.length > 0 ? roomReservations[0] : null;
  };

  const getPrimaryRoomStatus = (room: Room): Room['statut'] => {
    // These statuses are operational overlays; the room itself remains available.
    if (room.statut === 'MAINTENANCE' && activeMaintenanceByRoom.has(room.id)) return 'LIBRE';
    if (room.statut === 'NETTOYAGE' && getHousekeepingTask(room.id)) return 'LIBRE';
    return room.statut;
  };

  useEffect(() => {
    void loadOperationalStatuses();
  }, [loadOperationalStatuses, refreshTrigger]);

  // Charger les types de chambres
  useEffect(() => {
    const loadRoomTypes = async () => {
      try {
        const types = await roomTypeService.getRoomTypes();
        setRoomTypes(types);
      } catch (err) {
        console.error('❌ Erreur chargement types:', err);
      } finally {
        setLoadingTypes(false);
      }
    };
    loadRoomTypes();
  }, []);

  // Fonction pour obtenir le nom du type
  const getRoomTypeName = (room: Room) => {
    if (room.room_type?.nom) {
      return room.room_type.nom;
    }
    const type = roomTypes.find(t => t.id === room.room_type_id);
    return type?.nom || 'Type non défini';
  };

  // Charger les réservations pour afficher les dates dans les chambres réservées
  useEffect(() => {
    if (refreshTrigger !== undefined) {
      refresh();
    }
  }, [refresh, refreshTrigger]);

  useEffect(() => {
    const timer = window.setInterval(refresh, 60_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  // Filtrer les chambres
  const filteredRooms = rooms.filter(room => {
    // Recherche par numéro ou type
    const matchesSearch =
      room.numero.toLowerCase().includes(searchTerm.toLowerCase()) ||
      getRoomTypeName(room).toLowerCase().includes(searchTerm.toLowerCase());

    // Filtre par statut
    const matchesStatus = filterStatus === 'TOUS' || getPrimaryRoomStatus(room) === filterStatus;

    // Filtre par type
    const matchesType = filterType === 'TOUS' || room.room_type_id === Number(filterType);

    // Filtre par date de réservation
    let matchesDateRange = true;
    if (filterFromDate || filterToDate) {
      const roomReservation = getRoomReservation(room.id);
      if (roomReservation) {
        if (filterFromDate) {
          matchesDateRange = matchesDateRange && new Date(roomReservation.date_arrivee) >= new Date(filterFromDate);
        }
        if (filterToDate) {
          matchesDateRange = matchesDateRange && new Date(roomReservation.date_depart) <= new Date(filterToDate);
        }
      } else {
        // If no reservation and date filter is set, exclude this room
        matchesDateRange = false;
      }
    }

    return matchesSearch && matchesStatus && matchesType && matchesDateRange;
  });
  const detailsAssignments = detailsRoom
    ? roomEquipments.filter((item) => item.room_id === detailsRoom.id)
    : [];
  const detailsAssignedQuantity = detailsAssignments.reduce((sum, item) => sum + Number(item.quantite || 0), 0);

  // Statistiques des chambres
  const stats = {
    total: rooms.length,
    libre: rooms.filter(r => getPrimaryRoomStatus(r) === 'LIBRE').length,
    occupee: rooms.filter(r => getPrimaryRoomStatus(r) === 'OCCUPEE').length,
    reservee: rooms.filter(r => getPrimaryRoomStatus(r) === 'RESERVEE').length,
    maintenance: rooms.filter(r => getPrimaryRoomStatus(r) === 'MAINTENANCE').length,
  };

  // Gestion du changement de statut
  const handleStatusChange = async (roomId: number, newStatus: string) => {
    try {
      setProcessingId(roomId);
      await updateRoomStatus(roomId, newStatus);
    } catch (error) {
      console.error('❌ Erreur changement statut:', error);
    } finally {
      setProcessingId(null);
    }
  };

  // Gestion de l'édition
  const handleEdit = (room: Room) => {
    if (onEdit) {
      onEdit(room);
    } else {
      setSelectedRoom(room);
      setIsStatusModalOpen(true);
    }
  };

  // Gestion de la suppression
  const handleDeleteClick = (room: Room) => {
    setRoomToDelete(room);
    setIsDeleteModalOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!roomToDelete) return;

    try {
      setProcessingId(roomToDelete.id);
      await deleteRoom(roomToDelete.id);

      if (onDelete) {
        onDelete(roomToDelete.id);
      }

      setIsDeleteModalOpen(false);
      setRoomToDelete(null);
    } catch (error) {
      console.error('❌ Erreur lors de la suppression:', error);
    } finally {
      setProcessingId(null);
    }
  };

  const handleRemoveRoomAssignment = async () => {
    if (!assignmentToRemove) return;
    setIsRemovingAssignment(true);
    try {
      await deleteRoomEquipment(assignmentToRemove.id);
      toast.success(`${assignmentToRemove.quantite} unité${assignmentToRemove.quantite > 1 ? 's' : ''} retirée${assignmentToRemove.quantite > 1 ? 's' : ''} de la chambre et retournée${assignmentToRemove.quantite > 1 ? 's' : ''} au stock.`);
      setAssignmentToRemove(null);
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Impossible de retourner cet équipement au stock.');
    } finally {
      setIsRemovingAssignment(false);
    }
  };

  // Gestion du statut via modal
  const handleModalStatusChange = async (newStatus: string) => {
    if (!selectedRoom) return;
    try {
      await updateRoomStatus(selectedRoom.id, newStatus);
      setIsStatusModalOpen(false);
      setSelectedRoom(null);
    } catch (error) {
      console.error('❌ Erreur changement statut via modal:', error);
    }
  };

  // Réinitialiser les filtres
  const resetFilters = () => {
    setSearchTerm('');
    setFilterStatus('TOUS');
    setFilterType('TOUS');
    setFilterFromDate('');
    setFilterToDate('');
  };

  // Gestion du clic sur une chambre - ouvrir le modal de navigation
  const handleRoomClick = (room: Room) => {
    setNavigationRoom(room);
    setIsNavigationModalOpen(true);
  };

  // Gestion de la navigation vers les différentes sections
  const handleNavigation = (destination: 'equipment' | 'maintenance' | 'housekeeping') => {
    if (!navigationRoom) return;

    switch (destination) {
      case 'equipment':
        onViewEquipment?.(navigationRoom);
        break;
      case 'maintenance':
        onViewMaintenance?.(navigationRoom);
        break;
      case 'housekeeping':
        onViewHousekeeping?.(navigationRoom);
        break;
    }

    setIsNavigationModalOpen(false);
    setNavigationRoom(null);
  };

  // Affichage du chargement
  if (loading || loadingTypes) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader size={32} className="animate-spin text-accent" />
        <span className="ml-3 text-muted">Chargement des chambres...</span>
      </div>
    );
  }

  // Affichage de l'erreur
  if (error) {
    return (
      <div className="bg-danger/10 border border-danger/20 rounded-lg p-4 text-danger">
        <p>❌ {error}</p>
        <button
          onClick={() => window.location.reload()}
          className="mt-2 text-sm underline hover:no-underline"
        >
          Réessayer
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* En-tête avec statistiques */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-surface rounded-lg p-3 text-center border border-base">
          <div className="text-2xl font-bold text-primary">{stats.total}</div>
          <div className="text-xs text-muted">Total</div>
        </div>
        <div className="bg-success/10 rounded-lg p-3 text-center border border-success/20">
          <div className="text-2xl font-bold text-success">{stats.libre}</div>
          <div className="text-xs text-muted">Libres</div>
        </div>
        <div className="bg-accent/10 rounded-lg p-3 text-center border border-accent/20">
          <div className="text-2xl font-bold text-accent">{stats.occupee}</div>
          <div className="text-xs text-muted">Occupées</div>
        </div>
        <div className="bg-warning/10 rounded-lg p-3 text-center border border-warning/20">
          <div className="text-2xl font-bold text-warning">{stats.reservee}</div>
          <div className="text-xs text-muted">Réservées</div>
        </div>
        <div className="bg-danger/10 rounded-lg p-3 text-center border border-danger/20">
          <div className="text-2xl font-bold text-danger">{stats.maintenance}</div>
          <div className="text-xs text-muted">Maintenance</div>
        </div>
      </div>

      {/* Barre de recherche et filtres */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1 relative">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="text"
            placeholder="Rechercher par numéro ou type..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-base bg-surface text-primary placeholder-muted focus:border-accent focus:ring-2 focus:ring-accent/20 transition-all"
          />
        </div>

        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="px-4 py-2.5 rounded-lg border border-base bg-surface text-primary focus:border-accent focus:ring-2 focus:ring-accent/20 transition-all"
        >
          <option value="TOUS">Tous les statuts</option>
          <option value="LIBRE">Libre</option>
          <option value="OCCUPEE">Occupée</option>
          <option value="RESERVEE">Réservée</option>
          <option value="NETTOYAGE">En nettoyage</option>
          <option value="MAINTENANCE">En maintenance</option>
          <option value="HORS_SERVICE">Hors service</option>
        </select>

        <select
          value={filterType}
          onChange={(e) => setFilterType(e.target.value)}
          className="px-4 py-2.5 rounded-lg border border-base bg-surface text-primary focus:border-accent focus:ring-2 focus:ring-accent/20 transition-all"
        >
          <option value="TOUS">Tous les types</option>
          {roomTypes.map(type => (
            <option key={type.id} value={type.id}>{type.nom}</option>
          ))}
        </select>

        <input
          type="date"
          value={filterFromDate}
          onChange={(e) => setFilterFromDate(e.target.value)}
          className="px-4 py-2.5 rounded-lg border border-base bg-surface text-primary focus:border-accent focus:ring-2 focus:ring-accent/20 transition-all"
          placeholder="Date début"
        />

        <input
          type="date"
          value={filterToDate}
          onChange={(e) => setFilterToDate(e.target.value)}
          className="px-4 py-2.5 rounded-lg border border-base bg-surface text-primary focus:border-accent focus:ring-2 focus:ring-accent/20 transition-all"
          placeholder="Date fin"
        />

        {(searchTerm || filterStatus !== 'TOUS' || filterType !== 'TOUS' || filterFromDate || filterToDate) && (
          <button
            onClick={resetFilters}
            className="px-4 py-2.5 rounded-lg border border-base hover:bg-surface-2 transition-colors flex items-center gap-2"
          >
            <XCircle size={18} />
            Réinitialiser
          </button>
        )}

        <button
          onClick={() => {
            refresh();
            void loadOperationalStatuses();
          }}
          className="px-4 py-2.5 rounded-lg btn-primary flex items-center gap-2"
        >
          <Loader size={18} className={loading ? 'animate-spin' : ''} />
          Actualiser
        </button>
      </div>

      {/* Liste des chambres */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-primary font-semibold">Liste des chambres</h3>
          <span className="text-muted text-sm">
            {filteredRooms.length} chambre{filteredRooms.length > 1 ? 's' : ''}
            {rooms.length !== filteredRooms.length && ` (sur ${rooms.length})`}
          </span>
        </div>

        {filteredRooms.length === 0 ? (
          <div className="text-center py-12 bg-surface rounded-lg border border-base">
            <Home size={48} className="mx-auto text-muted/30 mb-3" />
            <p className="text-muted">Aucune chambre trouvée</p>
            {(searchTerm || filterStatus !== 'TOUS' || filterType !== 'TOUS' || filterFromDate || filterToDate) && (
              <button
                onClick={resetFilters}
                className="mt-2 text-accent text-sm underline hover:no-underline"
              >
                Réinitialiser les filtres
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredRooms.map(room => {
              const typeName = getRoomTypeName(room);
              const isProcessing = processingId === room.id;
              const primaryStatus = getPrimaryRoomStatus(room);
              const housekeepingTask = getHousekeepingTask(room.id);

              return (
                <div
                  key={room.id}
                  className="card card-gold-hover p-5 cursor-pointer"
                  onClick={() => handleRoomClick(room)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      handleRoomClick(room);
                    }
                  }}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      <h4 className="text-primary font-semibold text-lg">
                        Chambre {room.numero}
                      </h4>
                      <p className="text-muted text-sm">
                        {typeName}
                        {room.capacite && ` • ${room.capacite} pers.`}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <span className={`px-2.5 py-1 rounded-full text-xs font-medium border ${statusColors[primaryStatus] || ''}`}>
                        {statusLabels[primaryStatus] || primaryStatus}
                      </span>
                      {housekeepingTask && (
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-medium border ${housekeepingTask.statut === 'EN_COURS' ? 'bg-info/10 text-info border-info/20' : 'bg-warning/10 text-warning border-warning/20'}`}
                          title={housekeepingTask.statut === 'EN_COURS' ? 'Ménage en cours' : 'Ménage à faire'}
                        >
                          <Brush size={12} className="inline mr-1" aria-hidden="true" />
                          {housekeepingTask.statut === 'EN_COURS' ? 'Nettoyage en cours' : 'Ménage à faire'}
                        </span>
                      )}
                      {activeMaintenanceByRoom.has(room.id) && (
                        <span
                          className="px-2.5 py-1 rounded-full text-xs font-medium border bg-danger/10 text-danger border-danger/20"
                          title={activeMaintenanceByRoom.get(room.id) === 'EN_COURS' ? 'Maintenance en cours' : 'Maintenance à faire'}
                        >
                          <Wrench size={12} className="inline mr-1" aria-hidden="true" />
                          {activeMaintenanceByRoom.get(room.id) === 'EN_COURS' ? 'Maintenance en cours' : 'Maintenance à faire'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 pt-4 border-t border-base">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-accent font-bold text-lg">
                          {formatCurrency(room.prix_nuit || 0)}
                        </span>
                        <span className="text-muted text-sm font-normal ml-1">/nuit</span>
                      </div>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setDetailsRoom(room);
                          }}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-info/30 bg-info/5 text-info transition hover:bg-info/15 focus:outline-none focus:ring-2 focus:ring-info/30"
                          title={`Voir les détails de la chambre ${room.numero}`}
                          aria-label={`Voir les détails de la chambre ${room.numero}`}
                        >
                          <Eye size={17} />
                        </button>
                        {/* Bouton Modifier */}
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            handleEdit(room);
                          }}
                          className="p-2 rounded-lg hover:bg-accent/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                          title="Modifier"
                          disabled={isProcessing}
                        >
                          <Edit size={16} className="text-accent" />
                        </button>

                        {/* Bouton Supprimer */}
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            handleDeleteClick(room);
                          }}
                          className="p-2 rounded-lg hover:bg-danger/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                          title="Supprimer"
                          disabled={isProcessing}
                        >
                          <Trash2 size={16} className="text-danger" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Status Modal */}
      {selectedRoom && (
        <RoomStatusModal
          isOpen={isStatusModalOpen}
          onClose={() => {
            setIsStatusModalOpen(false);
            setSelectedRoom(null);
          }}
          room={selectedRoom}
          onStatusChange={handleModalStatusChange}
        />
      )}

      {detailsRoom && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => setDetailsRoom(null)}>
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="room-details-title"
            className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-base bg-white shadow-2xl sm:max-h-[88vh] sm:rounded-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-start justify-between border-b border-base bg-[#f8f6f1] px-4 py-5 sm:px-6">
              <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent/10 text-accent sm:h-14 sm:w-14">
                  <DoorOpen size={25} />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">Fiche de chambre</p>
                  <h3 id="room-details-title" className="mt-0.5 truncate text-xl font-bold text-primary sm:text-2xl">Chambre {detailsRoom.numero}</h3>
                  <p className="mt-0.5 truncate text-sm text-secondary">{getRoomTypeName(detailsRoom)}</p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className={`max-w-24 rounded-full border px-2 py-1 text-center text-[10px] font-semibold leading-tight sm:max-w-none sm:px-3 sm:text-xs ${statusColors[getPrimaryRoomStatus(detailsRoom)] || 'border-base bg-white text-secondary'}`}>
                  {statusLabels[getPrimaryRoomStatus(detailsRoom)] || getPrimaryRoomStatus(detailsRoom)}
                </span>
                <button type="button" onClick={() => setDetailsRoom(null)} aria-label="Fermer" className="rounded-xl p-2 text-muted transition hover:bg-white hover:text-primary">
                  <XCircle size={19} />
                </button>
              </div>
            </div>

            <div className="space-y-5 p-4 sm:p-6">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
                <div className="rounded-2xl border border-base bg-white p-3 sm:p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Capacité</p>
                  <p className="mt-1 text-base font-bold text-primary sm:text-lg">{detailsRoom.capacite ?? '—'}<span className="ml-1 text-xs font-medium text-secondary">pers.</span></p>
                </div>
                <div className="rounded-2xl border border-base bg-white p-3 sm:p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Étage</p>
                  <p className="mt-1 text-base font-bold text-primary sm:text-lg">{detailsRoom.etage ?? '—'}</p>
                </div>
                <div className="col-span-2 rounded-2xl border border-accent/20 bg-accent/5 p-3 sm:col-span-1 sm:p-4">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-secondary">Tarif par nuit</p>
                  <p className="mt-1 text-base font-bold text-accent sm:text-lg">{formatCurrency(detailsRoom.prix_nuit || 0)}</p>
                </div>
              </div>

              <section className="overflow-hidden rounded-2xl border border-base bg-white">
                <div className="flex flex-col gap-2 border-b border-base bg-surface-2/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                  <div>
                    <h4 className="font-semibold text-primary">Équipements affectés</h4>
                    <p className="mt-0.5 text-xs text-muted">Répartition par emplacement dans la chambre.</p>
                  </div>
                  <span className="self-start rounded-full bg-white px-3 py-1 text-xs font-semibold text-accent shadow-sm sm:self-auto">
                    {detailsAssignedQuantity} unité{detailsAssignedQuantity > 1 ? 's' : ''} · {detailsAssignments.length} ligne{detailsAssignments.length > 1 ? 's' : ''}
                  </span>
                </div>
                {equipmentLoading ? (
                  <div className="flex items-center justify-center gap-2 p-8 text-sm text-muted"><Loader size={16} className="animate-spin" /> Chargement des équipements...</div>
                ) : detailsAssignments.length === 0 ? (
                  <div className="p-7 text-center sm:p-9">
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-surface-2 text-muted"><Wrench size={19} /></div>
                    <p className="mt-3 text-sm font-medium text-primary">Aucun équipement affecté</p>
                    <p className="mt-1 text-xs text-muted">Les équipements ajoutés apparaîtront ici.</p>
                  </div>
                ) : (
                  <div className="space-y-4 p-3 sm:p-4">
                    {(['CHAMBRE', 'SALLE_DE_BAIN'] as const).map((zone) => {
                      const zoneAssignments = detailsAssignments.filter((item) => (item.zone || 'CHAMBRE') === zone);
                      if (zoneAssignments.length === 0) return null;
                      return (
                        <div key={zone}>
                          <div className="mb-2 flex items-center gap-2 px-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                            <h5 className="text-xs font-semibold uppercase tracking-wider text-secondary">{zone === 'CHAMBRE' ? 'Dans la chambre' : 'Salle de bain'}</h5>
                          </div>
                          <div className="grid gap-2 sm:grid-cols-2">
                            {zoneAssignments.map((item) => {
                              const equipment = hotelEquipments.find((entry) => entry.id === item.equipment_id);
                              return (
                                <article key={item.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-base bg-white p-3 transition hover:border-accent/40">
                                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent"><Wrench size={17} /></div>
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-semibold text-primary">{equipment?.nom || item.equipment?.nom || `Équipement #${item.equipment_id}`}</p>
                                    <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${item.statut === 'BON' ? 'bg-success/10 text-success' : item.statut === 'EN_PANNE' ? 'bg-danger/10 text-danger' : 'bg-surface-2 text-secondary'}`}>
                                      {item.statut.replace('_', ' ')}
                                    </span>
                                  </div>
                                  <div className="shrink-0 text-right">
                                    <p className="text-base font-bold text-primary">{item.quantite}</p>
                                    <p className="text-[10px] text-muted">unité{item.quantite > 1 ? 's' : ''}</p>
                                  </div>
                                  {canManageRoomEquipment && <button type="button" onClick={() => setAssignmentToRemove(item)} aria-label={`Retourner ${equipment?.nom || 'cet équipement'} au stock`} title="Retirer de la chambre et retourner au stock" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-danger/10 hover:text-danger"><Trash2 size={16} /></button>}
                                </article>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <div className="flex flex-col-reverse gap-2 border-t border-base pt-4 sm:flex-row sm:justify-end">
                <button type="button" onClick={() => setDetailsRoom(null)} className="min-h-11 w-full rounded-xl border border-base px-4 text-sm font-medium text-secondary hover:bg-surface-2 sm:w-auto">Fermer</button>
                {onViewEquipment && <button type="button" onClick={() => { onViewEquipment(detailsRoom); setDetailsRoom(null); }} className="min-h-11 w-full rounded-xl bg-accent px-4 text-sm font-semibold text-white hover:bg-amber-800 sm:w-auto">Gérer les équipements</button>}
              </div>
            </div>
          </section>
        </div>
      )}

      {assignmentToRemove && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" className="w-full max-w-sm rounded-2xl border border-base bg-white p-5 shadow-2xl sm:p-6">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-accent/10 text-accent"><PackageCheck size={21} /></div>
            <h3 className="text-center text-lg font-bold text-primary">Retourner au stock ?</h3>
            <p className="mt-2 text-center text-sm text-secondary">
              {hotelEquipments.find((entry) => entry.id === assignmentToRemove.equipment_id)?.nom || 'Équipement'} · Chambre {detailsRoom?.numero} · {assignmentToRemove.quantite} unité{assignmentToRemove.quantite > 1 ? 's' : ''}
            </p>
            <p className="mt-2 text-center text-xs text-muted">L’équipement sera retiré de cette chambre et sa quantité sera réintégrée au stock hôtel.</p>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row">
              <button type="button" onClick={() => setAssignmentToRemove(null)} disabled={isRemovingAssignment} className="min-h-10 flex-1 rounded-xl border border-base px-4 text-sm font-medium text-secondary hover:bg-surface-2 disabled:opacity-50">Annuler</button>
              <button type="button" onClick={handleRemoveRoomAssignment} disabled={isRemovingAssignment} className="min-h-10 flex-1 rounded-xl bg-accent px-4 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-50">{isRemovingAssignment ? 'Retour en cours…' : 'Confirmer le retour'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {isDeleteModalOpen && roomToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black backdrop-blur-sm animate-fade-in">
          <div className="bg dark:bg-surface-2 rounded-2xl p-6 max-w-md w-full mx-4 shadow-2xl border border-base-light dark:border-base-dark animate-scale-in">
            <div className="text-center">
              {/* Icône d'avertissement */}
              <div className="w-16 h-16 rounded-full bg-danger/10 dark:bg-danger/20 flex items-center justify-center mx-auto mb-4">
                <AlertTriangle size={32} className="text-danger" />
              </div>

              <h3 className="text-xl font-bold text-primary-dark dark:text-primary-light mb-2">
                Confirmer la suppression
              </h3>

              <p className="text-muted dark:text-muted-light text-sm mb-2">
                Êtes-vous sûr de vouloir supprimer la <strong className="text-primary-dark dark:text-primary-light">Chambre {roomToDelete.numero}</strong> ?
              </p>
              <p className="text-danger/80 dark:text-danger/70 text-xs">
                ⚠️ Cette action est irréversible et supprimera toutes les données associées.
              </p>

              <div className="mt-6 flex flex-col sm:flex-row gap-3">
                {/* Bouton Annuler */}
                <button
                  onClick={() => {
                    setIsDeleteModalOpen(false);
                    setRoomToDelete(null);
                  }}
                  className="flex-1 px-4 py-2.5 rounded-lg border border-base-light dark:border-base-dark text-primary-dark dark:text-primary-light font-medium text-sm hover:bg-surface-2 dark:hover:bg-surface-3 transition-all duration-300"
                  disabled={processingId === roomToDelete.id}
                >
                  Annuler
                </button>

                {/* Bouton Supprimer */}
                <button
                  onClick={handleConfirmDelete}
                  className="flex-1 px-4 py-2.5 rounded-lg bg-danger hover:bg-danger/90 dark:bg-danger-dark dark:hover:bg-danger-dark/90 text-white font-medium text-sm transition-all duration-300 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={processingId === roomToDelete.id}
                >
                  {processingId === roomToDelete.id ? (
                    <>
                      <Loader size={16} className="animate-spin" />
                      Suppression...
                    </>
                  ) : (
                    <>
                      <Trash2 size={16} />
                      Supprimer définitivement
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Navigation Modal */}
      {isNavigationModalOpen && navigationRoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black backdrop-blur-sm animate-fade-in">
          <div className="bg dark:bg-surface-2 rounded-2xl p-6 max-w-md w-full mx-4 shadow-2xl border border-base-light dark:border-base-dark animate-scale-in">
            <div className="text-center">
              <h3 className="text-xl font-bold text-primary mb-4">
                Chambre {navigationRoom.numero}
              </h3>
              <p className="text-muted text-sm mb-6">
                Que souhaitez-vous faire ?
              </p>

              <div className="space-y-3">
                <button
                  onClick={() => handleNavigation('equipment')}
                  className="w-full px-4 py-3 rounded-lg border border-base hover:bg-accent/10 transition-colors flex items-center gap-3"
                >
                  <Settings size={20} className="text-accent" />
                  <span className="text-primary font-medium">Équipement</span>
                </button>

                <button
                  onClick={() => handleNavigation('maintenance')}
                  className="w-full px-4 py-3 rounded-lg border border-base hover:bg-danger/10 transition-colors flex items-center gap-3"
                >
                  <Wrench size={20} className="text-danger" />
                  <span className="text-primary font-medium">Maintenance</span>
                </button>

                <button
                  onClick={() => handleNavigation('housekeeping')}
                  className="w-full px-4 py-3 rounded-lg border border-base hover:bg-info/10 transition-colors flex items-center gap-3"
                >
                  <Brush size={20} className="text-info" />
                  <span className="text-primary font-medium">Ménage</span>
                </button>
              </div>

              <div className="mt-6">
                <button
                  onClick={() => {
                    setIsNavigationModalOpen(false);
                    setNavigationRoom(null);
                  }}
                  className="w-full px-4 py-2.5 rounded-lg border border-base text-primary font-medium hover:bg-surface-2 transition-colors"
                >
                  Annuler
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Styles CSS pour les animations */}
      <style>{`
        @keyframes fade-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes scale-in {
          from { 
            opacity: 0;
            transform: scale(0.95);
          }
          to { 
            opacity: 1;
            transform: scale(1);
          }
        }
        .animate-fade-in {
          animation: fade-in 0.2s ease-out;
        }
        .animate-scale-in {
          animation: scale-in 0.2s ease-out;
        }
      `}</style>
    </div>
  );
};

// Status colors
const statusColors: Record<string, string> = {
  LIBRE: 'bg-success/10 text-success border-success/20',
  OCCUPEE: 'bg-accent/10 text-accent border-accent/20',
  RESERVEE: 'bg-warning/10 text-warning border-warning/20',
  NETTOYAGE: 'bg-info/10 text-info border-info/20',
  MAINTENANCE: 'bg-danger/10 text-danger border-danger/20',
  HORS_SERVICE: 'bg-muted/10 text-muted border-muted/20',
};

const statusLabels: Record<string, string> = {
  LIBRE: 'Libre',
  OCCUPEE: 'Occupée',
  RESERVEE: 'Réservée',
  NETTOYAGE: 'A nettoyer',
  MAINTENANCE: 'Maintenance',
  HORS_SERVICE: 'Hors service',
};
