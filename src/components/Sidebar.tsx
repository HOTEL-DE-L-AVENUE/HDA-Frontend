// src/components/Sidebar.tsx
import React, { useState, useEffect, useRef } from 'react';
import { useHDA } from '../context/HDAContext';
import AuthService from '../services/authService';
import { ModuleType } from '../types';
import { canAccessModule } from '../utils/permissions';
import {
  LayoutDashboard, BedDouble, Hotel, UtensilsCrossed, ClipboardList,
  Wine, Dices, DollarSign, X, MoreHorizontal,
  UserCog, UserRoundPlus, UsersRound, CalendarDays, Package, ChevronDown, ChevronUp,
  DoorOpen, Users, Sparkles, Hammer, Brush, BarChart3, History
} from 'lucide-react';
const logo = '/logo.jpeg';
import { useLocation, useNavigate } from 'react-router-dom';

interface NavItem {
  id: string;
  accessModuleId?: ModuleType;
  label: string;
  icon: React.ReactNode;
  iconColor: string;
  gradient: string;
  path: string;
  badge?: number;
  roles: string[];
}

interface RestaurantSubmenuItem {
  label: string;
  tab: string;
  roles: string[];
  action?: string;
}

const restaurantSubmenu: RestaurantSubmenuItem[] = [
  { label: 'Commandes en cours', tab: 'commandes', roles: ['admin', 'manager', 'receptioniste', 'caisse', 'caissier', 'stock_manager', 'serveur', 'hotesse'] },
  { label: 'Nouvelle commande', tab: 'commandes', action: 'new', roles: ['admin', 'manager', 'receptioniste', 'caisse', 'caissier', 'serveur', 'hotesse'] },
  { label: 'Caisse', tab: 'caisse', roles: ['admin', 'caisse', 'caissier'] },
  { label: 'Historique', tab: 'historique', roles: ['admin', 'caisse', 'caissier', 'serveur', 'hotesse'] },
];

const barSubmenu: RestaurantSubmenuItem[] = [
  { label: 'Commandes en cours', tab: 'commandes', roles: ['admin', 'super_admin', 'superadmin', 'super admin', 'manager', 'water', 'barman', 'hotesse', 'receptioniste', 'caissier', 'caisse', 'serveur'] },
  { label: 'Nouvelle commande', tab: 'commandes', action: 'new', roles: ['admin', 'super_admin', 'superadmin', 'super admin', 'manager', 'water', 'barman', 'hotesse', 'receptioniste', 'caissier', 'caisse', 'serveur'] },
  { label: 'Caisse', tab: 'caisse', roles: ['admin', 'super_admin', 'superadmin', 'super admin', 'caisse', 'caissier'] },
  { label: 'Historique', tab: 'historique', roles: ['admin', 'super_admin', 'superadmin', 'super admin', 'caisse', 'caissier', 'serveur', 'hotesse'] },
];

