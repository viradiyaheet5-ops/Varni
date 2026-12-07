import { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Shield,
  RefreshCw,
  PhoneCall,
  Car,
  Plus,
  Clock,
  ArrowRight,
  CheckCircle2,
  TrendingUp,
  UserPlus,
  IndianRupee,
  Calendar,
  MessageCircle,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatDate, formatINR, getAvatarColor } from '@/lib/utils';
import type { Customer, Policy, Activity, ActivityType } from '@/types';
import type { NavKey } from '@/lib/navigation';
import CustomerForm from '@/components/CustomerForm';
import CustomerPicker from '@/components/CustomerPicker';
import { PolicyForm } from '@/components/PoliciesSection';
import { VehicleForm } from '@/components/VehiclesSection';
import { ActivityForm } from '@/components/ActivitiesSection';
import RenewalMessageComposer from '@/components/RenewalMessageComposer';
import SecurityAdvisor from '@/components/SecurityAdvisor';
import { buildPolicySubject } from '@/lib/renewalMessages';
import { getAgentName } from '@/lib/communications';
import { AnimatedNumber } from '@/components/Animated';
import { useAuth } from '@/context/AuthContext';

interface DashboardProps {
  onNavigate: (key: NavKey) => void;
  onSelectCustomer: (customer: Customer) => void;
}

interface DashboardStats {
  totalCustomers: number;
  activePolicies: number;
  expiringSoon: number;
  overdueRenewals: number;
  followupsToday: number;
  totalVehicles: number;
  totalPremium: number;
}

interface PolicyWithCustomer extends Policy {
  customers: { id: string; first_name: string; last_name: string; phone: string; whatsapp_opt_out: boolean } | null;
}

interface ActivityWithCustomer extends Activity {
  customers: { first_name: string; last_name: string } | null;
}

interface PortfolioRow {
  policy_type: string;
  premium: number | null;
}

type QuickAction = 'addCustomer' | 'addPolicy' | 'addVehicle' | 'scheduleFollowup' | null;

const ACTIVITY_META: Record<ActivityType, { label: string; icon: typeof PhoneCall; color: string }> = {
  call: { label: 'Call', icon: PhoneCall, color: 'bg-teal-50 text-teal-600' },
  meeting: { label: 'Meeting', icon: Users, color: 'bg-blue-50 text-blue-600' },
  whatsapp: { label: 'WhatsApp', icon: PhoneCall, color: 'bg-emerald-50 text-emerald-600' },
  email: { label: 'Email', icon: Clock, color: 'bg-amber-50 text-amber-600' },
  note: { label: 'Note', icon: Clock, color: 'bg-slate-100 text-slate-600' },
  visit: { label: 'Visit', icon: Clock, color: 'bg-rose-50 text-rose-600' },
};

function todayISO(): string {
  return new Date().toISOString().split('T')[0];
}

function thirtyDaysAheadISO(): string {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d.toISOString().split('T')[0];
}

