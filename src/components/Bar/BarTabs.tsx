import React from 'react';
import { BAR_TABS, BarTabId } from '../../data/Bar.data';
import AuthService from '../../services/authService';
import { filterTabsByRole, isCashier, isHostess } from '../../utils/permissions';

interface Props {
  activeTab: BarTabId;
  onTabChange: (id: BarTabId) => void;
  compact?: boolean;
  moduleName?: string;
}

export const BarTabs: React.FC<Props> = ({ activeTab, onTabChange, compact = false, moduleName = 'Bar' }) => {
  const currentUser = AuthService.getCurrentUser();
  const role = currentUser?.role?.trim().toLowerCase();
  const cashier = role === 'caisse' || role === 'caissier';
  const roleTabs = filterTabsByRole([...BAR_TABS], currentUser?.role);
  const cashierReportTabIds = new Set<string>(['rapports', 'rapport-vente']);
  const cashierTabs = cashier
    ? BAR_TABS.filter((tab) => cashierReportTabIds.has(tab.id) && !roleTabs.some((visibleTab) => visibleTab.id === tab.id))
    : [];
  const historyTabs = BAR_TABS.filter((tab) => ['historique', 'inventaire'].includes(tab.id)
    && !roleTabs.some((visibleTab) => visibleTab.id === tab.id));
  const isVipModule = moduleName.toLocaleUpperCase() === 'VIP';
  const vipCashierTabIds = new Set<string>(['commandes', 'caisse', 'rapports', 'rapport-vente']);
  const vipRestrictedTabs = isVipModule && isHostess(currentUser)
    ? BAR_TABS.filter((tab) => tab.id === 'commandes')
    : isVipModule && isCashier(currentUser)
      ? BAR_TABS.filter((tab) => vipCashierTabIds.has(tab.id))
      : null;
  const visibleTabs = (vipRestrictedTabs || [...roleTabs, ...cashierTabs, ...historyTabs])
    .filter((tab) => tab.id !== 'equipement' || currentUser?.role?.trim().toLowerCase() === 'admin');

  return (
    <div role="tablist" aria-label={`Navigation du module ${moduleName}`} className={`bar-tabs-scroll flex w-full gap-1 overflow-x-auto border border-base bg-surface scrollbar-hide ${compact ? 'rounded-xl p-0.5' : 'rounded-2xl p-1'}`}>
      {visibleTabs.map(tab => (
        <button
          key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
          onClick={() => onTabChange(tab.id as BarTabId)}
          className={`min-h-11 touch-manipulation rounded-xl px-4 font-medium transition-all whitespace-nowrap flex-shrink-0 ${compact ? 'py-2 text-xs sm:px-4' : 'sm:px-5 py-2.5 text-sm'} ${
            activeTab === tab.id
              ? 'bg-accent-4 text-accent'
              : 'text-muted hover:text-primary'
          }`}
        >
          {moduleName === 'VIP' ? `${tab.label} VIP` : tab.label}
        </button>
      ))}
    </div>
  );
};