const navItems: NavItem[] = [
  { id: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard size={20} />, iconColor: '#ff6b00', gradient: 'from-accent to-accent-2', path: "/dashboard", roles: ['admin', 'manager'] },
  // Hébergement module temporarily disabled - commented out from navigation
  // { id: 'hebergement', label: 'Hébergement', icon: <BedDouble size={20} />, gradient: 'from-accent to-accent-2', path: "/hebergement", roles: ['admin', 'manager', 'receptioniste', 'housekeeping', 'caissier', 'caisse', 'stock_manager'] },
  { id: 'hotel', label: 'Hôtel', icon: <Hotel size={20} />, iconColor: '#ff9f1c', gradient: 'from-accent to-accent-2', path: "/hotel", roles: ['admin', 'manager', 'receptioniste', 'housekeeping', 'caisse', 'caissier', 'stock_manager'] },
  { id: 'restaurant', label: 'Restaurant', icon: <UtensilsCrossed size={20} />, iconColor: '#ff355e', gradient: 'from-accent to-accent-2', path: "/restaurant", roles: ['admin', 'manager', 'caisse', 'caissier', 'stock_manager', 'serveur', 'hotesse', 'cuisine'] },
  { id: 'bar', label: 'Bar & Lounge', icon: <Wine size={20} />, iconColor: '#39ff14', gradient: 'from-accent to-accent-2', path: "/bar", roles: ['admin', 'super_admin', 'superadmin', 'super admin', 'manager', 'water', 'barman', 'hotesse', 'receptioniste', 'caissier', 'caisse', 'stock_manager', 'serveur', 'cuisine'] },
  { id: 'vip', label: 'VIP', icon: <Sparkles size={20} />, iconColor: '#d4af37', gradient: 'from-accent to-accent-2', path: "/vip", roles: ['admin', 'super_admin', 'superadmin', 'super admin', 'manager', 'water', 'barman', 'hotesse', 'caissier', 'caisse', 'serveur'] },
  { id: 'casino', label: 'Casino', icon: <Dices size={20} />, iconColor: '#00e5ff', gradient: 'from-accent to-accent-2', path: "/casino", roles: ['admin', 'manager', 'caisse', 'caissier', 'croupier'] },
  { id: 'stock', label: 'Stock', icon: <Package size={20} />, iconColor: '#ff7a45', gradient: 'from-accent to-accent-2', path: "/stock", roles: ['admin', 'super_admin', 'superadmin', 'super admin', 'manager', 'stock_manager', 'water', 'barman', 'serveur', 'cuisine', 'croupier', 'housekeeping', 'caisse', 'caissier'] },
  { id: 'stock_transfers', accessModuleId: 'stock', label: 'Demandes de transfert', icon: <ClipboardList size={20} />, iconColor: '#a77b28', gradient: 'from-accent to-accent-2', path: "/stock/transferts", roles: ['admin', 'super_admin', 'superadmin', 'super admin', 'manager', 'stock_manager', 'water', 'barman', 'serveur', 'cuisine', 'croupier', 'housekeeping', 'caisse', 'caissier'] },
  { id: 'finances', label: 'Finances', icon: <DollarSign size={20} />, iconColor: '#faff00', gradient: 'from-accent to-accent-2', path: "/finances", roles: ['admin', 'manager', 'caisse', 'caissier'] },
  { id: 'rh', label: 'Ressources humaines', icon: <UsersRound size={20} />, iconColor: '#ff35d1', gradient: 'from-accent to-accent-2', path: "/rh", roles: ['admin', 'manager', 'receptioniste', 'housekeeping', 'caisse', 'caissier', 'water', 'barman', 'croupier'] },
  { id: 'planning', label: 'Planning', icon: <CalendarDays size={20} />, iconColor: '#4d7dff', gradient: 'from-accent to-accent-2', path: "/planning", roles: ['admin', 'manager'] },
  { id: 'clients', label: 'Clients', icon: <UserRoundPlus size={20} />, iconColor: '#b6ff00', gradient: 'from-accent to-accent-2', path: "/clients", roles: ['admin', 'manager', 'receptioniste', 'caisse', 'caissier'] },
  { id: 'utilisateurs', label: 'Utilisateurs', icon: <UserCog size={20} />, iconColor: '#bf5bff', gradient: 'from-accent to-accent-2', path: "/utilisateurs", roles: ['admin'] },
];

const desktopNavGroups: { label: string; ids: string[] }[] = [
  { label: 'PILOTAGE', ids: ['dashboard', 'planning'] },
  { label: 'HÔTEL', ids: ['hotel'] },
  { label: 'RELATION CLIENT', ids: ['clients'] },
  { label: 'VENTES', ids: ['restaurant', 'bar', 'vip', 'casino'] },
  { label: 'GESTION', ids: ['finances', 'stock', 'stock_transfers', 'rh', 'utilisateurs'] },
];

interface ModuleSubmenuItem {
  id: string;
  label: string;
  icon: React.ReactNode;
}

