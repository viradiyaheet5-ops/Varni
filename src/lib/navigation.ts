import {
  LayoutDashboard,
  Users,
  HeartPulse,
  Car,
  FileText,
  RefreshCw,
  PhoneCall,
  ShieldCheck,
  FolderOpen,
  Wallet,
  Calculator,
  BarChart3,
  UsersRound,
  MessageSquareText,
  Sparkles,
  Scale,
  MessageCircle,
  Bot,
  ScanLine,
  FileSpreadsheet,
  History,
  BookOpen,
  DatabaseZap,
} from 'lucide-react';

export type NavKey =
  | 'dashboard'
  | 'customers'
  | 'life'
  | 'health'
  | 'motor'
  | 'general'
  | 'policies'
  | 'renewals'
  | 'followups'
  | 'communication'
  | 'claims'
  | 'vehicles'
  | 'documents'
  | 'commission'
  | 'accounts'
  | 'reports'
  | 'team'
  | 'ai-advisor'
  | 'compare'
  | 'whatsapp'
  | 'renewal-assistant'
  | 'document-scanner'
  | 'business-assistant'
  | 'excel-migration'
  | 'audit-logs'
  | 'knowledge-base'
  | 'knowledge-ingestion';

export type NavGroup = 'main' | 'insurance' | 'operations' | 'business' | 'ai';

export interface NavItem {
  key: NavKey;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
  group: NavGroup;
}

export const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard, group: 'main' },
  { key: 'customers', label: 'Customers', shortLabel: 'Customers', icon: Users, group: 'main' },
  { key: 'life', label: 'Life Insurance', shortLabel: 'Life', icon: HeartPulse, group: 'insurance' },
  { key: 'health', label: 'Health Insurance', shortLabel: 'Health', icon: ShieldCheck, group: 'insurance' },
  { key: 'motor', label: 'Motor Insurance', shortLabel: 'Motor', icon: Car, group: 'insurance' },
  { key: 'general', label: 'General Insurance', shortLabel: 'General', icon: FileText, group: 'insurance' },
  { key: 'policies', label: 'Policies', shortLabel: 'Policies', icon: FileText, group: 'operations' },
  { key: 'renewals', label: 'Renewals', shortLabel: 'Renewals', icon: RefreshCw, group: 'operations' },
  { key: 'followups', label: 'Follow-ups', shortLabel: 'Follow-ups', icon: PhoneCall, group: 'operations' },
  { key: 'communication', label: 'Communication Centre', shortLabel: 'Comms', icon: MessageSquareText, group: 'operations' },
  { key: 'claims', label: 'Claims', shortLabel: 'Claims', icon: ShieldCheck, group: 'operations' },
  { key: 'vehicles', label: 'Vehicles', shortLabel: 'Vehicles', icon: Car, group: 'operations' },
  { key: 'documents', label: 'Documents', shortLabel: 'Docs', icon: FolderOpen, group: 'operations' },
  { key: 'commission', label: 'Commission', shortLabel: 'Commission', icon: Wallet, group: 'business' },
  { key: 'accounts', label: 'Accounts', shortLabel: 'Accounts', icon: Calculator, group: 'business' },
  { key: 'reports', label: 'Reports', shortLabel: 'Reports', icon: BarChart3, group: 'business' },
  { key: 'team', label: 'Team Management', shortLabel: 'Team', icon: UsersRound, group: 'business' },
  { key: 'ai-advisor', label: 'AI Advisor', shortLabel: 'AI Advisor', icon: Sparkles, group: 'ai' },
  { key: 'compare', label: 'Compare Policies', shortLabel: 'Compare', icon: Scale, group: 'ai' },
  { key: 'whatsapp', label: 'WhatsApp Center', shortLabel: 'WhatsApp', icon: MessageCircle, group: 'ai' },
  { key: 'renewal-assistant', label: 'Renewal Assistant', shortLabel: 'Renewals AI', icon: RefreshCw, group: 'ai' },
  { key: 'document-scanner', label: 'Document Scanner', shortLabel: 'Scanner', icon: ScanLine, group: 'ai' },
  { key: 'business-assistant', label: 'AI Business Assistant', shortLabel: 'Biz AI', icon: Bot, group: 'ai' },
  { key: 'excel-migration', label: 'Excel Migration', shortLabel: 'Import', icon: FileSpreadsheet, group: 'business' },
  { key: 'audit-logs', label: 'Audit Trail', shortLabel: 'Audit', icon: History, group: 'business' },
  { key: 'knowledge-base', label: 'AI Knowledge Base', shortLabel: 'Knowledge', icon: BookOpen, group: 'ai' },
  { key: 'knowledge-ingestion', label: 'Knowledge Ingestion', shortLabel: 'Ingestion', icon: DatabaseZap, group: 'ai' },
];

// Items shown in the bottom mobile nav
export const MOBILE_NAV_KEYS: NavKey[] = ['dashboard', 'customers', 'ai-advisor', 'renewal-assistant', 'business-assistant'];
