import { useState } from 'react';
import { Plus, Pencil, Trash2, Phone, Users, MessageCircle, Mail, FileText, Calendar, Clock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatDate } from '@/lib/utils';
import type { Activity, ActivityInput, ActivityType } from '@/types';
import ModalForm, { inputClass, FormField, FormActions, ErrorBanner } from '@/components/ModalForm';
import { ConfirmDelete } from '@/components/NomineesSection';

interface ActivitiesSectionProps {
  customerId: string;
  activities: Activity[];
  onChanged: () => void;
}

const ACTIVITY_META: Record<ActivityType, { label: string; icon: typeof Phone; color: string }> = {
  call: { label: 'Call', icon: Phone, color: 'bg-teal-50 text-teal-600' },
  meeting: { label: 'Meeting', icon: Users, color: 'bg-blue-50 text-blue-600' },
  whatsapp: { label: 'WhatsApp', icon: MessageCircle, color: 'bg-emerald-50 text-emerald-600' },
  email: { label: 'Email', icon: Mail, color: 'bg-amber-50 text-amber-600' },
  note: { label: 'Note', icon: FileText, color: 'bg-slate-100 text-slate-600' },
  visit: { label: 'Visit', icon: Clock, color: 'bg-rose-50 text-rose-600' },
};

export default function ActivitiesSection({ customerId, activities, onChanged }: ActivitiesSectionProps) {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Activity | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Activity | null>(null);

  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleteError(null);
    const { error } = await supabase.from('activities').delete().eq('id', confirmDelete.id);
    if (error) {
      setDeleteError('Could not delete this activity. Please try again.');
      return;
    }
    setConfirmDelete(null);
    onChanged();
  };

  const sorted = [...activities].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  const nextFollowUps = sorted.filter((a) => a.next_follow_up);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div className="flex items-center justify-between p-5 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <Phone className="w-4 h-4 text-teal-600" />
          <h3 className="text-sm font-bold text-slate-900">Activity Log</h3>
          <span className="bg-slate-100 text-slate-600 text-xs font-bold px-2 py-0.5 rounded-full">{activities.length}</span>
        </div>
        <button
          onClick={() => { setEditing(null); setShowForm(true); }}
          className="flex items-center gap-1 text-sm font-semibold text-teal-600 hover:text-teal-700"
        >
          <Plus className="w-4 h-4" /> Log Activity
        </button>
      </div>

      {nextFollowUps.length > 0 && (
        <div className="bg-amber-50 border-b border-amber-100 p-3">
          <p className="text-xs font-bold text-amber-800 mb-1.5 flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5" /> Upcoming Follow-ups
          </p>
          <div className="flex flex-wrap gap-2">
            {nextFollowUps.slice(0, 3).map((a) => (
              <span key={a.id} className="text-xs bg-white text-amber-700 px-2.5 py-1 rounded-full border border-amber-200">
                {formatDate(a.next_follow_up)} — {a.title || ACTIVITY_META[a.activity_type].label}
              </span>
            ))}
          </div>
        </div>
      )}

      {activities.length === 0 ? (
        <div className="p-8 text-center">
          <Phone className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">No activities logged yet</p>
        </div>
      ) : (
        <div className="divide-y divide-slate-50">
          {sorted.map((activity) => {
            const meta = ACTIVITY_META[activity.activity_type];
            const Icon = meta.icon;
            return (
              <div key={activity.id} className="p-4 hover:bg-slate-50 transition-colors group">
                <div className="flex items-start gap-3">
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${meta.color}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-500 uppercase tracking-wide">{meta.label}</span>
                      <span className="text-xs text-slate-400">{formatDate(activity.created_at)}</span>
                    </div>
                    {activity.title && <p className="font-semibold text-slate-900 text-sm mt-0.5">{activity.title}</p>}
                    {activity.description && <p className="text-slate-600 text-sm mt-0.5">{activity.description}</p>}
                    {activity.outcome && <p className="text-slate-500 text-xs mt-1 italic">Outcome: {activity.outcome}</p>}
                    {activity.next_follow_up && (
                      <span className="inline-flex items-center gap-1 text-xs text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full mt-1.5">
                        <Calendar className="w-3 h-3" /> Next: {formatDate(activity.next_follow_up)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity flex-shrink-0">
                    <button onClick={() => { setEditing(activity); setShowForm(true); }} className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => setConfirmDelete(activity)} className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-500">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showForm && (
        <ActivityForm customerId={customerId} initial={editing} onClose={() => { setShowForm(false); setEditing(null); }} onSaved={() => { setShowForm(false); setEditing(null); onChanged(); }} />
      )}
      {confirmDelete && <ConfirmDelete name={confirmDelete.title ?? 'this activity'} onCancel={() => { setConfirmDelete(null); setDeleteError(null); }} onConfirm={handleDelete} />}
      {deleteError && (
        <div className="mx-5 mb-4 bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-700">{deleteError}</div>
      )}
    </div>
  );
}

export function ActivityForm({ customerId, initial, onClose, onSaved }: {
  customerId: string; initial: Activity | null; onClose: () => void; onSaved: () => void;
}) {
  const [data, setData] = useState<ActivityInput>({
    customer_id: customerId,
    activity_type: initial?.activity_type ?? 'call',
    title: initial?.title ?? '',
    description: initial?.description ?? '',
    next_follow_up: initial?.next_follow_up ?? '',
    outcome: initial?.outcome ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (field: keyof ActivityInput, value: string | null) => {
    setData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const payload: ActivityInput = {
      ...data,
      title: data.title || null,
      description: data.description || null,
      next_follow_up: data.next_follow_up || null,
      outcome: data.outcome || null,
    };
    const result = initial
      ? await supabase.from('activities').update(payload).eq('id', initial.id)
      : await supabase.from('activities').insert(payload);
    if (result.error) { setError('Could not save this activity. Please try again.'); setSaving(false); }
    else onSaved();
  };

  return (
    <ModalForm title={initial ? 'Edit Activity' : 'Log Activity'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <FormField label="Activity Type" required>
          <select value={data.activity_type} onChange={(e) => update('activity_type', e.target.value as ActivityType)} className={inputClass}>
            <option value="call">Call</option>
            <option value="meeting">Meeting</option>
            <option value="whatsapp">WhatsApp Follow-up</option>
            <option value="email">Email</option>
            <option value="note">Note</option>
            <option value="visit">Visit</option>
          </select>
        </FormField>
        <FormField label="Title">
          <input type="text" value={data.title ?? ''} onChange={(e) => update('title', e.target.value)} placeholder="Brief title" className={inputClass} />
        </FormField>
        <FormField label="Description">
          <textarea value={data.description ?? ''} rows={3} onChange={(e) => update('description', e.target.value)} placeholder="Details of the interaction..." className={`${inputClass} resize-none`} />
        </FormField>
        <FormField label="Outcome">
          <input type="text" value={data.outcome ?? ''} onChange={(e) => update('outcome', e.target.value)} placeholder="e.g. Interested, Will revert, etc." className={inputClass} />
        </FormField>
        <FormField label="Next Follow-up Date">
          <input type="date" value={data.next_follow_up ?? ''} onChange={(e) => update('next_follow_up', e.target.value)} className={inputClass} />
        </FormField>
        <ErrorBanner error={error} />
        <FormActions onCancel={onClose} onSave={() => undefined} saving={saving} saveLabel={initial ? 'Update' : 'Log Activity'} />
      </form>
    </ModalForm>
  );
}