const getHotelSubmenus = (role: string): ModuleSubmenuItem[] => {
  const allItems: ModuleSubmenuItem[] = [
    { id: 'reservations', label: 'Réservations', icon: <CalendarDays size={15} /> },
    { id: 'chambres', label: 'Chambres', icon: <DoorOpen size={15} /> },
    { id: 'clients', label: 'Clients', icon: <Users size={15} /> },
    { id: 'equipements', label: 'Équipements', icon: <Sparkles size={15} /> },
    { id: 'maintenance', label: 'Maintenance', icon: <Hammer size={15} /> },
    { id: 'housekeeping', label: 'Ménage', icon: <Brush size={15} /> },
    { id: 'stock', label: 'Inventaire', icon: <Package size={15} /> },
    { id: 'rapports', label: 'Rapports', icon: <ClipboardList size={15} /> },
    { id: 'caisse', label: 'Finances', icon: <BarChart3 size={15} /> },
    { id: 'historiqueReservations', label: 'Historique', icon: <History size={15} /> },
  ];

  if (role === 'receptioniste') {
    return allItems.filter(item => [
      'reservations',
      'chambres',
      'clients',
      'equipements',
      'maintenance',
      'housekeeping',
      'rapports',
      'historiqueReservations',
    ].includes(item.id));
  }

  if (role === 'housekeeping') {
    return allItems.filter(item => [
      'chambres',
      'equipements',
      'maintenance',
      'housekeeping',
    ].includes(item.id));
  }

  if (role === 'caisse' || role === 'caissier') {
    return allItems.filter(item => [
      'reservations',
      'chambres',
      'rapports',
      'caisse',
      'historiqueReservations',
    ].includes(item.id));
  }

  return allItems;
};

/* ─── TOOLTIP CORRIGÉ AVEC POSITION DYNAMIQUE ─── */
interface TooltipProps {
  label: string;
  children: React.ReactNode;
  isActive?: boolean;
}

const Tooltip: React.FC<TooltipProps> = ({ label, children, isActive = false }) => {
  const [visible, setVisible] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const containerRef = useRef<HTMLDivElement>(null);

  const showTooltip = visible && !isActive;

  const updatePosition = () => {
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      setPosition({
        top: rect.top + rect.height / 2,
        left: rect.right + 12,
      });
    }
  };

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
      }}
      onMouseEnter={() => {
        setVisible(true);
        updatePosition();
      }}
      onMouseLeave={() => {
        setVisible(false);
      }}
    >
      {children}
      {showTooltip && (
        <div
          style={{
            position: 'fixed',
            top: position.top,
            left: position.left,
            transform: 'translateY(-50%)',
            zIndex: 9999,
            backgroundColor: 'var(--color-surface-2)',
            color: 'var(--color-primary)',
            border: '1px solid var(--color-border)',
            fontSize: '12px',
            fontWeight: 500,
            padding: '6px 12px',
            borderRadius: '8px',
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
            boxShadow: 'var(--shadow-md)',
            letterSpacing: '0.01em',
          }}
        >
          <span
            style={{
              position: 'absolute',
              right: '100%',
              top: '50%',
              transform: 'translateY(-50%)',
              borderWidth: '5px',
              borderStyle: 'solid',
              borderColor: 'transparent var(--color-border) transparent transparent',
            }}
          />
          {label}
        </div>
      )}
    </div>
  );
};

/* ─── NAV BUTTON ─── */
interface NavButtonProps {
  item: NavItem;
  isActive: boolean;
  onClick: () => void;
  trailing?: React.ReactNode;
  ariaExpanded?: boolean;
  ariaControls?: string;
  isExpandable?: boolean;
  isExpanded?: boolean;
}

