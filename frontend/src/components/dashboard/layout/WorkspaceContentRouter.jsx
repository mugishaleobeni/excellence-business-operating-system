import React, { Suspense } from 'react'
import OverviewDashboardView from '../overview/OverviewDashboardView'
import { lazyWithRetry } from '../../../utils/lazyWithRetry'

const WhereIsMyMoneyPanel = lazyWithRetry(() => import('../WhereIsMyMoneyPanel'))
const FarmingEnhancementsPanel = lazyWithRetry(() => import('../FarmingEnhancementsPanel'))
const DocumentsAndIntegrationsPanel = lazyWithRetry(() => import('../DocumentsAndIntegrationsPanel'))
const DocumentsAndSharingPanel = lazyWithRetry(() => import('../documents/DocumentsAndSharingPanel'))
const UniversalReportPanel = lazyWithRetry(() => import('../UniversalReportPanel'))
const InteractiveModulePanel = lazyWithRetry(() => import('../InteractiveModulePanel'))
const TrainingAcademyView = lazyWithRetry(() => import('../training/TrainingAcademyView'))
const BranchSettingsCard = lazyWithRetry(() => import('../settings/BranchSettingsCard'))

function PanelFallback() {
  return (
    <div className="exbos-glass-card p-10 rounded-2xl flex items-center justify-center gap-3 text-xs text-[#9EDCFF]">
      <div className="w-5 h-5 rounded-full border-2 border-[#218DFF] border-t-transparent animate-spin" />
      <span>Loading module...</span>
    </div>
  )
}

export default function WorkspaceContentRouter({
  searchQuery = '',
  activeArchId = 'buy-and-sell',
  currentArch = {},
  activeModule = 'Overview',
  activePage = 'Dashboard',
  handleArchSwitch = () => {},
  handleModuleClick = () => {},
  navigateToModulePage = () => {},
  setActiveModule = () => {},
  setActivePage = () => {},
  availableWidgets = [],
  isCardVisible = () => true,
  handleRemoveCard = () => {},
  widgetStyle = () => ({}),
  filteredWidgets = [],
  handleToggleWidget = () => {},
  setVisibleMetricCards = () => {},
  archTransactions = [],
  hideFinancials = false,
  setHideFinancials = () => {},
  user = null,
  liveDashboardData = {},
  notifOpen = false,
  setNotifOpen = () => {},
  activeBusinessAlerts = [],
  onLogout = () => {},
  addDemoRecord = () => {},
  widgetSearch = '',
  setWidgetSearch = () => {},
  overviewPeriod = 'This month',
  setOverviewPeriod = () => {},
  overviewCustomStart = '',
  setOverviewCustomStart = () => {},
  overviewCustomEnd = '',
  setOverviewCustomEnd = () => {}
}) {
  if (activePage === 'Where Is My Money' || activeModule === 'Finance') {
    return (
      <Suspense fallback={<PanelFallback />}>
        <WhereIsMyMoneyPanel activeArchId={activeArchId} />
      </Suspense>
    )
  }

  if (activeModule === 'Reports') {
    return (
      <Suspense fallback={<PanelFallback />}>
        <UniversalReportPanel
          activePage={activePage}
          activeArchId={activeArchId}
          currentArch={currentArch}
          navigateToModulePage={navigateToModulePage}
        />
      </Suspense>
    )
  }

  if (activeModule === 'Documents') {
    return (
      <Suspense fallback={<PanelFallback />}>
        <DocumentsAndSharingPanel
          activePage={activePage}
          activeArchId={activeArchId}
        />
      </Suspense>
    )
  }

  if (activeModule === 'Branches') {
    return (
      <Suspense fallback={<PanelFallback />}>
        <BranchSettingsCard
          activeArchId={activeArchId}
          currentArch={currentArch}
          activePage={activePage}
        />
      </Suspense>
    )
  }

  if (activeModule === 'Training') {
    return (
      <Suspense fallback={<PanelFallback />}>
        <TrainingAcademyView activeArchId={activeArchId} />
      </Suspense>
    )
  }

  if (activeModule === 'Integrations') {
    return (
      <Suspense fallback={<PanelFallback />}>
        <DocumentsAndIntegrationsPanel
          mode="integrations"
          activePage={activePage}
          activeArchId={activeArchId}
        />
      </Suspense>
    )
  }

  if (
    activeArchId === 'agriculture' &&
    activePage === 'Survival Runway & AI Advice'
  ) {
    return (
      <Suspense fallback={<PanelFallback />}>
        <FarmingEnhancementsPanel activeSubPage={activePage} />
      </Suspense>
    )
  }

  if (activeModule !== 'Overview' || activePage !== 'Dashboard') {
    return (
      <Suspense fallback={<PanelFallback />}>
        <InteractiveModulePanel
          searchQuery={searchQuery}
          activeArchId={activeArchId}
          currentArch={currentArch}
          activeModule={activeModule}
          activePage={activePage}
          onSwitchArch={handleArchSwitch}
          onSwitchPage={(mod, page) => {
            setActiveModule(mod)
            setActivePage(page)
          }}
        />
      </Suspense>
    )
  }

  return (
    <OverviewDashboardView
      currentArch={currentArch}
      activeArchId={activeArchId}
      handleModuleClick={handleModuleClick}
      navigateToModulePage={navigateToModulePage}
      setActivePage={setActivePage}
      availableWidgets={availableWidgets}
      isCardVisible={isCardVisible}
      handleRemoveCard={handleRemoveCard}
      widgetStyle={widgetStyle}
      filteredWidgets={filteredWidgets}
      handleToggleWidget={handleToggleWidget}
      setVisibleMetricCards={setVisibleMetricCards}
      archTransactions={archTransactions}
      hideFinancials={hideFinancials}
      setHideFinancials={setHideFinancials}
      user={user}
      liveDashboardData={liveDashboardData}
      notifOpen={notifOpen}
      setNotifOpen={setNotifOpen}
      activeBusinessAlerts={activeBusinessAlerts}
      onLogout={onLogout}
      addDemoRecord={addDemoRecord}
      widgetSearch={widgetSearch}
      setWidgetSearch={setWidgetSearch}
      overviewPeriod={overviewPeriod}
      setOverviewPeriod={setOverviewPeriod}
      overviewCustomStart={overviewCustomStart}
      setOverviewCustomStart={setOverviewCustomStart}
      overviewCustomEnd={overviewCustomEnd}
      setOverviewCustomEnd={setOverviewCustomEnd}
    />
  )
}

