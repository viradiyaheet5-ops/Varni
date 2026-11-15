import { useState, useEffect } from 'react';
import { Search, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getAvatarColor } from '@/lib/utils';
import type { Customer } from '@/types';

interface CustomerPickerProps {
  onSelect: (customer: Customer) => void;
  onClose: () => void;
  title: string;
}

export default function CustomerPicker({ onSelect, onClose, title }: CustomerPickerProps) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      const { data, error: err } = await supabase
        .from('customers')
        .select('*')
        .order('created_at', { ascending: false });
      if (err) {
        setError('Could not load customers. Please try again.');
      } else {
        setCustomers(data ?? []);
      }
      setLoading(false);
    };
    load();
  }, []);

  const filtered = customers.filter((c) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      `${c.first_name} ${c.last_name}`.toLowerCase().includes(q) ||
      c.phone.includes(q) ||
      (c.email?.toLowerCase().includes(q) ?? false)
    );
  });

  return (
    <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-end lg:items-center justify-center overflow-y-auto">
      <div className="bg-white w-full lg:max-w-lg rounded-t-2xl lg:rounded-2xl max-h-[80vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <h2 className="font-bold text-slate-900 text-lg">{title}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-100">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, phone, email..."
              autoFocus
              className="w-full pl-11 pr-4 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm placeholder:text-slate-400"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="p-8 text-center">
              <div className="w-8 h-8 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spin mx-auto" />
              <p className="text-slate-400 text-sm mt-2">Loading customers...</p>
            </div>
          ) : error ? (
            <div className="p-6">
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-slate-500 text-sm">
                {search ? 'No customers match your search.' : 'No customers yet. Add a customer first.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-50">
              {filtered.map((customer) => {
                const fullName = `${customer.first_name} ${customer.last_name}`;
                return (
                  <button
                    key={customer.id}
                    onClick={() => onSelect(customer)}
                    className="w-full flex items-center gap-3 p-4 hover:bg-slate-50 transition-colors text-left"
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
              })}
            </div>
          )}
        </div>
      </div>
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
    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide flex-shrink-0 ${styles[status] ?? styles.inactive}`}>
      {status}
    </span>
  );
}