const NavButton: React.FC<NavButtonProps> = ({
  item,
  isActive,
  onClick,
  trailing,
  ariaExpanded,
  ariaControls,
  isExpandable = false,
  isExpanded = false,
}) => {
  const [hovered, setHovered] = useState(false);

  return (
    <Tooltip label={item.label} isActive={isActive}>
      <button
        aria-current={isActive ? 'page' : undefined}
        aria-expanded={ariaExpanded}
        aria-controls={ariaControls}
        onClick={onClick}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          position: 'relative',
          width: '100%',
          height: '38px',
          borderRadius: '8px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-start',
          padding: trailing ? '0 8px 0 12px' : '0 12px',
          border: 'none',
          cursor: 'pointer',
          transition: 'all 0.15s ease',
          outline: 'none',
          background: isActive ? '#2D2819' : hovered ? '#25221A' : 'transparent',
          boxShadow: 'none',
          transform: 'none',
        }}
      >
        <span style={{ fontSize: '14px', fontWeight: isActive ? 600 : 500, color: isActive ? '#F2D28A' : '#CFC9BA' }}>
          {item.label}
        </span>
        {trailing && (
          <span aria-hidden="true" className="restaurant-sidebar-chevron">
            {trailing}
          </span>
        )}

        {item.badge && !isActive && (
          <span
            style={{
              position: 'absolute',
              top: '-4px',
              right: '-4px',
              width: '16px',
              height: '16px',
              borderRadius: '50%',
              backgroundColor: 'var(--color-accent)',
              color: '#000000',
              fontSize: '9px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '2px solid var(--color-surface)',
            }}
          >
            {item.badge}
          </span>
        )}
        {isExpandable && (
          <ChevronDown
            size={14}
            color={isActive ? '#F2D28A' : '#aaa28f'}
            style={{
              marginLeft: 'auto',
              flexShrink: 0,
              transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
              transition: 'transform 0.15s ease',
            }}
          />
        )}
      </button>
    </Tooltip>
  );
};


