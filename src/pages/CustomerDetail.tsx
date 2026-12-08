import { useEffect, useState, useCallback } from 'react';
import {
  ArrowLeft, Phone, Mail, MapPin, Briefcase, FileText, User,
  Pencil, Trash2, IndianRupee, Tag, Users, Shield, Car, FolderOpen,
  TrendingUp, UserCheck, Activity as ActivityIcon, MessageCircle,
  MessageSquareText, Smartphone, Calendar, StickyNote, CheckCircle2,
  Sparkles, AlertTriangle, Lightbulb, RefreshCw,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatINR, formatDate, getAge, getAvatarColor } from '@/lib/utils';
import { normalizeIndianMobile } from '@/lib/whatsapp';
import { getAgentName } from '@/lib/communications';
import { useAuth } from '@/context/AuthContext';
import type {
  Customer, FamilyMember, Nominee, Policy, Vehicle, Activity,
  CustomerDocument, FinancialProfile, InsuranceCategory,
} from '@/types';
import FamilyMemberForm from '@/components/FamilyMemberForm';
import NomineesSection from '@/components/NomineesSection';
import PoliciesSection from '@/components/PoliciesSection';
import VehiclesSection from '@/components/VehiclesSection';
import ActivitiesSection from '@/components/ActivitiesSection';
import DocumentsSection from '@/components/DocumentsSection';
import FinancialProfileSection from '@/components/FinancialProfileSection';
import CommunicationHistory from '@/components/CommunicationHistory';
import { callEdgeFunction, logAudit } from '@/lib/ai';
import QuickMessageComposer, { type ComposerPolicy } from '@/components/QuickMessageComposer';
import { ActivityForm } from '@/components/ActivitiesSection';

interface CustomerInsights {
  summary: string;
  coverage_gaps: string[];
  opportunities: string[];
  renewal_risks: string[];
  suggested_actions: { action: string; priority: string }[];
}

interface CustomerDetailProps {
  customer: Customer;
  onBack: () => void;
  onEdit: () => void;
  onDeleted: () => void;
}

type TabKey = 'overview' | 'family' | 'nominees' | 'policies' | 'vehicles' | 'activities' | 'documents' | 'financial' | 'messages';

const TABS: { key: TabKey; label: string; icon: typeof User }[] = [
  { key: 'overview', label: 'Overview', icon: User },
  { key: 'family', label: 'Family', icon: Users },
  { key: 'nominees', label: 'Nominees', icon: UserCheck },
  { key: 'policies', label: 'Policies', icon: Shield },
  { key: 'vehicles', label: 'Vehicles', icon: Car },
  { key: 'activities', label: 'Activity', icon: ActivityIcon },
  { key: 'documents', label: 'Documents', icon: FolderOpen },
  { key: 'financial', label: 'Financial', icon: TrendingUp },
  { key: 'messages', label: 'Communication', icon: MessageSquareText },
];

type QuickMsgAction = 'whatsapp' | 'sms' | 'followup' | 'note' | null;

