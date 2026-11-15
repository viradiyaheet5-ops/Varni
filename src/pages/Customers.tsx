import { useEffect, useState, useCallback } from 'react';
import { Search, Plus, SlidersHorizontal, Users, ChevronRight, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getAvatarColor, formatDate } from '@/lib/utils';
import type { Customer, CustomerInput, CustomerStatus, CustomerType } from '@/types';
import CustomerForm from '@/components/CustomerForm';
import CustomerDetail from '@/pages/CustomerDetail';

interface CustomersProps {
  preselectCustomer?: Customer | null;
  onPreselectConsumed?: () => void;
}

export default function Customers({ preselectCustomer, onPreselectConsumed }: CustomersProps) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<CustomerStatus | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<CustomerType | 'all'>('all');
  const [showFilters, setShowFilters] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [selected, setSelected] = useState<Customer | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (preselectCustomer) {
      setSelected(preselectCustomer);
      onPreselectConsumed?.();
    }
  }, [preselectCustomer, onPreselectConsumed]);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    let query = supabase.from('customers').select('*').order('created_at', { ascending: false });

    if (statusFilter !== 'all') {
      query = query.eq('status', statusFilter);
    }
    if (typeFilter !== 'all') {
      query = query.eq('customer_type', typeFilter);
    }

    const { data, error: err } = await query;
    if (err) {
      setError('Could not load customers. Please try again.');
    } else {
      setCustomers(data ?? []);
      setError(null);
    }
    setLoading(false);
  }, [statusFilter, typeFilter]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  const filtered = customers.filter((c) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      `${c.first_name} ${c.last_name}`.toLowerCase().includes(q) ||
      c.phone.includes(q) ||
      c.email?.toLowerCase().includes(q) ||
      c.city?.toLowerCase().includes(q) ||
      c.pan_number?.toLowerCase().includes(q)
    );
  });

  const handleSave = async (data: CustomerInput) => {
    if (editing) {
      const { error: err } = await supabase.from('customers').update(data).eq('id', editing.id);
      if (err) return { error: 'Could not save this customer. Please try again.' };
    } else {
      const { error: err } = await supabase.from('customers').insert(data);
      if (err) return { error: 'Could not save this customer. Please try again.' };
    }
    setShowForm(false);
    setEditing(null);
    loadCustomers();
    return { error: null };
  };

  const handleEdit = (customer: Customer) => {
    setEditing(customer);
    setSelected(null);
    setShowForm(true);
  };

  const handleDeleted = () => {
    setSelected(null);
    loadCustomers();
  };

  const clearFilters = () => {
    setStatusFilter('all');
    setTypeFilter('all');
    setSearch('');
  };

  const hasActiveFilters = statusFilter !== 'all' || typeFilter !== 'all' || search !== '';

  if (selected) {
    return <CustomerDetail customer={selected} onBack={() => setSelected(null)} onEdit={() => handleEdit(selected)} onDeleted={handleDeleted} />;
  }

  return (
    <div className="space-y-5">
      {/* Search & Actions */}
      <div className="flex gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, phone, city, PAN..."
            className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-200 bg-white focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm placeholder:text-slate-400"
          />
        </div>
        <button
          onClick={() => setShowFilters(!showFilters)}
          className={`p-3 rounded-xl border transition-colors ${showFilters || hasActiveFilters ? 'bg-teal-50 border-teal-300 text-teal-600' : 'bg-white border-slate-200 text-slate-600'}`}
        >
          <SlidersHorizontal className="w-5 h-5" />
        </button>
        <button
          onClick={() => { setEditing(null); setShowForm(true); }}
          className="p-3 rounded-xl bg-teal-600 text-white hover:bg-teal-700 transition-colors lg:hidden"
        >
          <Plus className="w-5 h-5" />
        </button>
      </div>

      {/* Filters panel */}
      {showFilters && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Filters</h3>
            {hasActiveFilters && (
              <button onClick={clearFilters} className="text-xs font-semibold text-rose-600 hover:text-rose-700 flex items-center gap-1">
                <X className="w-3.5 h-3.5" /> Clear all
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Status</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as CustomerStatus | 'all')}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm"
              >
                <option value="all">All Status</option>
                <option value="active">Active</option>
                <option value="lead">Lead</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Type</label>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as CustomerType | 'all')}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm"
              >
                <option value="all">All Types</option>
                <option value="individual">Individual</option>
                <option value="business">Business</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Results count & Add button (desktop) */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">
          {loading ? 'Loading...' : `${filtered.length} customer${filtered.length !== 1 ? 's' : ''}`}
        </p>
        <button
          onClick={() => { setEditing(null); setShowForm(true); }}
          className="hidden lg:flex items-center gap-1.5 bg-teal-600 text-white font-semibold text-sm px-4 py-2.5 rounded-xl hover:bg-teal-700 transition-colors"
        >
          <Plus className="w-4 h-4" /> Add Customer
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>
      )}

      {/* Customer list */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="bg-white rounded-xl border border-slate-200 p-4 animate-pulse">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-slate-200" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 bg-slate-200 rounded w-1/3" />
                  <div className="h-3 bg-slate-200 rounded w-1/4" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <Users className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="font-semibold text-slate-900">{hasActiveFilters ? 'No customers match your filters' : 'No customers yet'}</h3>
          <p className="text-slate-500 text-sm mt-1">
            {hasActiveFilters ? 'Try adjusting your search or filters.' : 'Get started by adding your first customer.'}
          </p>
          {!hasActiveFilters && (
            <button
              onClick={() => { setEditing(null); setShowForm(true); }}
              className="mt-4 inline-flex items-center gap-1.5 bg-teal-600 text-white font-semibold text-sm px-4 py-2.5 rounded-xl hover:bg-teal-700"
            >
              <Plus className="w-4 h-4" /> Add Customer
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((customer) => {
            const fullName = `${customer.first_name} ${customer.last_name}`;
            return (
              <button
                key={customer.id}
                onClick={() => setSelected(customer)}
                className="w-full bg-white rounded-xl border border-slate-200 p-4 hover:shadow-md hover:border-slate-300 transition-all flex items-center gap-4 text-left group"
              >
                <div className={`w-12 h-12 rounded-full ${getAvatarColor(fullName)} text-white flex items-center justify-center text-sm font-bold flex-shrink-0`}>
                  {customer.first_name.charAt(0)}{customer.last_name.charAt(0)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-slate-900 text-sm truncate">{fullName}</p>
                    <StatusBadge status={customer.status} />
                  </div>
                  <p className="text-slate-500 text-xs truncate mt-0.5">
                    {customer.phone}{customer.city && ` • ${customer.city}`}
                  </p>
                  <div className="flex items-center gap-2 mt-1.5">
                    <span className="text-xs text-slate-400">Added {formatDate(customer.created_at)}</span>
                    {customer.tags && customer.tags.length > 0 && (
                      <span className="text-xs text-teal-600 font-medium">{customer.tags[0]}{customer.tags.length > 1 && ` +${customer.tags.length - 1}`}</span>
                    )}
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-300 group-hover:text-slate-400 flex-shrink-0" />
              </button>
            );
          })}
        </div>
      )}

      {/* Customer form modal */}
      {showForm && (
        <CustomerForm
          initial={editing}
          onSave={handleSave}
          onCancel={() => { setShowForm(false); setEditing(null); }}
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
    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide ${styles[status] ?? styles.inactive}`}>
      {status}
    </span>
  );
}