/* ─── SIDEBAR DESKTOP ─── */
export const Sidebar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const { state } = useHDA(); 
  const [currentUser, setCurrentUser] = useState(AuthService.getCurrentUser());
  const [restaurantSubmenuOpen, setRestaurantSubmenuOpen] = useState(false);
  const [barSubmenuOpen, setBarSubmenuOpen] = useState(false);
  const [hotelSubmenuOpen, setHotelSubmenuOpen] = useState(location.pathname.startsWith('/hotel'));

  useEffect(() => {
    const updateUser = () => setCurrentUser(AuthService.getCurrentUser());
    window.addEventListener('auth-change', updateUser);
    return () => window.removeEventListener('auth-change', updateUser);
  }, []);

  useEffect(() => {
    if (location.pathname.startsWith('/hotel')) {
      setHotelSubmenuOpen(true);
    }
  }, [location.pathname]);

  // FILTRAGE DES MODULES AVEC canAccessModule CENTRALISÉ
  const filteredNavItems = navItems.filter(item => !(currentUser?.role?.toLowerCase() === 'cuisine' && item.id === 'bar')).filter(item =>
    canAccessModule(currentUser, item.accessModuleId || item.id, item.roles)
  ).map(item => currentUser?.role?.toLowerCase() === 'cuisine' && item.id === 'restaurant'
    ? { ...item, label: 'Cuisine' }
    : item);

  const unreadCount = state.notifications.length;

  const userInitials = currentUser
    ? `${currentUser.prenom?.[0] || ''}${currentUser.nom?.[0] || 'U'}`
    : 'U';
  const userFullName = currentUser
    ? `${currentUser.prenom || ''} ${currentUser.nom || ''}`.trim() || 'Utilisateur'
    : 'Utilisateur';
  const userRoleLabel = String(currentUser?.role || 'Utilisateur').replace(/_/g, ' ');

  return (
    <>
      <aside
        className="royal-sidebar hidden md:flex"
        style={{
          position: 'fixed',
          left: 0,
          top: 0,
          height: '100%',
          width: '232px',
          zIndex: 50,
          flexDirection: 'column',
          alignItems: 'stretch',
          backgroundColor: 'var(--color-surface)',
          overflow: 'visible',
          boxShadow: 'var(--shadow-sm)',
          outline: 'none',
          borderRight: '1px solid var(--color-border)',
        }}
      >
        {/* BRAND */}
        <Tooltip label="HDA Platform">
          <button
            onClick={() => navigate('/dashboard')}
            aria-label="HDA Platform — Accueil"
            style={{
              margin: '18px 12px 12px',
              width: '208px',
              height: '62px',
              borderRadius: '10px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              cursor: 'pointer',
              transition: 'background 0.15s, border-color 0.15s',
              flexShrink: 0,
              overflow: 'hidden',
              padding: '8px',
              background: '#211e16',
              border: '1px solid #36311F',
            }}
            onMouseEnter={e => (e.currentTarget.style.borderColor = '#5b4b28')}
            onMouseLeave={e => (e.currentTarget.style.borderColor = '#36311F')}
          >
            <span style={{ width: '48px', height: '44px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: '8px', background: '#2d2819', border: '1px solid #4a3c20' }}>
              <img
                src={logo}
                alt="Logo HDA"
                style={{
                  width: '46px',
                  height: '38px',
                  objectFit: 'contain',
                  display: 'block',
                }}
              />
            </span>
            <span style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
              <span style={{ display: 'block', overflow: 'hidden', color: '#FFFFFF', fontSize: '13px', fontWeight: 700, textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>HDA Platform</span>
              <span style={{ display: 'block', marginTop: '2px', overflow: 'hidden', color: '#aaa28f', fontSize: '11px', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Gestion hôtelière</span>
            </span>
            <ChevronDown size={14} color="#aaa28f" style={{ flexShrink: 0 }} />
          </button>
        </Tooltip>

        <nav
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'stretch',
            gap: '14px',
            padding: '0 12px',
            overflowY: 'auto',
            scrollbarWidth: 'none',
            width: '100%',
          }}
        >
          {desktopNavGroups.map((group) => {
            const groupItems = group.ids
              .map((id) => filteredNavItems.find((item) => item.id === id))
              .filter((item): item is NavItem => Boolean(item));
            if (groupItems.length === 0) return null;
            return (
              <section key={group.label}>
                <h2 style={{ margin: '0 12px 5px', color: '#8f8878', fontSize: '10px', fontWeight: 600, letterSpacing: '0.14em' }}>
                  {group.label}
                </h2>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                  {groupItems.map((item) => (
                    <div key={item.id}>
                      {item.id === 'restaurant' && currentUser?.role?.toLowerCase() !== 'cuisine' ? (
                        <div className="restaurant-sidebar-group">
                          <div className="restaurant-sidebar-parent">
                            <NavButton
                              item={item}
                              isActive={location.pathname === item.path}
                              ariaExpanded={restaurantSubmenuOpen}
                              ariaControls="restaurant-sidebar-submenu"
                              trailing={restaurantSubmenuOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                              onClick={() => {
                                const shouldOpen = !restaurantSubmenuOpen;
                                setRestaurantSubmenuOpen(shouldOpen);
                                if (shouldOpen) {
                                  const firstSubmenu = restaurantSubmenu.find((entry) => entry.roles.includes(currentUser?.role?.toLowerCase() || ''));
                                  if (firstSubmenu) {
                                    const params = new URLSearchParams({ tab: firstSubmenu.tab });
                                    if (firstSubmenu.action) params.set('action', firstSubmenu.action);
                                    navigate(`${item.path}?${params.toString()}`);
                                  }
                                }
                              }}
                            />
                          </div>
                          {restaurantSubmenuOpen && (
                            <div id="restaurant-sidebar-submenu" className="restaurant-submenu">
                              {restaurantSubmenu
                                .filter((entry) => entry.roles.includes(currentUser?.role?.toLowerCase() || ''))
                                .map((entry) => {
                                  const params = new URLSearchParams({ tab: entry.tab });
                                  if (entry.action) params.set('action', entry.action);
                                  const target = `${item.path}?${params.toString()}`;
                                  const isSubmenuActive = location.search === `?${params.toString()}`;
                                  return (
                                    <button
                                      key={entry.label}
                                      type="button"
                                      className="restaurant-submenu-link"
                                      aria-current={isSubmenuActive ? 'page' : undefined}
                                      onClick={() => navigate(target)}
                                    >
                                      {entry.label}
                                    </button>
                                  );
                                })}
                            </div>
                          )}
                        </div>
                      ) : item.id === 'bar' && currentUser?.role?.toLowerCase() !== 'cuisine' ? (
                        <div className="restaurant-sidebar-group">
                          <div className="restaurant-sidebar-parent">
                            <NavButton
                              item={item}
                              isActive={location.pathname === item.path}
                              ariaExpanded={barSubmenuOpen}
                              ariaControls="bar-sidebar-submenu"
                              trailing={barSubmenuOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                              onClick={() => {
                                const shouldOpen = !barSubmenuOpen;
                                setBarSubmenuOpen(shouldOpen);
                                if (shouldOpen) {
                                  const firstSubmenu = barSubmenu.find((entry) => entry.roles.includes(currentUser?.role?.toLowerCase() || ''));
                                  if (firstSubmenu) {
                                    const params = new URLSearchParams({ tab: firstSubmenu.tab });
                                    if (firstSubmenu.action) params.set('action', firstSubmenu.action);
                                    navigate(`${item.path}?${params.toString()}`);
                                  }
                                }
                              }}
                            />
                          </div>
                          {barSubmenuOpen && (
                            <div id="bar-sidebar-submenu" className="restaurant-submenu">
                              {barSubmenu
                                .filter((entry) => entry.roles.includes(currentUser?.role?.toLowerCase() || ''))
                                .map((entry) => {
                                  const params = new URLSearchParams({ tab: entry.tab });
                                  if (entry.action) params.set('action', entry.action);
                                  const target = `${item.path}?${params.toString()}`;
                                  const isSubmenuActive = location.search === `?${params.toString()}`;
                                  return (
                                    <button
                                      key={entry.label}
                                      type="button"
                                      className="restaurant-submenu-link"
                                      aria-current={isSubmenuActive ? 'page' : undefined}
                                      onClick={() => navigate(target)}
                                    >
                                      {entry.label}
                                    </button>
                                  );
                                })}
                            </div>
                          )}
                        </div>
                      ) : (
                        <>
                          <NavButton
                            item={item}
                            isActive={location.pathname === item.path || (item.id === 'planning' && location.pathname.startsWith('/planning'))}
                            isExpandable={item.id === 'hotel'}
                            isExpanded={item.id === 'hotel' && hotelSubmenuOpen}
                            onClick={() => {
                              if (item.id === 'hotel') {
                                if (location.pathname.startsWith('/hotel')) {
                                  setHotelSubmenuOpen((open) => !open);
                                } else {
                                  setHotelSubmenuOpen(true);
                                  navigate(item.path);
                                }
                              } else {
                                navigate(item.path);
                              }
                            }}
                          />
                          {item.id === 'hotel' && location.pathname.startsWith('/hotel') && hotelSubmenuOpen && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '1px', margin: '2px 0 3px 17px', paddingLeft: '8px', borderLeft: '1px solid #36311F' }}>
                              {getHotelSubmenus(currentUser?.role?.toLowerCase() || '').map((subItem) => {
                                const activeTab = new URLSearchParams(location.search).get('tab');
                                const isSubmenuActive = subItem.id === (activeTab || 'chambres');
                                return (
                                  <button
                                    key={subItem.id}
                                    type="button"
                                    onClick={() => navigate(`/hotel?tab=${subItem.id}`)}
                                    style={{
                                      width: '100%',
                                      minHeight: '31px',
                                      padding: '5px 8px',
                                      border: 'none',
                                      borderRadius: '7px',
                                      background: isSubmenuActive ? '#2D2819' : 'transparent',
                                      color: isSubmenuActive ? '#F2D28A' : '#aaa28f',
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '8px',
                                      fontSize: '11px',
                                      fontWeight: isSubmenuActive ? 600 : 500,
                                      textAlign: 'left',
                                    }}
                                  >
                                    <span style={{ display: 'inline-flex', color: 'inherit' }}>{subItem.icon}</span>
                                    <span>{subItem.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </nav>

        {/* Profil utilisateur */}
        <Tooltip label={userFullName}>
          <div style={{ width: '208px', minHeight: '60px', boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: '10px', margin: '0 12px 12px', padding: '8px', borderRadius: '10px', background: '#211e16', border: '1px solid #36311F' }}>
            <div style={{ position: 'relative', width: '38px', height: '38px', flexShrink: 0 }}>
              <div style={{ width: '38px', height: '38px', borderRadius: '11px', background: '#D0AA4D', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 12px rgba(208, 170, 77, 0.2)' }}>
                <span style={{ color: '#17150f', fontWeight: 700, fontSize: '12px' }}>{userInitials}</span>
              </div>
              {unreadCount > 0 && (
                <span style={{ position: 'absolute', top: '-4px', right: '-4px', minWidth: '16px', height: '16px', padding: '0 3px', borderRadius: '999px', backgroundColor: '#f0c75e', color: '#17150f', fontSize: '9px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid #211e16' }}>
                  {unreadCount}
                </span>
              )}
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <span style={{ display: 'block', overflow: 'hidden', color: '#FFFFFF', fontSize: '12px', fontWeight: 600, textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{userFullName}</span>
              <span style={{ display: 'block', marginTop: '3px', overflow: 'hidden', color: '#aaa28f', fontSize: '10px', textTransform: 'capitalize', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{userRoleLabel}</span>
            </div>
          </div>
        </Tooltip>
      </aside>

      <MobileBottomNav />
    </>
  );
};

/* ─── MOBILE BOTTOM NAV ─── */
const MobileBottomNav: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const [showMore, setShowMore] = useState(false);
  const [currentUser, setCurrentUser] = useState(AuthService.getCurrentUser());

  useEffect(() => {
    const updateUser = () => setCurrentUser(AuthService.getCurrentUser());
    window.addEventListener('auth-change', updateUser);
    return () => window.removeEventListener('auth-change', updateUser);
  }, []);

  // FILTRAGE DES MODULES AVEC canAccessModule CENTRALISÉ
  const filteredNavItems = navItems.filter(item => !(currentUser?.role?.toLowerCase() === 'cuisine' && item.id === 'bar')).filter(item =>
    canAccessModule(currentUser, item.accessModuleId || item.id, item.roles)
  ).map(item => currentUser?.role?.toLowerCase() === 'cuisine' && item.id === 'restaurant'
    ? { ...item, label: 'Cuisine' }
    : item);

  const bottomNavItems = filteredNavItems.slice(0, 4);
  const moreNavItems = filteredNavItems.slice(4);
  const hasMoreItems = moreNavItems.length > 0;

  const setModule = (path: string) => {
    navigate(path);
    setShowMore(false);
  };

  useEffect(() => {
    if (!showMore) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (
        !target.closest('#mobile-bottom-nav') &&
        !target.closest('#mobile-more-panel')
      ) {
        setShowMore(false);
      }
    };
    document.addEventListener('click', handler);
    return () => document.removeEventListener('click', handler);
  }, [showMore]);

  const isMoreActive = moreNavItems.some(
    i => i.path === location.pathname
  );

  return (
    <>
      {showMore && hasMoreItems && (
        <>
          <div
            className="md:hidden fixed inset-0 z-40 print:hidden"
            style={{
              backgroundColor: 'rgba(0, 0, 0, 0.8)',
              backdropFilter: 'blur(4px)'
            }}
            onClick={() => setShowMore(false)}
          />
          <div id="mobile-more-panel" className="md:hidden fixed bottom-20 left-0 right-0 z-50 px-4 pb-2 print:hidden">
            <div
              style={{
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: '16px',
                overflow: 'hidden',
                boxShadow: 'var(--shadow-lg)',
              }}
            >
              <div
                className="px-4 py-3 flex items-center justify-between"
                style={{ borderBottom: '1px solid var(--color-border)' }}
              >
                <span style={{ color: 'var(--color-primary)', fontSize: '14px', fontWeight: 600 }}>
                  Plus de modules
                </span>
                <button
                  onClick={() => setShowMore(false)}
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--color-surface-2)',
                    border: 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--color-muted)',
                  }}
                >
                  <X size={14} />
                </button>
              </div>
              <div style={{ padding: '8px' }}>
                {moreNavItems.map(item => {
                  const isActive = location.pathname === item.path || (item.id === 'planning' && location.pathname.startsWith('/planning'));
                  return (
                    <button
                      key={item.id}
                      onClick={() => setModule(item.path)}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        border: 'none',
                        cursor: 'pointer',
                        backgroundColor: isActive ? 'var(--color-accent-4)' : 'transparent',
                        color: isActive ? 'var(--color-accent)' : 'var(--color-muted)',
                        transition: 'all 0.15s',
                      }}
                    >
                      <span
                        style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '8px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: isActive ? 'var(--color-accent-4)' : 'var(--color-surface-2)',
                          color: 'var(--color-accent)',
                        }}
                      >
                        {item.icon}
                      </span>
                      <span style={{ fontSize: '14px', fontWeight: 500, color: isActive ? 'var(--color-accent)' : 'var(--color-secondary)' }}>
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}

      <nav
        id="mobile-bottom-nav"
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 print:hidden"
        style={{
          backgroundColor: 'var(--color-surface)',
          borderTop: '1px solid var(--color-border)',
          paddingBottom: 'env(safe-area-inset-bottom)',
          minHeight: '76px',
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-around', padding: '8px' }}>
          {bottomNavItems.map(item => {
            const isActive = location.pathname === item.path || (item.id === 'planning' && location.pathname.startsWith('/planning'));
            return (
              <button
                key={item.id}
                onClick={() => setModule(item.path)}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '2px',
                  flex: 1,
                  padding: '4px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  cursor: 'pointer',
                  WebkitTapHighlightColor: 'transparent',
                }}
              >
                <span
                  style={{
                    width: '42px',
                    height: '42px',
                    borderRadius: '12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: isActive ? 'var(--color-accent-4)' : 'var(--color-surface-2)',
                    color: 'var(--color-accent)',
                    boxShadow: 'none',
                    transform: 'none',
                    transition: 'all 0.15s',
                  }}
                >
                  {item.icon}
                </span>
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 500,
                    color: isActive ? 'var(--color-accent)' : 'var(--color-subtle)',
                  }}
                >
                  {item.label.split(' ')[0]}
                </span>
              </button>
            );
          })}

          {hasMoreItems && (
            <button
              onClick={() => setShowMore(!showMore)}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '2px',
                flex: 1,
                padding: '4px',
                border: 'none',
                backgroundColor: 'transparent',
                cursor: 'pointer',
                WebkitTapHighlightColor: 'transparent',
              }}
            >
              <span
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: isMoreActive || showMore ? 'var(--color-accent-4)' : 'var(--color-surface-2)',
                  color: 'var(--color-accent)',
                  boxShadow: 'none',
                  transition: 'all 0.15s',
                }}
              >
                <MoreHorizontal size={20} />
              </span>
              <span
                style={{
                  fontSize: '10px',
                  fontWeight: 500,
                  color: isMoreActive || showMore ? 'var(--color-accent)' : 'var(--color-subtle)',
                }}
              >
                Plus
              </span>
            </button>
          )}
        </div>
      </nav>
    </>
  );
};
