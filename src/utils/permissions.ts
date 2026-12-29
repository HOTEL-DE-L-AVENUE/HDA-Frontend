// src/utils/permissions.ts
// Utilitaires centralisés pour la gestion des permissions et accès aux modules

import { ModuleType, UserRole } from '../types';

/**
 * Matrice stricte des modules accessibles par rôle :
 * - admin : accès total à tous les modules
 * - manager : uniquement le(s) module(s) assigné(s) lors de sa création (max 2 managers par module)
 * - caissier : commandes et fonctions de caisse sur le module affecté
 * - stock_manager : uniquement les fonctions de gestion de stock (onglets stock)
 */
export const ROLE_MODULE_PERMISSIONS: Record<string, ModuleType[]> = {
  admin: ['dashboard', 'hebergement', 'hotel', 'restaurant', 'bar', 'vip', 'alcool', 'casino', 'finances', 'clients', 'utilisateurs', 'rh', 'planning', 'stock'],
  manager: ['dashboard', 'rh'],
  caissier: ['finances', 'restaurant', 'bar', 'alcool', 'casino', 'hebergement'],
  caisse: ['finances', 'restaurant', 'bar', 'alcool', 'casino', 'hebergement'],
  stock_manager: ['stock'],
  receptioniste: ['hebergement', 'hotel', 'bar', 'clients'],
  water: ['bar'],
  barman: ['bar'],
  hotesse: [],
  housekeeping: ['hotel', 'hebergement'],
  croupier: ['casino'],
  serveur: [],
  cuisine: ['restaurant', 'bar', 'stock'],
};

/**
 * Modules réservés uniquement aux administrateurs.
 */
const ADMIN_ONLY_MODULES: ModuleType[] = ['utilisateurs'];

/**
 * Parse de façon robuste les modules d'un utilisateur, quel que soit leur format
 * (tableau de strings, tableau d'objets, JSON stringifié, CSV).
 */
export function parseUserModules(rawModules: any): string[] {
  if (!rawModules) return [];

  if (Array.isArray(rawModules)) {
    return rawModules
      .map((m: any) => (typeof m === 'string' ? m : m?.id ?? m?.name ?? null))
      .filter(Boolean);
  }

  if (typeof rawModules === 'string') {
    try {
      const parsed = JSON.parse(rawModules);
      if (Array.isArray(parsed)) {
        return parsed
          .map((m: any) => (typeof m === 'string' ? m : m?.id ?? m?.name ?? null))
          .filter(Boolean);
      }
    } catch {
      // Pas du JSON — traiter comme CSV
      return rawModules.split(',').map((s: string) => s.trim()).filter(Boolean);
    }
  }

  return [];
}

/**
 * Détermine si un utilisateur peut accéder à un module donné.
 *
 * Règles strictes :
 * 1. Un utilisateur non authentifié n'a accès à rien.
 * 2. Un administrateur ou super administrateur a accès à TOUS les modules.
 * 3. Le module 'utilisateurs' est strictement réservé à l'administrateur.
 * 4. Pour 'barman' / 'water' : accès UNIQUEMENT au module 'bar'.
 * 5. Pour 'manager' : accès UNIQUEMENT aux modules sélectionnés lors de sa création.
 * 6. Pour 'caissier' / 'caisse' : accès aux modules liés aux encaissements et finances.
 * 7. Pour 'stock_manager' : accès aux modules comportant une gestion de stock.
 *
 * @param user        - L'utilisateur courant (depuis AuthService.getCurrentUser())
 * @param moduleId    - L'identifiant du module à tester
 * @param allowedRoles - Les rôles autorisés pour ce module (optionnel)
 */
