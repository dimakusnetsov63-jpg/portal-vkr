"use client";

import dynamic from "next/dynamic";
import { PortalProvider, usePortal } from "@/components/portal/context/PortalContext";
import { Sidebar } from "@/components/portal/layout/Sidebar";
import { Topbar } from "@/components/portal/layout/Topbar";
import { MobileTabBar } from "@/components/portal/layout/MobileTabBar";
import { ToastStack } from "@/components/portal/ui/ToastStack";
import { EmptyState, SkeletonRows } from "@/components/portal/ui/StateViews";
import { OverviewSection } from "@/components/portal/sections/OverviewSection";
import { DemandSection } from "@/components/portal/sections/demand";
import { AddressesSection, AddressDrawer } from "@/components/portal/sections/addresses";
import { CandidatesSection, RealCandidateDrawer } from "@/components/portal/sections/candidates";
import { StaffSection } from "@/components/portal/sections/staff/StaffSection";
import { KnowledgeSection } from "@/components/portal/sections/knowledge/KnowledgeSection";
import { VacanciesSection } from "@/components/portal/sections/vacancies";
import { RatesSection, RateDrawer } from "@/components/portal/sections/rates";
import { QualitySection } from "@/components/portal/sections/quality";
import { MarketingSection } from "@/components/portal/sections/MarketingSection";
import { AnalyticsSection } from "@/components/portal/sections/AnalyticsSection";
import { NotificationsSection } from "@/components/portal/sections/NotificationsSection";
import { SettingsSection } from "@/components/portal/sections/settings";
import { SectionErrorBoundary } from "@/components/portal/ui/SectionErrorBoundary";
import type { PortalUser } from "@/lib/supabase/portalAuth.types";
import styles from "./PortalApp.module.css";

const DemandSection = dynamic(() => import("@/components/portal/sections/demand/DemandSection").then(m => m.DemandSection), { loading: () => <SkeletonRows rows={4} />, ssr: false });
const AddressesSection = dynamic(() => import("@/components/portal/sections/addresses/AddressesSection").then(m => m.AddressesSection), { loading: () => <SkeletonRows rows={4} />, ssr: false });
const AddressDrawer = dynamic(() => import("@/components/portal/sections/addresses/AddressDrawer").then(m => m.AddressDrawer), { loading: () => null, ssr: false });
const CandidatesSection = dynamic(() => import("@/components/portal/sections/candidates/CandidatesSection").then(m => m.CandidatesSection), { loading: () => <SkeletonRows rows={4} />, ssr: false });
const RealCandidateDrawer = dynamic(() => import("@/components/portal/sections/candidates/RealCandidateDrawer").then(m => m.RealCandidateDrawer), { loading: () => null, ssr: false });
const StaffSection = dynamic(() => import("@/components/portal/sections/staff/StaffSection").then(m => m.StaffSection), { loading: () => <SkeletonRows rows={4} />, ssr: false });
const KnowledgeSection = dynamic(() => import("@/components/portal/sections/knowledge/KnowledgeSection").then(m => m.KnowledgeSection), { loading: () => <SkeletonRows rows={4} />, ssr: false });
const VacanciesSection = dynamic(() => import("@/components/portal/sections/vacancies/VacanciesSection").then(m => m.VacanciesSection), { loading: () => <SkeletonRows rows={4} />, ssr: false });
const RatesSection = dynamic(() => import("@/components/portal/sections/rates/RatesSection").then(m => m.RatesSection), { loading: () => <SkeletonRows rows={4} />, ssr: false });
const RateDrawer = dynamic(() => import("@/components/portal/sections/rates/RateDrawer").then(m => m.RateDrawer), { loading: () => null, ssr: false });
const QualitySection = dynamic(() => import("@/components/portal/sections/quality/QualitySection").then(m => m.QualitySection), { loading: () => <SkeletonRows rows={4} />, ssr: false });
const SettingsSection = dynamic(() => import("@/components/portal/sections/settings/SettingsSection").then(m => m.SettingsSection), { loading: () => <SkeletonRows rows={4} />, ssr: false });

function ActiveSection() {
  const { activePage, can } = usePortal();

  // Последний рубеж в интерфейсе: меню недоступные разделы не показывает,
  // middleware не пускает по ссылке, но раздел не должен рендериться и в
  // том случае, если что-то в портале вызвало goto() в обход проверки.
  // Именно право читать раздел, а не `visible`: раздел, скрытый из меню, но
  // разрешённый к просмотру, обязан открываться по прямой ссылке — так же,
  // как его пропускает middleware. Последний рубеж всё равно RLS: данные не
  // придут, даже если этот гейт обойти.
  if (!can(activePage)) {
    return (
      <EmptyState
        title="Доступ запрещён"
        text="У вашей роли нет доступа к этому разделу. Права выдаёт руководитель в разделе «Настройки»."
      />
    );
  }

  switch (activePage) {
    case "overview":
      return <OverviewSection />;
    case "demand":
      return <DemandSection />;
    case "addresses":
      return <AddressesSection />;
    case "candidates":
      return <CandidatesSection />;
    case "vacancies":
      return <VacanciesSection />;
    case "staff":
      return <StaffSection />;
    case "knowledge":
      return <KnowledgeSection />;
    case "rates":
      return <RatesSection />;
    case "quality":
      return <QualitySection />;
    case "marketing":
      return <MarketingSection />;
    case "analytics":
      return <AnalyticsSection />;
    case "notifications":
      return <NotificationsSection />;
    case "settings":
      return <SettingsSection />;
    default:
      return null;
  }
}

function PortalShell() {
  const { activePage, selectedRealCandidateId, selectedAddressId, selectedRateId } = usePortal();
  return (
    <div className={styles.app}>
      <Sidebar />
      <div className={styles.main}>
        <Topbar />
        {/*
          `key={activePage}` уже пересоздаёт поддерево при смене раздела —
          значит, и граница ошибок сбрасывается сама, без ручного сброса
          состояния. Уйти из сломанного раздела достаточно, чтобы вернуться
          к рабочему.
        */}
        <main className={styles.content} key={activePage}>
          <SectionErrorBoundary>
            <ActiveSection />
          </SectionErrorBoundary>
        </main>
      </div>
      <MobileTabBar />
      {selectedRealCandidateId && <SectionErrorBoundary><RealCandidateDrawer candidateId={selectedRealCandidateId} /></SectionErrorBoundary>}
      {selectedAddressId && <SectionErrorBoundary><AddressDrawer addressId={selectedAddressId} /></SectionErrorBoundary>}
      {selectedRateId && <SectionErrorBoundary><RateDrawer rateId={selectedRateId} /></SectionErrorBoundary>}
      <ToastStack />
    </div>
  );
}

export function PortalApp({ initialUser }: { initialUser: PortalUser }) {
  return (
    <PortalProvider initialUser={initialUser}>
      <PortalShell />
    </PortalProvider>
  );
}
