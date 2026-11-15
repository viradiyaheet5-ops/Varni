import type { NavKey } from '@/lib/navigation';

interface PlaceholderProps {
  navKey: NavKey;
}

const TITLES: Record<string, { title: string; description: string }> = {
  life: { title: 'Life Insurance', description: 'Manage life insurance policies, premiums, and coverage details for your customers.' },
  health: { title: 'Health Insurance', description: 'Track health insurance plans, family floaters, and medical coverage.' },
  motor: { title: 'Motor Insurance', description: 'Manage motor insurance policies with complete vehicle management.' },
  general: { title: 'General Insurance', description: 'Handle general insurance products — travel, home, fire, and more.' },
  policies: { title: 'Policies', description: 'View and manage all insurance policies in one place.' },
  renewals: { title: 'Renewals', description: 'Track upcoming policy renewals and send reminders to customers.' },
  followups: { title: 'Follow-ups', description: 'Schedule and track customer follow-ups and interactions.' },
  claims: { title: 'Claims', description: 'Manage insurance claims from initiation to settlement.' },
  documents: { title: 'Documents', description: 'Store and organize customer documents, policy papers, and KYC files.' },
  commission: { title: 'Commission', description: 'Track commission earnings from policies and payouts.' },
  accounts: { title: 'Accounts', description: 'Manage financial accounts, transactions, and payouts.' },
  reports: { title: 'Reports', description: 'Generate business reports and analytics dashboards.' },
  team: { title: 'Team Management', description: 'Manage your team of agents, assign leads, and track performance.' },
  'ai-advisor': { title: 'AI Advisor', description: 'Conversational AI insurance advisor powered by Gemini.' },
  compare: { title: 'Compare Policies', description: 'Side-by-side policy comparison across insurers and products.' },
  whatsapp: { title: 'WhatsApp Center', description: 'Send and track WhatsApp Business messages with approved templates.' },
  'renewal-assistant': { title: 'Renewal Assistant', description: 'Intelligent renewal follow-ups with automated task tracking.' },
  'document-scanner': { title: 'Document Scanner', description: 'Upload policy PDFs and extract key details with AI for verification.' },
  'business-assistant': { title: 'AI Business Assistant', description: 'Ask questions about your CRM data in natural language.' },
};

export default function Placeholder({ navKey }: PlaceholderProps) {
  const info = TITLES[navKey] ?? { title: 'Coming Soon', description: 'This module is under development.' };

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] text-center px-6">
      <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-teal-500 to-cyan-500 flex items-center justify-center mb-5 shadow-lg shadow-teal-500/20">
        <svg className="w-10 h-10 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      </div>
      <h2 className="text-xl font-bold text-slate-900 mb-2">{info.title}</h2>
      <p className="text-slate-500 text-sm max-w-md">{info.description}</p>
      <div className="mt-6 bg-teal-50 border border-teal-200 rounded-xl px-4 py-2.5 text-sm text-teal-700 font-medium">
        This module will be available soon
      </div>
    </div>
  );
}