export function canAccessModule(
  user: { role: string; module?: string[] | any } | null,
  moduleId: string,
  allowedRoles?: string[]
): boolean {
  if (!user) return false;

  const role = user.role?.trim().toLowerCase() || '';

  // Administrators and super administrators have access to every module.
  if (isAdmin(role)) return true;

  // Le réceptionniste n'a pas accès au module Restaurant.
  if (moduleId === 'restaurant') {
    return role !== 'receptioniste';
  }

  // Le réceptionniste n'a pas accès aux fonctions ou demandes de stock.
  if (moduleId === 'stock') {
    return role !== 'receptioniste';
  }

  // Cuisine has a unified Bar/Restaurant preparation queue and limited access
  // to stock transfer requests.
  if (role === 'cuisine') return ['restaurant', 'bar', 'stock'].includes(moduleId);

  // 2. Modules réservés strictement à l'admin
  if (ADMIN_ONLY_MODULES.includes(moduleId as ModuleType)) return false;

  // The Stock page exposes transfer requests to authenticated operational roles;
  // privileged stock editing remains protected by the API and page role checks.
  if (moduleId === 'stock' && allowedRoles?.includes(role)) return true;

  // Les serveurs et hôtesses accèdent uniquement aux modules affectés à leur compte.
  if (role === 'serveur' || role === 'hotesse') return parseUserModules(user.module).includes(moduleId);

  // RH : tout utilisateur connecté y a accès (sa propre fiche + demande de congé),
  // y compris le barman — vérifié avant la restriction stricte ci-dessous pour ne
  // pas être court-circuité par elle. Le contenu réellement affiché/autorisé est
  // filtré dans RHPage et côté backend via /rh/me ; seuls admin/manager voient la
  // vue de gestion complète.
  if (moduleId === 'rh' && role !== 'hotesse') return true;

  // 3. Barman : accès UNIQUEMENT au module bar (en dehors de RH ci-dessus)
  if (role === 'water' || role === 'barman') {
    return moduleId === 'bar' || (moduleId === 'vip' && parseUserModules(user.module).includes('vip'));
  }

  // 4. Manager : accès UNIQUEMENT aux modules assignés
  if (role === 'manager') {
    const userModules = parseUserModules(user.module);
    if (moduleId === 'dashboard') {
      return userModules.length === 0 || userModules.includes('dashboard');
    }
    return userModules.includes(moduleId);
  }

  // 5. Caissier : finances ou modules avec encaissement
  if (role === 'caissier' || role === 'caisse') {
    const userModules = parseUserModules(user.module);
    return ['restaurant', 'bar', 'vip', 'hotel'].includes(moduleId) && userModules.includes(moduleId);
  }

  // 6. Stock Manager : uniquement modules de stock (restaurant, bar, hotel, hebergement)
  if (role === 'stock_manager') {
    return moduleId === 'stock';
  }

  // 7. Autres rôles métiers spécifiques
  if (ROLE_MODULE_PERMISSIONS[role]) {
    const allowed = ROLE_MODULE_PERMISSIONS[role];
    const userModules = parseUserModules(user.module);

    // Le réceptionniste a toujours accès aux fonctions Clients liées aux séjours.
    if (role === 'receptioniste') {
      return allowed.includes(moduleId as ModuleType);
    }

    if (userModules.length > 0) {
      return userModules.includes(moduleId);
    }
    return allowed.includes(moduleId as ModuleType);
  }

  // Si allowedRoles est fourni, vérifier
  if (allowedRoles && allowedRoles.length > 0) {
    if (!allowedRoles.includes(role)) return false;
    const userModules = parseUserModules(user.module);
    if (userModules.length > 0) {
      return userModules.includes(moduleId);
    }
    return true;
  }

  return false;
}

/**
 * Vérifie si un rôle ou utilisateur correspond à l'administrateur.
 */
export function isAdmin(userOrRole?: { role?: string } | string | null): boolean {
  if (!userOrRole) return false;
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole.role;
  return ['admin', 'super_admin', 'superadmin', 'super admin'].includes((role || '').trim().toLowerCase());
}

export function isCashier(userOrRole?: { role?: string } | string | null): boolean {
  if (!userOrRole) return false;
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole.role;
  return ['caisse', 'caissier'].includes((role || '').toLowerCase());
}

export function canStartRestaurantOrder(userOrRole?: { role?: string } | string | null): boolean {
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole?.role;
  return isAdmin(userOrRole) || ['manager', 'caisse', 'caissier', 'croupier', 'hotesse', 'serveur'].includes((role || '').toLowerCase());
}

export function canServeRestaurantOrder(userOrRole?: { role?: string } | string | null): boolean {
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole?.role;
  return ['admin', 'manager', 'hotesse', 'serveur', 'caisse', 'caissier', 'croupier'].includes((role || '').toLowerCase());
}

export function isBarman(userOrRole?: { role?: string } | string | null): boolean {
  if (!userOrRole) return false;
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole.role;
  return ['water', 'barman'].includes((role || '').toLowerCase());
}

export function isHostess(userOrRole?: { role?: string } | string | null): boolean {
  if (!userOrRole) return false;
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole.role;
  return (role || '').toLowerCase() === 'hotesse';
}

export function isManager(userOrRole?: { role?: string } | string | null): boolean {
  if (!userOrRole) return false;
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole.role;
  return (role || '').toLowerCase() === 'manager';
}

