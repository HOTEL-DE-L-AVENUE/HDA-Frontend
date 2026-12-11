// components/Hotel/MaintenanceManager.tsx
import React, { useState, useEffect } from 'react';
import { RoomMaintenance, Equipment, Room } from '../../types/hotel.types';
import { formatDate } from '../../utils/data';
import { 
  Wrench, 
  Plus, 
  Check, 
  Clock, 
  AlertTriangle, 
  Loader, 
  AlertCircle, 
  Trash2,
  Edit,
  X,
  Eye,
  CalendarDays,
  MapPin,
  Package,
  UserRound,
  Coins
} from 'lucide-react';
import { useMaintenance } from '../../hooks/useMaintenance';
import { useRooms } from '../../hooks/useRooms';
import { useEquipment } from '../../hooks/useEquipment';

import { toast } from 'react-hot-toast';
import { maintenanceWorkerService, MaintenanceWorkerFormData } from '../../services/maintenanceWorker.service';
import { MaintenanceWorker } from '../../types/hotel.types';
import { MaintenanceFormModal } from './Modal/MaintenanceFormModal';
import { WorkerFormModal } from './Modal/WorkerFormModal';
import { Modal } from '../Modal';

interface MaintenanceManagerProps { initialRoomId?: number | null; onMaintenanceCompleted?: () => void; }

