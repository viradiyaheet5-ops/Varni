import { useState, useEffect } from 'react';
import { IndianRupee, Briefcase, Target, Shield, TrendingUp, FileText, Pencil, Save, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatINR } from '@/lib/utils';
import type { FinancialProfile, FinancialProfileInput, RiskProfile } from '@/types';

interface FinancialProfileSectionProps {
  customerId: string;
  profile: FinancialProfile | null;
  onChanged: () => void;
}

export default function FinancialProfileSection({ customerId, profile, onChanged }: FinancialProfileSectionProps) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<FinancialProfileInput>({
    customer_id: customerId,
    annual_income: profile?.annual_income ?? null,
    occupation: profile?.occupation ?? '',
    insurance_requirements: profile?.insurance_requirements ?? '',
    existing_coverage: profile?.existing_coverage ?? '',
    financial_goals: profile?.financial_goals ?? '',
    risk_profile: profile?.risk_profile ?? null,
    notes: profile?.notes ?? '',
  });

  useEffect(() => {
    if (profile) {
      setData({
        customer_id: customerId,
        annual_income: profile.annual_income,
        occupation: profile.occupation ?? '',
        insurance_requirements: profile.insurance_requirements ?? '',
        existing_coverage: profile.existing_coverage ?? '',
        financial_goals: profile.financial_goals ?? '',
        risk_profile: profile.risk_profile,
        notes: profile.notes ?? '',
      });
    }
  }, [profile, customerId]);

  const update = (field: keyof FinancialProfileInput, value: string | number | null) => {
    setData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    const payload: FinancialProfileInput = {
      ...data,
      annual_income: data.annual_income ? Number(data.annual_income) : null,
      occupation: data.occupation || null,
      insurance_requirements: data.insurance_requirements || null,
      existing_coverage: data.existing_coverage || null,
      financial_goals: data.financial_goals || null,
      risk_profile: data.risk_profile || null,
      notes: data.notes || null,
    };

    if (profile) {
      const { error: err } = await supabase.from('financial_profiles').update(payload).eq('id', profile.id);
      if (err) { setError('Could not save the financial profile. Please try again.'); setSaving(false); return; }
    } else {
      const { error: err } = await supabase.from('financial_profiles').insert(payload);
      if (err) { setError('Could not save the financial profile. Please try again.'); setSaving(false); return; }
    }
    setSaving(false);
    setEditing(false);
    onChanged();
  };

  const RISK_COLORS: Record<string, string> = {
    low: 'bg-emerald-50 text-emerald-700',
    moderate: 'bg-amber-50 text-amber-700',
    high: 'bg-orange-50 text-orange-700',
    very_high: 'bg-rose-50 text-rose-700',
  };

  if (editing) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between p-5 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-teal-600" />
            <h3 className="text-sm font-bold text-slate-900">Financial Profile</h3>
          </div>
          <button
            onClick={() => { setEditing(false); setError(null); }}
            className="flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-700"
          >
            <X className="w-4 h-4" /> Cancel
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Annual Income (INR)</label>
              <input
                type="number"
                value={data.annual_income ?? ''}
                onChange={(e) => update('annual_income', e.target.value ? Number(e.target.value) : null)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Occupation</label>
              <input
                type="text"
                value={data.occupation ?? ''}
                onChange={(e) => update('occupation', e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Risk Profile</label>
            <select
              value={data.risk_profile ?? ''}
              onChange={(e) => update('risk_profile', e.target.value as RiskProfile || null)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm"
            >
              <option value="">Select</option>
              <option value="low">Low</option>
              <option value="moderate">Moderate</option>
              <option value="high">High</option>
              <option value="very_high">Very High</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Insurance Requirements</label>
            <textarea
              value={data.insurance_requirements ?? ''}
              rows={3}
              onChange={(e) => update('insurance_requirements', e.target.value)}
              placeholder="What insurance products does the customer need?"
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm resize-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Existing Coverage</label>
            <textarea
              value={data.existing_coverage ?? ''}
              rows={3}
              onChange={(e) => update('existing_coverage', e.target.value)}
              placeholder="Current insurance coverage details"
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm resize-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Financial Goals</label>
            <textarea
              value={data.financial_goals ?? ''}
              rows={3}
              onChange={(e) => update('financial_goals', e.target.value)}
              placeholder="e.g. Retirement planning, children's education, wealth creation"
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm resize-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Notes</label>
            <textarea
              value={data.notes ?? ''}
              rows={2}
              onChange={(e) => update('notes', e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm resize-none"
            />
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-700">{error}</div>
          )}

          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full py-3 rounded-xl bg-teal-600 text-white font-semibold text-sm hover:bg-teal-700 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Financial Profile'}
          </button>
        </div>
      </div>
    );
  }

  // Display mode
  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div className="flex items-center justify-between p-5 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-teal-600" />
          <h3 className="text-sm font-bold text-slate-900">Financial Profile</h3>
        </div>
        <button
          onClick={() => setEditing(true)}
          className="flex items-center gap-1 text-sm font-semibold text-teal-600 hover:text-teal-700"
        >
          <Pencil className="w-4 h-4" /> {profile ? 'Edit' : 'Add Profile'}
        </button>
      </div>

      {!profile ? (
        <div className="p-8 text-center">
          <TrendingUp className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">No financial profile added yet</p>
          <button
            onClick={() => setEditing(true)}
            className="mt-3 inline-flex items-center gap-1.5 bg-teal-600 text-white font-semibold text-sm px-4 py-2 rounded-xl hover:bg-teal-700"
          >
            <Pencil className="w-4 h-4" /> Add Financial Profile
          </button>
        </div>
      ) : (
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <InfoItem icon={IndianRupee} label="Annual Income" value={formatINR(profile.annual_income)} />
            <InfoItem icon={Briefcase} label="Occupation" value={profile.occupation ?? '-'} />
          </div>

          {profile.risk_profile && (
            <div className="flex items-center gap-2">
              <span className="text-sm text-slate-500">Risk Profile:</span>
              <span className={`text-xs font-bold px-2.5 py-1 rounded-full capitalize ${RISK_COLORS[profile.risk_profile]}`}>
                {profile.risk_profile.replace('_', ' ')}
              </span>
            </div>
          )}

          {profile.insurance_requirements && (
            <ProfileBlock icon={Shield} title="Insurance Requirements" content={profile.insurance_requirements} />
          )}
          {profile.existing_coverage && (
            <ProfileBlock icon={Shield} title="Existing Coverage" content={profile.existing_coverage} />
          )}
          {profile.financial_goals && (
            <ProfileBlock icon={Target} title="Financial Goals" content={profile.financial_goals} />
          )}
          {profile.notes && (
            <ProfileBlock icon={FileText} title="Notes" content={profile.notes} />
          )}
        </div>
      )}
    </div>
  );
}

function InfoItem({ icon: Icon, label, value }: { icon: typeof IndianRupee; label: string; value: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center flex-shrink-0">
        <Icon className="w-4 h-4" />
      </div>
      <div className="min-w-0">
        <p className="text-xs text-slate-500">{label}</p>
        <p className="text-sm font-semibold text-slate-900">{value}</p>
      </div>
    </div>
  );
}

function ProfileBlock({ icon: Icon, title, content }: { icon: typeof FileText; title: string; content: string }) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-1.5">
        <Icon className="w-3.5 h-3.5 text-teal-600" />
        <p className="text-sm font-bold text-slate-900">{title}</p>
      </div>
      <p className="text-slate-600 text-sm whitespace-pre-wrap pl-5.5">{content}</p>
    </div>
  );
}