/**
 * Filtre les onglets/sous-sections secondaires au sein d'un module en fonction du rôle :
 * - Barman : UNIQUEMENT l'onglet 'commandes'
 * - Caisse : chiffres uniquement.
 * - Serveur : produits et commandes.
 * - Stock Manager : UNIQUEMENT l'onglet 'stock'
 * - Autres rôles non-admin : Tous les onglets sauf 'caisse'
 * - Admin : Tous les onglets
 */
export function filterTabsByRole<T extends { id: string }>(tabs: T[], userRole?: string): T[] {
  const role = userRole?.toLowerCase() || '';

  // Administrators and super administrators can access every tab.
  if (isAdmin(role)) {
    return tabs;
  }

  if (role === 'cuisine') return [];

  if (role === 'serveur' || role === 'hotesse') {
    return tabs.filter(t => t.id === 'commandes' || t.id === 'menu' || t.id === 'bar' || t.id === 'historique');
  }

  if (role === 'receptioniste') {
    if (tabs.some(t => t.id === 'paf')) {
      return tabs.filter(t => t.id === 'paf');
    }
    if (tabs.some(t => t.id === 'reservations')) {
      return tabs.filter(t => [
        'reservations',
        'chambres',
        'clients',
        'equipements',
        'maintenance',
        'housekeeping',
        'rapports',
        'historiqueReservations',
      ].includes(t.id));
    }
  }

  // Le caissier consulte les chiffres et l'onglet de caisse pour encaisser.
  if (role === 'caisse' || role === 'caissier') {
    return tabs.filter(t => ['caisse', 'commandes', 'menu', 'historique'].includes(t.id) || t.id.includes('caisse'));
  }

  const visibleTabs = tabs.filter(t => t.id !== 'historique' && t.id !== 'historique-produits' && t.id !== 'inventaire' && t.id !== 'inventory');

  // 2. Barman : UNIQUEMENT l'onglet commandes
  if (role === 'water' || role === 'barman') {
    return visibleTabs.filter(t => t.id === 'commandes');
  }

  // 3. Si non-admin : exclure systématiquement les onglets de caisse
  const nonCaisseTabs = visibleTabs.filter(t => t.id !== 'caisse' && !t.id.includes('caisse'));

  // 4. Stock Manager : restreindre uniquement au stock (pas d'inventaire)
  if (role === 'stock_manager') {
    const stockTabs = nonCaisseTabs.filter(t => t.id === 'stock' || t.id.includes('stock'));
    return stockTabs.length > 0 ? stockTabs : nonCaisseTabs;
  }

  return nonCaisseTabs;
}

/**
 * Retourne l'onglet par défaut d'un module selon le rôle de l'utilisateur
 */
export function getDefaultTabForRole(defaultTab: string, userRole?: string): string {
  const role = userRole?.toLowerCase() || '';
  if (isAdmin(role)) return defaultTab;
  if (role === 'receptioniste' && defaultTab === 'commandes') return 'paf';
  if (role === 'water' || role === 'barman' || role === 'hotesse') return 'commandes';
  if (role === 'serveur') return 'commandes';
  if (role === 'cuisine') return 'cuisine';
  if (role === 'caisse' || role === 'caissier') return 'caisse';
  if (role === 'stock_manager') return 'stock';
  if (!isAdmin(role) && (defaultTab === 'caisse' || defaultTab.includes('caisse'))) {
    return 'stock';
  }
  return defaultTab;
}

/**
 * Retourne la première route accessible par l'utilisateur lors de la connexion.
 * Pour un manager ou un autre rôle, redirige vers son premier module autorisé plutôt que le dashboard global.
 */
export function getDefaultRoute(user: { role: string; module?: string[] | any } | null): string {
  if (!user) return '/';

  const role = user.role?.trim().toLowerCase() || '';

  if (isAdmin(role)) return '/dashboard';
  if (role === 'cuisine') return '/restaurant';

  const modules = parseUserModules(user.module);
  // Un serveur affecté au Bar doit arriver directement sur son service Bar,
  // même si Restaurant apparaît avant Bar dans la liste de ses modules.
  if (role === 'serveur' && modules.includes('bar')) return '/bar';
  if (modules.length > 0) {
    // Rediriger vers le premier module assigné valide
    const firstMod = modules[0];
    return `/${firstMod}`;
  }

  // Replis par défaut selon le rôle
  switch (role) {
    case 'cuisine':
      return '/restaurant';
    case 'water':
    case 'barman':
    case 'hotesse':
      return '/bar';
    case 'croupier':
      return '/casino';
    case 'caissier':
    case 'caisse':
      return '/finances';
    case 'stock_manager':
      return '/stock';
    case 'receptioniste':
      return '/hotel';
    case 'housekeeping':
      return '/hotel';
    default:
      return '/dashboard';
  }
}