export default function CustomerDetail({ customer, onBack, onEdit, onDeleted }: CustomerDetailProps) {
  const { user } = useAuth();
  const agentName = getAgentName(user);
  const [tab, setTab] = useState<TabKey>('overview');
  const [family, setFamily] = useState<FamilyMember[]>([]);
  const [nominees, setNominees] = useState<Nominee[]>([]);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [documents, setDocuments] = useState<CustomerDocument[]>([]);
  const [financialProfile, setFinancialProfile] = useState<FinancialProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [showFamilyForm, setShowFamilyForm] = useState(false);
  const [editingFamily, setEditingFamily] = useState<FamilyMember | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [msgAction, setMsgAction] = useState<QuickMsgAction>(null);
  const [commsKey, setCommsKey] = useState(0);

  const loadData = useCallback(async () => {
    const [familyRes, nomineesRes, policiesRes, vehiclesRes, activitiesRes, documentsRes, financialRes] = await Promise.all([
      supabase.from('family_members').select('*').eq('customer_id', customer.id).order('created_at', { ascending: true }),
      supabase.from('nominees').select('*').eq('customer_id', customer.id).order('created_at', { ascending: true }),
      supabase.from('policies').select('*').eq('customer_id', customer.id).order('created_at', { ascending: false }),
      supabase.from('vehicles').select('*').eq('customer_id', customer.id).order('created_at', { ascending: false }),
      supabase.from('activities').select('*').eq('customer_id', customer.id).order('created_at', { ascending: false }),
      supabase.from('documents').select('*').eq('customer_id', customer.id).order('created_at', { ascending: false }),
      supabase.from('financial_profiles').select('*').eq('customer_id', customer.id).maybeSingle(),
    ]);

    setFamily(familyRes.data ?? []);
    setNominees(nomineesRes.data ?? []);
    setPolicies(policiesRes.data ?? []);
    setVehicles(vehiclesRes.data ?? []);
    setActivities(activitiesRes.data ?? []);
    setDocuments(documentsRes.data ?? []);
    setFinancialProfile(financialRes.data ?? null);
    setLoading(false);
  }, [customer.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError(null);
    // move to trash (recoverable) rather than a hard cascade delete
    const { error } = await supabase
      .from('customers')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', customer.id);
    if (error) {
      setDeleting(false);
      setDeleteError(`Could not delete ${fullName}: ${error.message}. Please try again.`);
      return;
    }
    await logAudit('data-management', 'soft_delete', 'customers', customer.id, { name: fullName });
    setDeleting(false);
    onDeleted();
  };

  const handleDeleteFamily = async (id: string) => {
    await supabase.from('family_members').delete().eq('id', id);
    loadData();
  };

  const handleSaveFamily = async (data: import('@/types').FamilyMemberInput) => {
    if (editingFamily) {
      const { error } = await supabase.from('family_members').update(data).eq('id', editingFamily.id);
      if (error) return { error: 'Could not save this family member. Please try again.' };
    } else {
      const { error } = await supabase.from('family_members').insert(data);
      if (error) return { error: 'Could not save this family member. Please try again.' };
    }
    setShowFamilyForm(false);
    setEditingFamily(null);
    loadData();
    return { error: null };
  };

  const composerPolicies: ComposerPolicy[] = policies.map((p) => ({
    id: p.id,
    policy_number: p.policy_number,
    insurer: p.insurer,
    policy_type: p.policy_type as InsuranceCategory,
  }));

  const handleMarkInterested = async () => {
    const { error } = await supabase
      .from('communications')
      .insert({
        customer_id: customer.id,
        channel: 'whatsapp',
        template_key: 'status_update',
        language: 'english',
        message_text: 'Customer marked as interested.',
        status: 'interested',
        agent_name: agentName,
      });
    if (error) return;
    setCommsKey((k) => k + 1);
  };

  const handleMarkRenewalCompleted = async () => {
    const { error } = await supabase
      .from('communications')
      .insert({
        customer_id: customer.id,
        channel: 'whatsapp',
        template_key: 'status_update',
        language: 'english',
        message_text: 'Renewal marked as completed.',
        status: 'renewal_completed',
        agent_name: agentName,
      });
    if (error) return;
    setCommsKey((k) => k + 1);
  };

  const fullName = `${customer.first_name} ${customer.last_name}`;
  const age = getAge(customer.date_of_birth);
  const avatarColor = getAvatarColor(fullName);
  const canWhatsApp = !customer.whatsapp_opt_out && normalizeIndianMobile(customer.phone) != null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center gap-3">
        <button onClick={onBack} className="p-2 rounded-lg hover:bg-slate-100 text-slate-600">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h2 className="font-bold text-slate-900 text-lg">Customer Details</h2>
      </div>

      {/* Profile card */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="bg-gradient-to-r from-teal-600 to-cyan-600 p-6">
          <div className="flex items-center gap-4">
            <div className={`w-16 h-16 rounded-2xl ${avatarColor} text-white flex items-center justify-center text-2xl font-bold flex-shrink-0`}>
              {customer.first_name.charAt(0)}{customer.last_name.charAt(0)}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-bold text-white truncate">{fullName}</h2>
              <p className="text-teal-100 text-sm">{customer.phone}</p>
              <div className="flex items-center gap-2 mt-2">
                <StatusBadge status={customer.status} />
                <span className="text-xs text-teal-100 bg-white/10 px-2 py-0.5 rounded-full capitalize">
                  {customer.customer_type}
                </span>
                {customer.whatsapp_opt_out && (
                  <span className="text-xs text-rose-100 bg-rose-500/30 px-2 py-0.5 rounded-full">Opted out of WhatsApp</span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="p-5 flex gap-3">
          <button
            onClick={onEdit}
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-semibold text-sm hover:bg-slate-200 transition-colors"
          >
            <Pencil className="w-4 h-4" /> Edit
          </button>
          <button
            onClick={() => setConfirmDelete(true)}
            className="flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-rose-50 text-rose-600 font-semibold text-sm hover:bg-rose-100 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tab navigation */}
      <div className="bg-white rounded-2xl border border-slate-200 p-1.5 overflow-x-auto">
        <div className="flex gap-1 min-w-max">
          {TABS.map((tabItem) => {
            const Icon = tabItem.icon;
            const isActive = tab === tabItem.key;
            const count = getTabCount(tabItem.key, { family, nominees, policies, vehicles, activities, documents });
            return (
              <button
                key={tabItem.key}
                onClick={() => setTab(tabItem.key)}
                className={`flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all whitespace-nowrap ${
                  isActive ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tabItem.label}
                {count != null && count > 0 && (
                  <span className={`text-xs font-bold px-1.5 py-0.5 rounded-full ${isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab content */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-10 h-10 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading...</p>
        </div>
      ) : (
        <>
          {tab === 'overview' && (
            <div className="space-y-5">
              <AiInsightsCard customerId={customer.id} />
              <OverviewTab customer={customer} fullName={fullName} age={age} onEdit={onEdit} />
            </div>
          )}

          {tab === 'family' && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="flex items-center justify-between p-5 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-teal-600" />
                  <h3 className="text-sm font-bold text-slate-900">Family Members</h3>
                  <span className="bg-slate-100 text-slate-600 text-xs font-bold px-2 py-0.5 rounded-full">{family.length}</span>
                </div>
                <button
                  onClick={() => { setEditingFamily(null); setShowFamilyForm(true); }}
                  className="flex items-center gap-1 text-sm font-semibold text-teal-600 hover:text-teal-700"
                >
                  <Pencil className="w-4 h-4" /> Add
                </button>
              </div>

              {family.length === 0 ? (
                <div className="p-8 text-center">
                  <Users className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                  <p className="text-slate-500 text-sm">No family members added yet</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-50">
                  {family.map((member) => (
                    <div key={member.id} className="flex items-center gap-4 p-4 hover:bg-slate-50 transition-colors group">
                      <div className={`w-10 h-10 rounded-full ${getAvatarColor(`${member.first_name} ${member.last_name}`)} text-white flex items-center justify-center text-sm font-semibold flex-shrink-0`}>
                        {member.first_name.charAt(0)}{member.last_name.charAt(0)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-slate-900 text-sm truncate">
                          {member.first_name} {member.last_name}
                        </p>
                        <p className="text-slate-500 text-xs flex items-center gap-1.5 flex-wrap">
                          <span className="capitalize">{member.relationship}</span>
                          {member.date_of_birth && <span>• {getAge(member.date_of_birth)} yrs</span>}
                          {member.phone && <span>• {member.phone}</span>}
                          {member.dependent_status && <span className="text-teal-600 font-medium">• Dependent</span>}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => { setEditingFamily(member); setShowFamilyForm(true); }}
                          className="p-2 rounded-lg hover:bg-slate-200 text-slate-500"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteFamily(member.id)}
                          className="p-2 rounded-lg hover:bg-rose-100 text-rose-500"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'nominees' && (
            <NomineesSection customerId={customer.id} nominees={nominees} onChanged={loadData} />
          )}

          {tab === 'policies' && (
            <PoliciesSection customer={customer} policies={policies} onChanged={loadData} />
          )}

          {tab === 'vehicles' && (
            <VehiclesSection customer={customer} vehicles={vehicles} onChanged={loadData} />
          )}

          {tab === 'activities' && (
            <ActivitiesSection customerId={customer.id} activities={activities} onChanged={loadData} />
          )}

          {tab === 'documents' && (
            <DocumentsSection customerId={customer.id} documents={documents} onChanged={loadData} />
          )}

          {tab === 'messages' && (
            <div className="space-y-4">
              {/* Quick actions */}
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <h3 className="font-bold text-slate-900 text-sm mb-3">Quick Actions</h3>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  <QuickActionBtn label="Send WhatsApp" icon={MessageCircle} color="bg-emerald-50 text-emerald-600 group-hover:bg-emerald-100"
                    disabled={!canWhatsApp} onClick={() => setMsgAction('whatsapp')} />
                  <QuickActionBtn label="Send SMS" icon={Smartphone} color="bg-blue-50 text-blue-600 group-hover:bg-blue-100"
                    disabled={!normalizeIndianMobile(customer.phone)} onClick={() => setMsgAction('sms')} />
                  <QuickActionBtn label="Schedule follow-up" icon={Calendar} color="bg-amber-50 text-amber-600 group-hover:bg-amber-100"
                    onClick={() => setMsgAction('followup')} />
                  <QuickActionBtn label="Add note" icon={StickyNote} color="bg-slate-100 text-slate-600 group-hover:bg-slate-200"
                    onClick={() => setMsgAction('note')} />
                  <QuickActionBtn label="Mark interested" icon={CheckCircle2} color="bg-emerald-50 text-emerald-600 group-hover:bg-emerald-100"
                    onClick={handleMarkInterested} />
                  <QuickActionBtn label="Renewal completed" icon={CheckCircle2} color="bg-teal-50 text-teal-600 group-hover:bg-teal-100"
                    onClick={handleMarkRenewalCompleted} />
                </div>
                {customer.whatsapp_opt_out && (
                  <p className="text-xs text-amber-700 mt-3 flex items-center gap-1.5">
                    <StickyNote className="w-3.5 h-3.5" /> This customer has opted out of WhatsApp messages.
                  </p>
                )}
              </div>

              {/* Communication history */}
              <CommunicationHistory key={commsKey} customerId={customer.id} policies={policies} vehicles={vehicles} />
            </div>
          )}

          {tab === 'financial' && (
            <FinancialProfileSection customerId={customer.id} profile={financialProfile} onChanged={loadData} />
          )}
        </>
      )}

      {/* Family member form */}
      {showFamilyForm && (
        <FamilyMemberForm
          customerId={customer.id}
          initial={editingFamily}
          onSave={handleSaveFamily}
          onCancel={() => { setShowFamilyForm(false); setEditingFamily(null); }}
        />
      )}

      {/* Quick message composer */}
      {msgAction && (msgAction === 'whatsapp' || msgAction === 'sms') && (
        <QuickMessageComposer
          customer={customer}
          channel={msgAction === 'whatsapp' ? 'whatsapp' : 'sms'}
          agentName={agentName}
          policies={composerPolicies}
          onClose={() => setMsgAction(null)}
          onChanged={() => setCommsKey((k) => k + 1)}
        />
      )}

      {/* Follow-up form */}
      {msgAction === 'followup' && (
        <ActivityForm
          customerId={customer.id}
          initial={null}
          onClose={() => setMsgAction(null)}
          onSaved={() => { setMsgAction(null); loadData(); }}
        />
      )}

      {/* Note form */}
      {msgAction === 'note' && (
        <QuickNoteForm customerId={customer.id} agentName={agentName}
          onClose={() => setMsgAction(null)} onSaved={() => { setMsgAction(null); setCommsKey((k) => k + 1); }} />
      )}

      {/* Delete confirmation */}
      {confirmDelete && (
        <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full">
            <div className="w-12 h-12 rounded-full bg-rose-100 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-6 h-6 text-rose-600" />
            </div>
            <h3 className="text-lg font-bold text-slate-900 text-center">Delete Customer?</h3>
            <p className="text-slate-500 text-sm text-center mt-2">
              {fullName} and all associated data — policies, vehicles, documents, activities — will be moved to Trash and hidden. You can restore them from the Trash view on the Customers page.
            </p>
            {deleteError && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700 mt-3">{deleteError}</div>
            )}
            <div className="flex gap-3 mt-6">
              <button
                onClick={() => { setConfirmDelete(false); setDeleteError(null); }}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={deleting}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white font-semibold text-sm hover:bg-rose-700 disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function QuickActionBtn({ label, icon: Icon, color, disabled, onClick }: {
  label: string;
  icon: typeof MessageCircle;
  color: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="flex items-center gap-2 p-3 rounded-xl border border-slate-200 hover:border-teal-300 hover:bg-teal-50/50 transition-all text-left group disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-slate-200 disabled:hover:bg-transparent"
    >
      <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 transition-colors ${color}`}>
        <Icon className="w-4 h-4" />
      </div>
      <span className="text-sm font-semibold text-slate-700">{label}</span>
    </button>
  );
}

function QuickNoteForm({ customerId, agentName, onClose, onSaved }: {
  customerId: string;
  agentName: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) return;
    setSaving(true);
    setError(null);
    const { error: err } = await supabase.from('communications').insert({
      customer_id: customerId,
      channel: 'whatsapp',
      template_key: 'agent_note',
      language: 'english',
      message_text: note.trim(),
      status: 'prepared',
      agent_name: agentName,
      note: note.trim(),
    });
    if (err) {
      setError('Could not save the note. Please try again.');
      setSaving(false);
      return;
    }
    onSaved();
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-end lg:items-center justify-center overflow-y-auto">
      <div className="bg-white w-full lg:max-w-lg rounded-t-2xl lg:rounded-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <h2 className="font-bold text-slate-900 text-lg">Add communication note</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <ArrowLeft className="w-6 h-6 rotate-45" />
          </button>
        </div>
        <form onSubmit={handleSave} className="p-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Note</label>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4}
              placeholder="Record details about your interaction with this customer..." autoFocus
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm placeholder:text-slate-400 resize-y" />
          </div>
          {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-700">{error}</div>}
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose} className="flex-1 py-3 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50">Cancel</button>
            <button type="submit" disabled={saving || !note.trim()} className="flex-1 py-3 rounded-xl bg-teal-600 text-white font-semibold text-sm hover:bg-teal-700 disabled:opacity-50">
              {saving ? 'Saving...' : 'Save note'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function getTabCount(key: TabKey, data: { family: FamilyMember[]; nominees: Nominee[]; policies: Policy[]; vehicles: Vehicle[]; activities: Activity[]; documents: CustomerDocument[] }): number | null {
  switch (key) {
    case 'family': return data.family.length;
    case 'nominees': return data.nominees.length;
    case 'policies': return data.policies.length;
    case 'vehicles': return data.vehicles.length;
    case 'activities': return data.activities.length;
    case 'documents': return data.documents.length;
    default: return null;
  }
}

function OverviewTab({ customer, fullName, age, onEdit }: { customer: Customer; fullName: string; age: number | null; onEdit: () => void }) {
  return (
    <div className="grid md:grid-cols-2 gap-5">
      <InfoCard title="Personal Information" icon={User}>
        <InfoRow label="Full Name" value={fullName} />
        <InfoRow label="Gender" value={customer.gender ? capitalize(customer.gender) : '-'} />
        <InfoRow label="Date of Birth" value={customer.date_of_birth ? `${formatDate(customer.date_of_birth)}${age ? ` (${age} yrs)` : ''}` : '-'} />
        <InfoRow label="Customer Type" value={capitalize(customer.customer_type)} />
        <InfoRow label="Status" value={<StatusBadge status={customer.status} />} />
      </InfoCard>

      <InfoCard title="Contact" icon={Phone}>
        <InfoRow label="Phone" value={customer.phone} icon={Phone} />
        <InfoRow label="Alt Phone" value={customer.alt_phone ?? '-'} icon={Phone} />
        <InfoRow label="Email" value={customer.email ?? '-'} icon={Mail} />
      </InfoCard>

      <InfoCard title="Address" icon={MapPin}>
        <InfoRow label="Address" value={[customer.address_line1, customer.address_line2].filter(Boolean).join(', ') || '-'} />
        <InfoRow label="City" value={customer.city ?? '-'} />
        <InfoRow label="State" value={customer.state ?? '-'} />
        <InfoRow label="Pincode" value={customer.pincode ?? '-'} />
      </InfoCard>

      <InfoCard title="Professional & KYC" icon={Briefcase}>
        <InfoRow label="Occupation" value={customer.occupation ?? '-'} />
        <InfoRow label="Annual Income" value={formatINR(customer.annual_income)} icon={IndianRupee} />
        <InfoRow label="PAN" value={customer.pan_number ?? '-'} />
        <InfoRow label="Aadhaar (last 4)" value={customer.aadhaar_last4 ? `••••${customer.aadhaar_last4}` : '-'} />
        <InfoRow label="GST" value={customer.gst_number ?? '-'} />
      </InfoCard>

      {customer.tags && customer.tags.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 md:col-span-2">
          <div className="flex items-center gap-2 mb-3">
            <Tag className="w-4 h-4 text-teal-600" />
            <h3 className="text-sm font-bold text-slate-900">Tags</h3>
          </div>
          <div className="flex flex-wrap gap-2">
            {customer.tags.map((tag) => (
              <span key={tag} className="bg-teal-50 text-teal-700 text-xs font-semibold px-3 py-1.5 rounded-full">{tag}</span>
            ))}
          </div>
        </div>
      )}

      {customer.notes && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 md:col-span-2">
          <div className="flex items-center gap-2 mb-3">
            <FileText className="w-4 h-4 text-teal-600" />
            <h3 className="text-sm font-bold text-slate-900">Notes</h3>
          </div>
          <p className="text-slate-600 text-sm whitespace-pre-wrap">{customer.notes}</p>
        </div>
      )}
    </div>
  );
}

function AiInsightsCard({ customerId }: { customerId: string }) {
  const [insights, setInsights] = useState<CustomerInsights | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await callEdgeFunction<{ insights: CustomerInsights }>('ai-advisor', {
      action: 'customer_insights',
      customerId,
    });
    if (err || !data?.insights) {
      setError(err ?? 'Could not generate insights. Please try again.');
    } else {
      setInsights(data.insights);
    }
    setLoading(false);
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5">
      <div className="flex items-center justify-between gap-3 mb-1">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-amber-500" />
          <h3 className="text-sm font-bold text-slate-900">Smart Insights</h3>
        </div>
        <button
          onClick={generate}
          disabled={loading}
          className="flex items-center gap-1.5 text-sm font-semibold text-teal-600 hover:text-teal-700 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Analysing...' : insights ? 'Refresh' : 'Generate'}
        </button>
      </div>
      <p className="text-xs text-slate-400 mb-4">AI-generated from this customer's profile, policies and history. Review before acting.</p>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700">{error}</div>
      )}

      {loading && !insights && (
        <div className="py-6 text-center text-sm text-slate-400">Analysing customer data...</div>
      )}

      {insights && (
        <div className="grid md:grid-cols-2 gap-4">
          {insights.summary && (
            <div className="md:col-span-2 bg-slate-50 rounded-xl p-4">
              <p className="text-sm text-slate-700">{insights.summary}</p>
            </div>
          )}
          {(insights.coverage_gaps?.length ?? 0) > 0 && (
            <InsightsList title="Coverage Gaps" icon={AlertTriangle} tone="rose" items={insights.coverage_gaps} />
          )}
          {(insights.opportunities?.length ?? 0) > 0 && (
            <InsightsList title="Opportunities" icon={Lightbulb} tone="emerald" items={insights.opportunities} />
          )}
          {(insights.renewal_risks?.length ?? 0) > 0 && (
            <InsightsList title="Renewal Risks" icon={AlertTriangle} tone="amber" items={insights.renewal_risks} />
          )}
          {(insights.suggested_actions?.length ?? 0) > 0 && (
            <InsightsList title="Suggested Actions" icon={CheckCircle2} tone="teal" items={insights.suggested_actions.map((a) => `[${a.priority}] ${a.action}`)} />
          )}
        </div>
      )}
    </div>
  );
}

function InsightsList({ title, icon: Icon, tone, items }: { title: string; icon: typeof User; tone: 'rose' | 'emerald' | 'amber' | 'teal'; items: string[] }) {
  const tones: Record<string, string> = {
    rose: 'bg-rose-50 text-rose-700 border-rose-100',
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-100',
    amber: 'bg-amber-50 text-amber-700 border-amber-100',
    teal: 'bg-teal-50 text-teal-700 border-teal-100',
  };
  return (
    <div className={`rounded-xl border p-4 ${tones[tone]}`}>
      <div className="flex items-center gap-2 mb-2">
        <Icon className="w-4 h-4" />
        <h4 className="text-sm font-bold">{title}</h4>
      </div>
      <ul className="space-y-1.5">
        {items.map((item, i) => (
          <li key={i} className="text-xs leading-relaxed">{item}</li>
        ))}
      </ul>
    </div>
  );
}

function InfoCard({ title, icon: Icon, children }: { title: string; icon: typeof User; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5">
      <div className="flex items-center gap-2 mb-4">
        <Icon className="w-4 h-4 text-teal-600" />
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
      </div>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

function InfoRow({ label, value, icon: Icon }: { label: string; value: React.ReactNode; icon?: typeof Phone }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-slate-500 text-sm flex items-center gap-1.5 flex-shrink-0">
        {Icon && <Icon className="w-3.5 h-3.5" />}
        {label}
      </span>
      <span className="text-slate-900 text-sm font-medium text-right">{value}</span>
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
    <span className={`inline-block text-xs font-semibold px-2.5 py-1 rounded-full ${styles[status] ?? styles.inactive}`}>
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </span>
  );
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