export const MaintenanceManager: React.FC<MaintenanceManagerProps> = ({ initialRoomId = null, onMaintenanceCompleted }) => {
  const { 
    maintenances, 
    stats, 
    loading, 
    error,
    loadAll,
    createMaintenance,
    updateMaintenance,
    updateStatus,
    deleteMaintenance
  } = useMaintenance();

  const { rooms, loadRooms } = useRooms();
  const { equipments, loadEquipments } = useEquipment();
  const [workers, setWorkers] = useState<MaintenanceWorker[]>([]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedMaintenance, setSelectedMaintenance] = useState<RoomMaintenance | null>(null);
  const [maintenanceToView, setMaintenanceToView] = useState<RoomMaintenance | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [maintenanceToDelete, setMaintenanceToDelete] = useState<RoomMaintenance | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [filterStatus, setFilterStatus] = useState<string>('TOUS');
  const [filterType, setFilterType] = useState<string>('TOUS');
  const [historyFrom, setHistoryFrom] = useState('');
  const [historyTo, setHistoryTo] = useState('');
  const [isWorkerModalOpen, setIsWorkerModalOpen] = useState(false);
  useEffect(() => {
    if (initialRoomId) {
      setSelectedMaintenance(null);
      setIsModalOpen(true);
    }
  }, [initialRoomId]);

  // Charger les données
  useEffect(() => {
    loadAll();
    loadRooms();
    loadEquipments();
    maintenanceWorkerService.getWorkers().then(setWorkers).catch(() => setWorkers([]));
  }, []);

  // Filtrer les maintenances
  const filteredMaintenances = maintenances.filter(m => {
    const matchesStatus = filterStatus === 'TOUS' || m.statut === filterStatus;
    const matchesType = filterType === 'TOUS' || m.type_intervention === filterType;
    const date = (m.finish_date || m.date_resolution || m.date_declaration || '').slice(0, 10);
    return matchesStatus && matchesType && (!historyFrom || date >= historyFrom) && (!historyTo || date <= historyTo);
  });

  // Gestion de la suppression
  const handleDeleteClick = (maintenance: RoomMaintenance) => {
    setMaintenanceToDelete(maintenance);
    setIsDeleteModalOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!maintenanceToDelete) return;
    
    setIsDeleting(true);
    try {
      await deleteMaintenance(maintenanceToDelete.id);
      toast.success('Maintenance supprimée avec succès');
      setIsDeleteModalOpen(false);
      setMaintenanceToDelete(null);
      await loadAll();
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Erreur lors de la suppression');
    } finally {
      setIsDeleting(false);
    }
  };

  // Gestion du statut
  const handleStatusChange = async (id: number, statut: string) => {
    try {
      const maintenance = maintenances.find(m => m.id === id);
      if (!maintenance) return;

      await updateStatus(id, statut);
      
      if (['TERMINE', 'ANNULE'].includes(statut)) onMaintenanceCompleted?.();
      
      toast.success(`Statut mis à jour: ${statut}`);
      await loadAll();
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Erreur lors de la mise à jour');
    }
  };

  // Gestion de la sauvegarde
  const handleSave = async (data: any) => {
    try {
      if (selectedMaintenance) {
        await updateMaintenance(selectedMaintenance.id, data);
        toast.success('Maintenance modifiée avec succès');
      } else {
        await createMaintenance(data);
        toast.success('Maintenance créée avec succès');
        
      }
      setIsModalOpen(false);
      setSelectedMaintenance(null);
      await loadAll();
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Erreur lors de la sauvegarde');
    }
  };

  const handleCreateWorker = async (data: MaintenanceWorkerFormData) => {
    try {
      const worker = await maintenanceWorkerService.createWorker(data);
      setWorkers((current) => [...current, worker]);
      setIsWorkerModalOpen(false);
      toast.success('Ouvrier ajouté');
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Erreur lors de l’ajout de l’ouvrier');
    }
  };

  const getStatusBadge = (statut: string) => {
    const colors: Record<string, string> = {
      OUVERT: 'bg-red-500/20 text-red-400',
      EN_COURS: 'bg-yellow-500/20 text-yellow-400',
      TERMINE: 'bg-emerald-500/20 text-emerald-400',
      ANNULE: 'bg-gray-500/20 text-gray-400'
    };
    const labels: Record<string, string> = {
      OUVERT: '🔴 Ouvert',
      EN_COURS: '🟡 En cours',
      TERMINE: '✅ Terminé',
      ANNULE: '⛔ Annulé'
    };
    return (
      <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${colors[statut] || colors.OUVERT}`}>
        {labels[statut] || statut}
      </span>
    );
  };

  const getTypeBadge = (type: string) => {
    const colors: Record<string, string> = {
      PLOMBERIE: 'bg-blue-500/20 text-blue-400',
      ELECTRICITE: 'bg-yellow-500/20 text-yellow-400',
      MACONNERIE: 'bg-orange-500/20 text-orange-400',
      CLIMATISATION: 'bg-cyan-500/20 text-cyan-400',
      AUTRE: 'bg-gray-500/20 text-gray-400'
    };
    const labels: Record<string, string> = {
      PLOMBERIE: 'Plomberie',
      ELECTRICITE: 'Électricité',
      MACONNERIE: 'Maçonnerie',
      CLIMATISATION: 'Climatisation',
      AUTRE: 'Autres'
    };
    return (
      <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${colors[type] || colors.AUTRE}`}>
        {labels[type] || type}
      </span>
    );
  };

  const displayedMaintenanceProducts = (value: RoomMaintenance['materials_used']) => {
    let items: any = value || [];
    if (typeof items === 'string') {
      try { items = JSON.parse(items); } catch { items = []; }
    }
    return Array.isArray(items) ? items : [];
  };

  // Affichage du chargement
  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader size={32} className="animate-spin text-accent" />
        <span className="ml-3 text-muted">Chargement des maintenances...</span>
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
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-white font-semibold text-lg">🔧 Gestion des maintenances</h3>
          <p className="text-gray-400 text-sm">
            {maintenances.length} intervention{maintenances.length > 1 ? 's' : ''} au total
          </p>
        </div>
        <button
          onClick={() => {
            setSelectedMaintenance(null);
            setIsModalOpen(true);
          }}
          className="flex items-center gap-2 px-4 py-2.5 bg-accent text-black rounded-xl hover:bg-accent-2 transition font-medium"
        >
          <Plus size={18} />
          Nouvelle intervention
        </button>
        <button onClick={() => setIsWorkerModalOpen(true)} className="px-4 py-2.5 border border-accent/40 text-accent rounded-xl text-sm">Ouvriers</button>
      </div>

      {/* Statistiques */}
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-gray-900 border border-gray-700 rounded-xl p-4 text-center">
            <p className="text-gray-400 text-xs">Total</p>
            <p className="text-white font-bold text-xl">{stats.total || 0}</p>
          </div>
          <div className="bg-red-900/20 border border-red-800/30 rounded-xl p-4 text-center">
            <p className="text-gray-400 text-xs">Ouvertes</p>
            <p className="text-red-400 font-bold text-xl">{stats.ouvert || 0}</p>
          </div>
          <div className="bg-yellow-900/20 border border-yellow-800/30 rounded-xl p-4 text-center">
            <p className="text-gray-400 text-xs">En cours</p>
            <p className="text-yellow-400 font-bold text-xl">{stats.en_cours || 0}</p>
          </div>
          <div className="bg-emerald-900/20 border border-emerald-800/30 rounded-xl p-4 text-center">
            <p className="text-gray-400 text-xs">Terminées</p>
            <p className="text-emerald-400 font-bold text-xl">{stats.termine || 0}</p>
          </div>
        </div>
      )}

      {/* Filtres */}
      <div className="flex flex-wrap gap-3">
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="px-4 py-2.5 bg-gray-900 border border-gray-700 rounded-xl text-white focus:outline-none focus:border-accent text-sm"
        >
          <option value="TOUS">Tous les statuts</option>
          <option value="OUVERT">Ouvert</option>
          <option value="EN_COURS">En cours</option>
          <option value="TERMINE">Terminé</option>
          <option value="ANNULE">Annulé</option>
        </select>
        <select
          value={filterType}
          onChange={(e) => setFilterType(e.target.value)}
          className="px-4 py-2.5 bg-gray-900 border border-gray-700 rounded-xl text-white focus:outline-none focus:border-accent text-sm"
        >
          <option value="TOUS">Tous les types</option>
          <option value="PLOMBERIE">Plomberie</option>
          <option value="ELECTRICITE">Électricité</option>
          <option value="MACONNERIE">Maçonnerie</option>
          <option value="CLIMATISATION">Climatisation</option>
          <option value="AUTRE">Autres</option>
        </select>
        <input type="date" value={historyFrom} onChange={(e) => setHistoryFrom(e.target.value)} className="px-3 py-2 bg-gray-900 border border-gray-700 rounded-xl text-white text-sm" title="Historique à partir du" />
        <input type="date" value={historyTo} onChange={(e) => setHistoryTo(e.target.value)} className="px-3 py-2 bg-gray-900 border border-gray-700 rounded-xl text-white text-sm" title="Historique jusqu’au" />
      </div>

      {/* Liste des maintenances */}
      {filteredMaintenances.length === 0 ? (
        <div className="text-center py-12 bg-gray-900/50 rounded-2xl border-2 border-gray-700">
          <Wrench size={48} className="mx-auto text-gray-600 mb-4" />
          <p className="text-gray-400">Aucune maintenance trouvée</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredMaintenances.map(task => {
            const room = rooms.find(r => r.id === task.room_id);
            const equipment = task.equipment_id ? equipments.find(e => e.id === task.equipment_id) : null;
            
            return (
              <div key={task.id} className="bg-gray-900 border border-gray-700 rounded-xl p-5 hover:border-accent/30 transition-all">
                <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center gap-2 mb-2">
                      {getStatusBadge(task.statut)}
                      {getTypeBadge(task.type_intervention)}
                      <span className="text-xs text-gray-500">ID: #{task.id}</span>
                    </div>
                    <h4 className="text-white font-semibold">
                      {task.location || `Chambre ${room?.numero || 'N/A'}`}
                      {equipment && ` - ${equipment.nom}`}
                    </h4>
                    {task.equipment_label && <p className="text-gray-400 text-sm">Équipement : {task.equipment_label}</p>}
                    {task.description && (
                      <p className="text-gray-400 text-sm mt-1">{task.description}</p>
                    )}
                    <p className="text-accent text-sm mt-1">Total : {Number(task.total_cost ?? task.cout ?? 0).toLocaleString('fr-FR')} Ar</p>
                    <div className="flex flex-wrap gap-4 mt-2 text-xs text-gray-500">
                      <span>📅 {formatDate(task.date_declaration)}</span>
                      {task.cout > 0 && <span>💰 {task.cout} Ar</span>}
                      {task.date_resolution && (
                        <span>✅ Résolu le {formatDate(task.date_resolution)}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => setMaintenanceToView(task)}
                      className="p-1.5 hover:bg-accent/10 rounded-lg transition"
                      title="Voir toutes les informations"
                      aria-label={`Voir les détails de la maintenance ${task.id}`}
                    >
                      <Eye size={16} className="text-accent" />
                    </button>
                    {/* Boutons d'action rapide */}
                    {task.statut === 'OUVERT' && (
                      <button
                        onClick={() => handleStatusChange(task.id, 'EN_COURS')}
                        className="px-3 py-1.5 bg-yellow-500/10 hover:bg-yellow-500/20 text-yellow-400 rounded-lg text-xs font-medium transition"
                      >
                        Démarrer
                      </button>
                    )}
                    {task.statut === 'EN_COURS' && (
                      <button
                        onClick={() => handleStatusChange(task.id, 'TERMINE')}
                        className="px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 rounded-lg text-xs font-medium transition"
                      >
                        Terminer
                      </button>
                    )}
                    {(task.statut === 'OUVERT' || task.statut === 'EN_COURS') && (
                      <button
                        onClick={() => handleStatusChange(task.id, 'ANNULE')}
                        className="px-3 py-1.5 bg-gray-500/10 hover:bg-gray-500/20 text-gray-400 rounded-lg text-xs font-medium transition"
                      >
                        Annuler
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setSelectedMaintenance(task);
                        setIsModalOpen(true);
                      }}
                      className="p-1.5 hover:bg-blue-500/10 rounded-lg transition"
                      title="Modifier"
                    >
                      <Edit size={15} className="text-blue-400" />
                    </button>
                    <button
                      onClick={() => handleDeleteClick(task)}
                      className="p-1.5 hover:bg-red-500/10 rounded-lg transition"
                      title="Supprimer"
                    >
                      <Trash2 size={15} className="text-red-400" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {maintenanceToView && (() => {
        const item = maintenanceToView;
        const room = rooms.find((entry) => entry.id === item.room_id);
        const equipment = item.equipment_id ? equipments.find((entry) => entry.id === item.equipment_id) : null;
        const worker = workers.find((entry) => entry.id === item.worker_id);
        const products = displayedMaintenanceProducts(item.materials_used);
        const totalCost = Number(item.total_cost ?? (Number(item.materials_cost || 0) + Number(item.labor_cost || 0)) ?? item.cout ?? 0);
        const detail = (label: string, value: React.ReactNode) => (
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
            <p className="text-xs font-medium text-stone-500">{label}</p>
            <div className="mt-1 text-sm text-stone-900 break-words">{value || <span className="text-stone-400">Non renseigné</span>}</div>
          </div>
        );
        return (
          <Modal isOpen onClose={() => setMaintenanceToView(null)} size="lg">
            <div className="space-y-5 rounded-2xl bg-white p-5 text-stone-900 sm:p-6">
              <div className="flex items-start justify-between gap-4 border-b border-stone-200 pb-4">
                <div className="flex items-start gap-3">
                  <span className="rounded-xl bg-amber-50 p-2.5 text-amber-700"><Wrench size={20} /></span>
                  <div>
                    <h3 className="text-lg font-semibold text-stone-900">Détails de la maintenance</h3>
                    <p className="text-sm text-stone-500">Intervention #{item.id}</p>
                  </div>
                </div>
                <button onClick={() => setMaintenanceToView(null)} className="rounded-lg p-2 text-stone-500 hover:bg-stone-100" aria-label="Fermer"><X size={19} /></button>
              </div>
              <div className="flex flex-wrap gap-2">
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${item.statut === 'TERMINE' ? 'bg-emerald-100 text-emerald-700' : item.statut === 'EN_COURS' ? 'bg-amber-100 text-amber-800' : item.statut === 'ANNULE' ? 'bg-stone-100 text-stone-600' : 'bg-rose-100 text-rose-700'}`}>{item.statut.replace('_', ' ')}</span>
                <span className="rounded-full bg-sky-100 px-2.5 py-1 text-xs font-medium text-sky-800">{item.type_intervention.replace('_', ' ')}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {detail('Chambre', room ? `Chambre ${room.numero}${room.room_type?.nom ? ` · ${room.room_type.nom}` : ''}` : `Chambre #${item.room_id}`)}
                {detail('Lieu précis', <span className="inline-flex items-center gap-1.5"><MapPin size={14} />{item.location}</span>)}
                {detail('Équipement', equipment?.nom || item.equipment_label || (item.equipment_id ? `Équipement #${item.equipment_id}` : null))}
                {detail('Ouvrier responsable', worker ? `${worker.prenom || ''} ${worker.nom}`.trim() : (item.worker_id ? `Ouvrier #${item.worker_id}` : null))}
                {detail('Déclarée le', <span className="inline-flex items-center gap-1.5"><CalendarDays size={14} />{item.date_declaration ? formatDate(item.date_declaration) : 'Non renseignée'}</span>)}
                {detail('Date d’exécution', item.execution_date ? formatDate(item.execution_date) : null)}
                {detail('Date de finition', item.finish_date ? formatDate(item.finish_date) : null)}
                {detail('Date de résolution', item.date_resolution ? formatDate(item.date_resolution) : null)}
                {detail('Coût des matériaux', `${Number(item.materials_cost || 0).toLocaleString('fr-FR')} Ar`)}
                {detail('Main-d’œuvre', `${Number(item.labor_cost || 0).toLocaleString('fr-FR')} Ar`)}
                {detail('Coût total', <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700"><Coins size={15} />{totalCost.toLocaleString('fr-FR')} Ar</span>)}
                {detail('Créée le', item.created_at ? formatDate(item.created_at) : null)}
              </div>
              <section className="rounded-xl border border-stone-200 bg-stone-50 p-3">
                <h4 className="mb-2 flex items-center gap-2 text-sm font-medium text-stone-900"><Package size={16} className="text-amber-700" />Matériaux et produits utilisés</h4>
                {products.length ? <ul className="space-y-1.5">{products.map((product: any, index: number) => <li key={`${product.product_id}-${index}`} className="flex justify-between gap-3 text-sm text-stone-600"><span>{product.nom || `Produit #${product.product_id}`}</span><span className="font-medium text-stone-900">{product.quantity} {product.unite || 'unité(s)'}</span></li>)}</ul> : <p className="text-sm text-stone-500">Aucun produit enregistré</p>}
              </section>
              {detail('Description de l’intervention', item.description)}
              <div className="flex justify-end border-t border-stone-200 pt-3"><button onClick={() => setMaintenanceToView(null)} className="rounded-lg border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-100">Fermer</button></div>
            </div>
          </Modal>
        );
      })()}

      {/* Modal de création/modification */}
      <MaintenanceFormModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setSelectedMaintenance(null);
        }}
        initialData={selectedMaintenance}
        rooms={rooms}
        equipments={equipments}
        workers={workers}
        defaultRoomId={initialRoomId || undefined}
        onSave={handleSave}
      />

      {/* Modal d'ajout d'un ouvrier */}
      <WorkerFormModal
        isOpen={isWorkerModalOpen}
        onClose={() => setIsWorkerModalOpen(false)}
        onSave={handleCreateWorker}
      />

      {/* Modal de confirmation de suppression */}
      {isDeleteModalOpen && maintenanceToDelete && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
          <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 max-w-sm w-full">
            <div className="text-center">
              <AlertCircle size={32} className="mx-auto text-red-400 mb-3" />
              <h3 className="text-white font-bold mb-2">Confirmer la suppression</h3>
              <p className="text-gray-400 text-sm">
                Supprimer la maintenance de la <br />
                <strong className="text-white">
                  Chambre {rooms.find(r => r.id === maintenanceToDelete.room_id)?.numero || 'N/A'}
                </strong>
              </p>
              <p className="text-red-400/80 text-xs mt-2">
                ⚠️ Cette action est irréversible
              </p>
              <div className="flex gap-3 mt-4">
                <button
                  onClick={() => {
                    setIsDeleteModalOpen(false);
                    setMaintenanceToDelete(null);
                  }}
                  className="flex-1 px-4 py-2 border border-gray-700 rounded-lg text-gray-300 hover:bg-gray-800 transition text-sm"
                >
                  Annuler
                </button>
                <button
                  onClick={handleConfirmDelete}
                  className="flex-1 px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition text-sm flex items-center justify-center gap-2"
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
    </div>
  );
};