export default function Dashboard({ onNavigate, onSelectCustomer }: DashboardProps) {
  const [stats, setStats] = useState<DashboardStats>({
    totalCustomers: 0,
    activePolicies: 0,
    expiringSoon: 0,
    overdueRenewals: 0,
    followupsToday: 0,
    totalVehicles: 0,
    totalPremium: 0,
  });
  const [portfolio, setPortfolio] = useState<Record<string, { count: number; premium: number }>>({});
  const [recentCustomers, setRecentCustomers] = useState<Customer[]>([]);
  const [upcomingRenewals, setUpcomingRenewals] = useState<PolicyWithCustomer[]>([]);
  const [followupsToday, setFollowupsToday] = useState<ActivityWithCustomer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [quickAction, setQuickAction] = useState<QuickAction>(null);
  const [pickerAction, setPickerAction] = useState<QuickAction>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [renewalToMessage, setRenewalToMessage] = useState<PolicyWithCustomer | null>(null);
  const { user } = useAuth();

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);

    const today = todayISO();
    const thirtyAhead = thirtyDaysAheadISO();

    const [
      recentCustomersRes,
      totalCustomersRes,
      activePoliciesRes,
      expiringPoliciesRes,
      overduePoliciesRes,
      followupsRes,
      vehiclesRes,
      activePortfolioRes,
    ] = await Promise.all([
      supabase.from('customers').select('*').order('created_at', { ascending: false }).limit(5),
      supabase.from('customers').select('id', { count: 'exact', head: true }),
      supabase.from('policies').select('id', { count: 'exact', head: true }).eq('status', 'active'),
      supabase.from('policies').select('id', { count: 'exact', head: true }).eq('status', 'active').gte('expiry_date', today).lte('expiry_date', thirtyAhead),
      supabase.from('policies').select('id', { count: 'exact', head: true }).eq('status', 'active').lt('expiry_date', today),
      supabase.from('activities').select('id', { count: 'exact', head: true }).not('next_follow_up', 'is', null).lte('next_follow_up', today),
      supabase.from('vehicles').select('id', { count: 'exact', head: true }),
      supabase.from('policies').select('policy_type, premium').eq('status', 'active').limit(5000),
    ]);

    if (recentCustomersRes.error || totalCustomersRes.error || activePoliciesRes.error || expiringPoliciesRes.error ||
        overduePoliciesRes.error || followupsRes.error || vehiclesRes.error || activePortfolioRes.error) {
      setError('Could not load dashboard data. Please try again.');
      setLoading(false);
      return;
    }

    const portfolioRows = (activePortfolioRes.data ?? []) as PortfolioRow[];
    const nextPortfolio = portfolioRows.reduce<Record<string, { count: number; premium: number }>>((result, row) => {
      const current = result[row.policy_type] ?? { count: 0, premium: 0 };
      result[row.policy_type] = {
        count: current.count + 1,
        premium: current.premium + (row.premium ?? 0),
      };
      return result;
    }, {});
    setPortfolio(nextPortfolio);
    setStats({
      totalCustomers: totalCustomersRes.count ?? 0,
      activePolicies: activePoliciesRes.count ?? 0,
      expiringSoon: expiringPoliciesRes.count ?? 0,
      overdueRenewals: overduePoliciesRes.count ?? 0,
      followupsToday: followupsRes.count ?? 0,
      totalVehicles: vehiclesRes.count ?? 0,
      totalPremium: portfolioRows.reduce((total, row) => total + (row.premium ?? 0), 0),
    });
    setRecentCustomers(recentCustomersRes.data ?? []);

    const [renewalsRes, followupsDataRes] = await Promise.all([
      supabase
        .from('policies')
        .select('*, customers(id, first_name, last_name, phone, whatsapp_opt_out)')
        .eq('status', 'active')
        .gte('expiry_date', today)
        .lte('expiry_date', thirtyAhead)
        .order('expiry_date', { ascending: true })
        .limit(10),
      supabase
        .from('activities')
        .select('*, customers(first_name, last_name)')
        .not('next_follow_up', 'is', null)
        .lte('next_follow_up', today)
        .order('next_follow_up', { ascending: true })
        .limit(10),
    ]);

    if (renewalsRes.error || followupsDataRes.error) {
      setError('Could not load some dashboard data. Please try again.');
    } else {
      setUpcomingRenewals((renewalsRes.data as unknown as PolicyWithCustomer[]) ?? []);
      setFollowupsToday((followupsDataRes.data as unknown as ActivityWithCustomer[]) ?? []);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleCompleteFollowup = async (activityId: string) => {
    const { error: err } = await supabase
      .from('activities')
      .update({ outcome: 'Completed', next_follow_up: null, updated_at: new Date().toISOString() })
      .eq('id', activityId);
    if (err) {
      setError('Could not mark this follow-up as completed. Please try again.');
      return;
    }
    setFollowupsToday((prev) => prev.filter((a) => a.id !== activityId));
    setStats((prev) => ({ ...prev, followupsToday: Math.max(0, prev.followupsToday - 1) }));
  };

  const handleOpenRenewalCustomer = async (customerId: string) => {
    const { data, error: err } = await supabase.from('customers').select('*').eq('id', customerId).maybeSingle();
    if (err || !data) {
      setError('Could not open this customer. Please try again.');
      return;
    }
    onSelectCustomer(data as Customer);
  };

  const handleCustomerSaved = () => {
    setQuickAction(null);
    loadDashboard();
  };

  const handleChildFormSaved = () => {
    setQuickAction(null);
    setSelectedCustomer(null);
    setPickerAction(null);
    loadDashboard();
  };

  const statCards = [
    { label: 'Total customers', value: stats.totalCustomers, icon: Users, color: 'teal', key: 'customers' as NavKey },
    { label: 'Active policies', value: stats.activePolicies, icon: Shield, color: 'blue', key: 'policies' as NavKey },
    { label: 'Premium portfolio', display: formatINR(stats.totalPremium), icon: IndianRupee, color: 'emerald', key: 'policies' as NavKey },
    { label: 'Renewals due', value: stats.expiringSoon, icon: Clock, color: 'amber', key: 'renewals' as NavKey },
  ];

  const colorClasses: Record<string, string> = {
    teal: 'bg-teal-50 text-teal-600',
    blue: 'bg-blue-50 text-blue-600',
    amber: 'bg-amber-50 text-amber-600',
    rose: 'bg-rose-50 text-rose-600',
    orange: 'bg-orange-50 text-orange-600',
    emerald: 'bg-emerald-50 text-emerald-600',
  };

  const quickActions = [
    { label: 'Add customer', icon: UserPlus, onClick: () => setQuickAction('addCustomer') },
    { label: 'Add policy', icon: Shield, onClick: () => setPickerAction('addPolicy') },
    { label: 'Add vehicle', icon: Car, onClick: () => setPickerAction('addVehicle') },
    { label: 'Schedule follow-up', icon: Calendar, onClick: () => setPickerAction('scheduleFollowup') },
  ];

  const portfolioCategories = [
    { key: 'life', label: 'Life', color: 'bg-[#76aa91]' },
    { key: 'health', label: 'Health', color: 'bg-[#5f9b7d]' },
    { key: 'motor', label: 'Motor', color: 'bg-[#d2aa58]' },
    { key: 'general', label: 'General', color: 'bg-[#91bbaa]' },
  ];
  const maxPortfolioCount = Math.max(1, ...portfolioCategories.map((category) => portfolio[category.key]?.count ?? 0));

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      {/* Dashboard heading */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-slate-500">Good morning, {user?.email?.split('@')[0] ?? 'Agent'}</p>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#20332c] mt-1">Business overview</h2>
          <p className="text-sm text-slate-500 mt-1">
            {loading
              ? 'Loading your latest activity...'
              : `${stats.followupsToday} follow-up${stats.followupsToday !== 1 ? 's' : ''} and ${stats.expiringSoon + stats.overdueRenewals} renewal${stats.expiringSoon + stats.overdueRenewals !== 1 ? 's' : ''} need your attention.`}
          </p>
        </div>
        <button
          onClick={() => setQuickAction('addCustomer')}
          className="inline-flex items-center justify-center gap-2 bg-[#145d49] hover:bg-[#0f4d3c] text-white font-semibold text-sm px-4 py-3 rounded-xl shadow-sm transition-all active:scale-[0.98]"
        >
          <Plus className="w-4 h-4" /> Add customer
        </button>
      </div>

      {/* Error banner */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 flex items-start justify-between gap-3">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-red-500 hover:text-red-700 flex-shrink-0">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Stat cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-3">
        {statCards.map((stat) => {
          const Icon = stat.icon;
          return (
            <button
              key={stat.label}
              onClick={() => onNavigate(stat.key)}
              className="bg-white rounded-2xl p-4 lg:p-5 border border-slate-100 shadow-[0_8px_24px_rgba(30,63,49,0.06)] hover:border-[#b9d9c9] transition-all text-left group motion-card"
            >
              <div className="flex items-start justify-between mb-4">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${colorClasses[stat.color]}`}>
                  <Icon className="w-4 h-4" />
                </div>
                <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-teal-600 transition-colors" />
              </div>
              <p className="text-xl sm:text-2xl font-bold text-[#20332c] tracking-tight">
                {loading ? '...' : ('display' in stat ? stat.display : <AnimatedNumber value={stat.value} />)}
              </p>
              <p className="text-xs text-slate-500 mt-1">{stat.label}</p>
            </button>
          );
        })}
      </div>

      {/* Quick actions */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-[0_8px_24px_rgba(30,63,49,0.04)] p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-bold text-slate-900 text-sm">Quick actions</h3>
          <span className="text-xs text-slate-400">Common tasks</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2 sm:gap-3">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.label}
                onClick={action.onClick}
                className="flex items-center gap-2 p-3 rounded-xl border border-slate-200 hover:border-teal-300 hover:bg-teal-50 transition-all text-left group motion-card"
              >
                <div className="w-9 h-9 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center flex-shrink-0 group-hover:bg-teal-100">
                  <Icon className="w-4 h-4" />
                </div>
                <span className="text-sm font-semibold text-slate-700">{action.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live portfolio snapshot */}
      <div className="grid lg:grid-cols-[minmax(0,1.45fr)_minmax(260px,0.75fr)] gap-4 sm:gap-5">
        <section className="bg-white rounded-2xl border border-slate-100 shadow-[0_8px_24px_rgba(30,63,49,0.06)] p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4 mb-6">
            <div>
              <h3 className="font-bold text-[#20332c]">Portfolio performance</h3>
              <p className="text-xs text-slate-500 mt-1">Live active policy mix by insurance category</p>
            </div>
            <div className="text-right">
              <p className="text-xl font-bold text-[#145d49]">{loading ? '...' : formatINR(stats.totalPremium)}</p>
              <p className="text-[11px] text-slate-400">active premium total</p>
            </div>
          </div>
          <div className="h-48 flex items-end justify-around gap-3 border-b border-slate-100 px-2 sm:px-6">
            {portfolioCategories.map((category) => {
              const item = portfolio[category.key] ?? { count: 0, premium: 0 };
              const height = item.count === 0 ? 3 : Math.max(12, Math.round((item.count / maxPortfolioCount) * 100));
              return (
                <div key={category.key} className="h-full flex-1 flex flex-col items-center justify-end gap-2 max-w-24">
                  <span className="text-xs font-semibold text-slate-500">{loading ? '—' : item.count}</span>
                  <div className={`w-full max-w-12 rounded-t-lg ${category.color} transition-all duration-700`} style={{ height: `${height}%` }} />
                  <span className="text-[11px] text-slate-500 pb-2">{category.label}</span>
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 mt-4">
            {portfolioCategories.map((category) => (
              <div key={category.key} className="flex items-center gap-1.5 text-xs text-slate-500">
                <span className={`w-2 h-2 rounded-full ${category.color}`} />
                {category.label}: {loading ? '—' : formatINR(portfolio[category.key]?.premium ?? 0)}
              </div>
            ))}
          </div>
        </section>

        <section className="bg-[#145d49] rounded-2xl p-5 sm:p-6 text-white shadow-[0_8px_24px_rgba(20,93,73,0.18)]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-100/80">Needs attention</p>
              <h3 className="font-bold text-lg mt-1">Renewal outlook</h3>
            </div>
            <RefreshCw className="w-5 h-5 text-emerald-200" />
          </div>
          <div className="grid grid-cols-2 gap-3 mt-7">
            <div className="rounded-xl bg-white/10 p-3"><p className="text-2xl font-bold">{loading ? '—' : stats.expiringSoon}</p><p className="text-xs text-emerald-100/80 mt-1">Due in 30 days</p></div>
            <div className="rounded-xl bg-white/10 p-3"><p className="text-2xl font-bold">{loading ? '—' : stats.overdueRenewals}</p><p className="text-xs text-emerald-100/80 mt-1">Overdue</p></div>
            <div className="rounded-xl bg-white/10 p-3"><p className="text-2xl font-bold">{loading ? '—' : stats.followupsToday}</p><p className="text-xs text-emerald-100/80 mt-1">Follow-ups</p></div>
            <div className="rounded-xl bg-white/10 p-3"><p className="text-2xl font-bold">{loading ? '—' : stats.totalVehicles}</p><p className="text-xs text-emerald-100/80 mt-1">Vehicles</p></div>
          </div>
          <button onClick={() => onNavigate('renewals')} className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-white hover:text-emerald-100">Open renewals <ArrowRight className="w-4 h-4" /></button>
        </section>
      </div>

      {/* Security Advisor */}
      <SecurityAdvisor />

      <div className="grid lg:grid-cols-2 gap-4 sm:gap-6">
        {/* Recent customers */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="flex items-center justify-between p-5 border-b border-slate-100">
            <h3 className="font-bold text-slate-900">Recent Customers</h3>
            <button
              onClick={() => onNavigate('customers')}
              className="text-sm font-semibold text-teal-600 hover:text-teal-700 flex items-center gap-1"
            >
              View all <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-50">
            {loading ? (
              <div className="p-8 text-center">
                <div className="w-8 h-8 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spinner mx-auto" />
                <p className="text-slate-400 text-sm mt-2">Loading customers...</p>
              </div>
            ) : recentCustomers.length === 0 ? (
              <div className="p-8 text-center">
                <Users className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p className="text-slate-500 text-sm">No customers yet</p>
                <button
                  onClick={() => setQuickAction('addCustomer')}
                  className="text-teal-600 text-sm font-semibold mt-2 hover:text-teal-700"
                >
                  Add your first customer
                </button>
              </div>
            ) : (
              recentCustomers.map((customer) => {
                const fullName = `${customer.first_name} ${customer.last_name}`;
                return (
                  <button
                    key={customer.id}
                    onClick={() => onSelectCustomer(customer)}
                    style={{ animationDelay: `${recentCustomers.indexOf(customer) * 55}ms` }}
                    className="w-full flex items-center gap-4 p-4 hover:bg-slate-50 transition-colors text-left animate-page-enter"
                  >
                    <div className={`w-10 h-10 rounded-full ${getAvatarColor(fullName)} text-white flex items-center justify-center text-sm font-semibold flex-shrink-0`}>
                      {customer.first_name.charAt(0)}{customer.last_name.charAt(0)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900 text-sm truncate">{fullName}</p>
                      <p className="text-slate-500 text-xs truncate">{customer.phone}</p>
                    </div>
                    <StatusBadge status={customer.status} />
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Today's follow-ups */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="flex items-center justify-between p-5 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <PhoneCall className="w-4 h-4 text-teal-600" />
              <h3 className="font-bold text-slate-900">Today's Follow-ups</h3>
              {!loading && followupsToday.length > 0 && (
                <span className="bg-rose-50 text-rose-600 text-xs font-bold px-2 py-0.5 rounded-full">{followupsToday.length}</span>
              )}
            </div>
          </div>
          <div className="divide-y divide-slate-50 max-h-[400px] overflow-y-auto">
            {loading ? (
              <div className="p-8 text-center">
                <div className="w-8 h-8 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spinner mx-auto" />
                <p className="text-slate-400 text-sm mt-2">Loading follow-ups...</p>
              </div>
            ) : followupsToday.length === 0 ? (
              <div className="p-8 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-300 mx-auto mb-2" />
                <p className="text-slate-500 text-sm">All caught up! No pending follow-ups.</p>
              </div>
            ) : (
              followupsToday.map((activity) => {
                const meta = ACTIVITY_META[activity.activity_type];
                const Icon = meta.icon;
                const customerName = activity.customers
                  ? `${activity.customers.first_name} ${activity.customers.last_name}`
                  : 'Unknown';
                const isOverdue = activity.next_follow_up && activity.next_follow_up < todayISO();
                return (
                  <div key={activity.id} className="p-4 hover:bg-slate-50 transition-colors animate-page-enter" style={{ animationDelay: `${followupsToday.indexOf(activity) * 55}ms` }}>
                    <div className="flex items-start gap-3">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${meta.color}`}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-slate-500 uppercase tracking-wide">{meta.label}</span>
                          {isOverdue && (
                            <span className="text-[10px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded-full">OVERDUE</span>
                          )}
                        </div>
                        <p className="font-semibold text-slate-900 text-sm mt-0.5 truncate">
                          {activity.title || customerName}
                        </p>
                        <p className="text-slate-500 text-xs mt-0.5 truncate">{customerName}</p>
                        {activity.description && (
                          <p className="text-slate-400 text-xs mt-1 line-clamp-2">{activity.description}</p>
                        )}
                        <div className="flex items-center gap-2 mt-2">
                          <span className="text-xs text-slate-400 flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            {formatDate(activity.next_follow_up)}
                          </span>
                        </div>
                      </div>
                      <button
                        onClick={() => handleCompleteFollowup(activity.id)}
                        className="flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 rounded-lg transition-colors flex-shrink-0"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Done
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Upcoming renewals — full width */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between p-5 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-amber-600" />
            <h3 className="font-bold text-slate-900">Upcoming Renewals (30 days)</h3>
            {!loading && upcomingRenewals.length > 0 && (
              <span className="bg-amber-50 text-amber-600 text-xs font-bold px-2 py-0.5 rounded-full">{upcomingRenewals.length}</span>
            )}
          </div>
        </div>
        <div className="divide-y divide-slate-50">
          {loading ? (
            <div className="p-8 text-center">
              <div className="w-8 h-8 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spinner mx-auto" />
              <p className="text-slate-400 text-sm mt-2">Loading renewals...</p>
            </div>
          ) : upcomingRenewals.length === 0 ? (
            <div className="p-8 text-center">
              <TrendingUp className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="text-slate-500 text-sm">No policies expiring in the next 30 days.</p>
            </div>
          ) : (
            upcomingRenewals.map((policy) => {
              const customerName = policy.customers
                ? `${policy.customers.first_name} ${policy.customers.last_name}`
                : 'Unknown';
              const daysUntilExpiry = policy.expiry_date
                ? Math.ceil((new Date(policy.expiry_date).getTime() - new Date(todayISO()).getTime()) / (1000 * 60 * 60 * 24))
                : null;
              return (
                <div key={policy.id} className="p-3 sm:p-4 hover:bg-slate-50 transition-colors flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 animate-page-enter" style={{ animationDelay: `${upcomingRenewals.indexOf(policy) * 55}ms` }}>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-slate-900 text-sm truncate">{customerName}</p>
                      <span className="text-xs text-slate-400">{policy.insurer}</span>
                    </div>
                    <p className="text-slate-500 text-xs mt-0.5 truncate">{policy.policy_number}</p>
                  </div>
                  <div className="text-left sm:text-right sm:flex-shrink-0">
                    <p className="text-sm font-semibold text-amber-600">{formatDate(policy.expiry_date)}</p>
                    {daysUntilExpiry != null && (
                      <p className="text-xs text-slate-400 mt-0.5">
                        {daysUntilExpiry === 0 ? 'Today' : daysUntilExpiry === 1 ? '1 day left' : `${daysUntilExpiry} days left`}
                      </p>
                    )}
                  </div>
                  <div className="flex sm:flex-col gap-1.5 sm:ml-auto">
                    <button
                      onClick={() => handleOpenRenewalCustomer(policy.customer_id)}
                      className="flex items-center justify-center gap-1 text-xs font-semibold text-teal-600 hover:text-teal-700 bg-teal-50 hover:bg-teal-100 px-3 py-1.5 rounded-lg transition-colors"
                    >
                      View <ArrowRight className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => setRenewalToMessage(policy)}
                      disabled={!policy.customers}
                      className="flex items-center justify-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50"
                    >
                      <MessageCircle className="w-3 h-3" /> Message
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {renewalToMessage && renewalToMessage.customers && (
        <RenewalMessageComposer
          customer={renewalToMessage.customers}
          subject={buildPolicySubject(renewalToMessage)}
          agentName={getAgentName(user)}
          onClose={() => setRenewalToMessage(null)}
        />
      )}

      {/* Quick action: Add Customer form */}
      {quickAction === 'addCustomer' && (
        <CustomerForm
          initial={null}
          onSave={async (data) => {
            const { error: err } = await supabase.from('customers').insert(data);
            if (err) return { error: 'Could not create this customer. Please try again.' };
            handleCustomerSaved();
            return { error: null };
          }}
          onCancel={() => setQuickAction(null)}
        />
      )}

      {/* Customer picker for policy/vehicle/followup quick actions */}
      {pickerAction && (
        <CustomerPicker
          title={
            pickerAction === 'addPolicy' ? 'Select Customer for Policy'
            : pickerAction === 'addVehicle' ? 'Select Customer for Vehicle'
            : 'Select Customer for Follow-up'
          }
          onSelect={(customer) => {
            setSelectedCustomer(customer);
            setQuickAction(pickerAction);
            setPickerAction(null);
          }}
          onClose={() => setPickerAction(null)}
        />
      )}

      {/* Quick action forms with selected customer */}
      {quickAction === 'addPolicy' && selectedCustomer && (
        <PolicyForm
          customerId={selectedCustomer.id}
          initial={null}
          onClose={() => { setQuickAction(null); setSelectedCustomer(null); }}
          onSaved={handleChildFormSaved}
        />
      )}
      {quickAction === 'addVehicle' && selectedCustomer && (
        <VehicleForm
          customerId={selectedCustomer.id}
          initial={null}
          onClose={() => { setQuickAction(null); setSelectedCustomer(null); }}
          onSaved={handleChildFormSaved}
        />
      )}
      {quickAction === 'scheduleFollowup' && selectedCustomer && (
        <ActivityForm
          customerId={selectedCustomer.id}
          initial={null}
          onClose={() => { setQuickAction(null); setSelectedCustomer(null); }}
          onSaved={handleChildFormSaved}
        />
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    active: 'bg-emerald-50 text-emerald-700',
    inactive: 'bg-slate-100 text-slate-600',
    lead: 'bg-amber-50 text-amber-700',
  };
  return (
    <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${styles[status] ?? styles.inactive} flex-shrink-0`}>
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </span>
  );
}
