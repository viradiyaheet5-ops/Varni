import { useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import AuthPage from '@/pages/AuthPage';
import Layout from '@/components/Layout';
import Dashboard from '@/pages/Dashboard';
import Customers from '@/pages/Customers';
import Placeholder from '@/pages/Placeholder';
import Renewals from '@/pages/Renewals';
import PoliciesPage from '@/pages/PoliciesPage';
import ClaimsPage from '@/pages/ClaimsPage';
import FollowUpsPage from '@/pages/FollowUpsPage';
import DocumentsPage from '@/pages/DocumentsPage';
import InsuranceTypePage from '@/pages/InsuranceTypePage';
import VehiclesPage from '@/pages/VehiclesPage';
import CommissionPage from '@/pages/CommissionPage';
import AccountsPage from '@/pages/AccountsPage';
import CommunicationCentre from '@/pages/CommunicationCentre';
import AiAdvisor from '@/pages/AiAdvisor';
import ComparePolicies from '@/pages/ComparePolicies';
import WhatsappCenter from '@/pages/WhatsappCenter';
import RenewalAssistant from '@/pages/RenewalAssistant';
import DocumentScanner from '@/pages/DocumentScanner';
import BusinessAssistant from '@/pages/BusinessAssistant';
import KnowledgeBase from '@/pages/KnowledgeBase';
import KnowledgeIngestion from '@/pages/KnowledgeIngestion';
import ExcelMigration from '@/pages/ExcelMigration';
import AuditLogs from '@/pages/AuditLogs';
import type { NavKey } from '@/lib/navigation';
import type { Customer } from '@/types';
import { PageTransition } from '@/components/Animated';
import StartupSplash from '@/components/StartupSplash';
import PwaBridge from '@/components/PwaBridge';

function AppContent() {
  const { user, loading } = useAuth();
  const [activeNav, setActiveNav] = useState<NavKey>('dashboard');
  const [preselectCustomer, setPreselectCustomer] = useState<Customer | null>(null);
  const [showSplash, setShowSplash] = useState(true);
  const completeSplash = useCallback(() => setShowSplash(false), []);

  useEffect(() => {
    document.body.classList.toggle('splash-active', showSplash);
    return () => document.body.classList.remove('splash-active');
  }, [showSplash]);

  const handleNavigate = (key: NavKey) => {
    setPreselectCustomer(null);
    setActiveNav(key);
  };

  const handleSelectCustomer = (customer: Customer) => {
    setPreselectCustomer(customer);
    setActiveNav('customers');
  };

  const renderPage = () => {
    switch (activeNav) {
      case 'dashboard':
        return <Dashboard onNavigate={handleNavigate} onSelectCustomer={handleSelectCustomer} />;
      case 'customers':
        return <Customers preselectCustomer={preselectCustomer} onPreselectConsumed={() => setPreselectCustomer(null)} />;
      case 'life':
        return <InsuranceTypePage policyType="life" />;
      case 'health':
        return <InsuranceTypePage policyType="health" />;
      case 'motor':
        return <InsuranceTypePage policyType="motor" />;
      case 'general':
        return <InsuranceTypePage policyType="general" />;
      case 'policies':
        return <PoliciesPage />;
      case 'followups':
        return <FollowUpsPage />;
      case 'claims':
        return <ClaimsPage />;
      case 'vehicles':
        return <VehiclesPage />;
      case 'commission':
        return <CommissionPage />;
      case 'accounts':
        return <AccountsPage />;
      case 'documents':
        return <DocumentsPage />;
      case 'renewals':
        return <Renewals />;
      case 'communication':
        return <CommunicationCentre />;
      case 'ai-advisor':
        return <AiAdvisor preselectCustomer={preselectCustomer} onPreselectConsumed={() => setPreselectCustomer(null)} />;
      case 'compare':
        return <ComparePolicies />;
      case 'whatsapp':
        return <WhatsappCenter />;
      case 'renewal-assistant':
        return <RenewalAssistant />;
      case 'document-scanner':
        return <DocumentScanner />;
      case 'business-assistant':
        return <BusinessAssistant />;
      case 'excel-migration':
        return <ExcelMigration />;
      case 'audit-logs':
        return <AuditLogs />;
      case 'knowledge-base':
        return <KnowledgeBase />;
      case 'knowledge-ingestion':
        return <KnowledgeIngestion />;
      default:
        return <Placeholder navKey={activeNav} />;
    }
  };

  const appView = loading ? (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-slate-100 flex items-center justify-center">
      <div className="flex flex-col items-center gap-4">
        <div className="relative w-20 h-20 flex items-center justify-center">
          <img src="/20230809_152739.png" alt="Varni Insurance" className="w-16 h-16 object-contain rounded-2xl shadow-sm" />
          <div className="absolute -inset-1.5 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spinner" aria-hidden="true" />
        </div>
        <p className="text-slate-600 text-sm font-semibold tracking-wide">Varni Insurance</p>
      </div>
    </div>
  ) : !user ? (
    <AuthPage />
  ) : (
    <Layout activeKey={activeNav} onNavigate={handleNavigate}>
      <PageTransition pageKey={activeNav}>{renderPage()}</PageTransition>
    </Layout>
  );

  return (
    <>
      {appView}
      {showSplash && <StartupSplash onComplete={completeSplash} />}
      {user && <PwaBridge />}
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
