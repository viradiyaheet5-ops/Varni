import { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, ChevronRight, Download, Plus, RotateCcw, Search, SlidersHorizontal, Trash2, Users, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getAvatarColor, formatDate } from '@/lib/utils';
import type { Customer, CustomerInput, CustomerStatus, CustomerType } from '@/types';
import { exportRows } from '@/lib/exportRows';
import { deleteSavedFilter, loadSavedFilters, saveFilter, hardDeleteCustomers, hardDeleteCustomersBatched, deleteAllCustomers, useIsManager, type SavedFilter } from '@/lib/bulk';
import BulkActionBar, { Pagination, RowCheckbox, SaveFilterButton, SavedFilterChips, SelectAllCheckbox } from '@/components/BulkActionBar';
import DeleteAllDialog from '@/components/DeleteAllDialog';
import { logAudit } from '@/lib/ai';
import type { BulkResult } from '@/lib/bulk';
import CustomerForm from '@/components/CustomerForm';
import CustomerDetail from '@/pages/CustomerDetail';

interface CustomersProps {
  preselectCustomer?: Customer | null;
  onPreselectConsumed?: () => void;
}

type View = 'active' | 'trash';
type SortKey = 'name' | 'created' | 'city';
type SortState = { key: SortKey; asc: boolean };

const PAGE_SIZE = 25;

const CUSTOMER_EXPORT_HEADERS = [
  'first_name', 'last_name', 'phone', 'alt_phone', 'email', 'gender', 'date_of_birth', 'city', 'state',
  'pincode', 'customer_type', 'status', 'archived', 'created_at',
];

interface CustomerFilters {
  status: CustomerStatus | 'all';
  type: CustomerType | 'all';
  city: string;
  search: string;
}

const DEFAULT_FILTERS: CustomerFilters = { status: 'all', type: 'all', city: '', search: '' };

export default function Customers({ preselectCustomer, onPreselectConsumed }: CustomersProps) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<CustomerFilters>({ ...DEFAULT_FILTERS });
  const [view, setView] = useState<View>('active');
  const [sort, setSort] = useState<SortState>({ key: 'created', asc: false });
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [selected, setSelected] = useState<Customer | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [savedFilters, setSavedFilters] = useState<SavedFilter[]>(() => loadSavedFilters('customers'));
  const isManager = useIsManager();
  const [showDeleteAll, setShowDeleteAll] = useState(false);
  const [deleteAllBusy, setDeleteAllBusy] = useState(false);

  useEffect(() => {
    if (preselectCustomer) {
      setSelected(preselectCustomer);
      onPreselectConsumed?.();
    }
  }, [preselectCustomer, onPreselectConsumed]);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    let query = supabase.from('customers').select('*');

    // trashed view shows only soft-deleted rows; active view hides them
    if (view === 'trash') query = query.not('deleted_at', 'is', null);
    else query = query.is('deleted_at', null);

    if (filters.status !== 'all') query = query.eq('status', filters.status);
    if (filters.type !== 'all') query = query.eq('customer_type', filters.type);
    if (filters.city.trim()) query = query.ilike('city', `%${filters.city.trim()}%`);

    const { column, ascending } = sort.key === 'name'
      ? { column: 'first_name', ascending: sort.asc }
      : sort.key === 'created'
        ? { column: 'created_at', ascending: sort.asc }
        : { column: 'city', ascending: sort.asc };
    query = query.order(column, { ascending });

    const { data, error: err } = await query;
    if (err) {
      setError('Could not load customers. Please try again.');
    } else {
      setCustomers((data ?? []) as Customer[]);
      setError(null);
    }
    setLoading(false);
  }, [filters, sort, view]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  useEffect(() => {
    setPage(1);
  }, [filters, sort, view]);

  // client-side search across the loaded page set (kept instant, no reload)
  const filtered = useMemo(() => {
    if (!filters.search) return customers;
    const q = filters.search.toLowerCase();
    return customers.filter((c) =>
      `${c.first_name} ${c.last_name}`.toLowerCase().includes(q) ||
      c.phone.includes(q) ||
      c.email?.toLowerCase().includes(q) ||
      c.city?.toLowerCase().includes(q) ||
      c.pan_number?.toLowerCase().includes(q)
    );
  }, [customers, filters.search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allPageSelected = pageRows.length > 0 && pageRows.every((c) => selectedIds.has(c.id));
  const somePageSelected = pageRows.some((c) => selectedIds.has(c.id));
  const allFilteredSelected = filtered.length > 0 && filtered.every((c) => selectedIds.has(c.id));

  const toggleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) pageRows.forEach((c) => next.delete(c.id));
      else pageRows.forEach((c) => next.add(c.id));
      return next;
    });
  };

  // Select / deselect ALL records matching the current filters (every page).
  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(filtered.map((c) => c.id)));
  };

  const handleBulkDone = (result: BulkResult) => {
    if (result.ok) {
      setSelectedIds(new Set());
      setNotice(result.message);
      loadCustomers();
    } else {
      setNotice(null);
      setError(result.message);
    }
  };

  const exportSelectedOrFiltered = (format: 'csv' | 'xlsx') => {
    const rows = (selectedIds.size > 0 ? filtered.filter((c) => selectedIds.has(c.id)) : filtered)
      .map((c) => ({
        first_name: c.first_name, last_name: c.last_name, phone: c.phone, alt_phone: c.alt_phone ?? '',
        email: c.email ?? '', gender: c.gender ?? '', date_of_birth: c.date_of_birth ?? '',
        city: c.city ?? '', state: c.state ?? '', pincode: c.pincode ?? '',
        customer_type: c.customer_type, status: c.status, archived: c.archived ? 'yes' : 'no',
        created_at: c.created_at,
      }));
    exportRows(rows, CUSTOMER_EXPORT_HEADERS, `varni_customers_${new Date().toISOString().slice(0, 10)}`, format);
  };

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

  const handleDeleteAll = async () => {
    setDeleteAllBusy(true);
    // filtered scope: delete exactly the matching ids in safe batches;
    // unfiltered scope: server-side manager-gated all-records delete
    const result = hasActiveFilters
      ? await hardDeleteCustomersBatched(filtered.map((c) => c.id))
      : await deleteAllCustomers();
    setDeleteAllBusy(false);
    if (result.ok) {
      setShowDeleteAll(false);
      setNotice(result.message);
      setError(null);
      setSelectedIds(new Set());
      loadCustomers();
    } else {
      setError(result.message);
    }
    return result;
  };

  const clearFilters = () => {
    setFilters({ ...DEFAULT_FILTERS });
  };

  const hasActiveFilters =
    filters.status !== 'all' || filters.type !== 'all' || filters.city !== '' || filters.search !== '';

  const applySaved = (id: string) => {
    const f = savedFilters.find((s) => s.id === id);
    if (!f) return;
    setFilters({ ...DEFAULT_FILTERS, ...(f.state as Partial<CustomerFilters>) });
  };

  const selectedRows = filtered.filter((c) => selectedIds.has(c.id));
  const currentMonth = new Date().toISOString().slice(0, 7);
  const customerSummary = {
    total: customers.length,
    active: customers.filter((customer) => customer.status === 'active').length,
    leads: customers.filter((customer) => customer.status === 'lead').length,
    newThisMonth: customers.filter((customer) => customer.created_at.slice(0, 7) === currentMonth).length,
  };

  if (selected) {
    return <CustomerDetail customer={selected} onBack={() => setSelected(null)} onEdit={() => handleEdit(selected)} onDeleted={handleDeleted} />;
  }

  return (
    <div className="space-y-5">
      {/* Page heading */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-1 h-8 rounded-full bg-[#d2aa58]" />
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#20332c]">Customer management</h1>
              <p className="text-sm text-slate-500 mt-1">Manage your relationships, customer records and assigned portfolios.</p>
            </div>
          </div>
        </div>
        <button
          onClick={() => { setEditing(null); setShowForm(true); }}
          className="hidden sm:inline-flex items-center justify-center gap-2 bg-[#145d49] hover:bg-[#0f4d3c] text-white font-semibold text-sm px-4 py-3 rounded-xl shadow-sm transition-all active:scale-[0.98]"
        >
          <Plus className="w-4 h-4" /> Add customer
        </button>
      </div>

      {/* Live customer summary */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-3">
        {[
          { label: 'Total customers', value: customerSummary.total, tone: 'text-[#20332c]' },
          { label: 'Active', value: customerSummary.active, tone: 'text-[#145d49]' },
          { label: 'Leads', value: customerSummary.leads, tone: 'text-[#ad8231]' },
          { label: 'New this month', value: customerSummary.newThisMonth, tone: 'text-[#2d6d8d]' },
        ].map((summary) => (
          <div key={summary.label} className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-100 shadow-[0_8px_24px_rgba(30,63,49,0.06)]">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{summary.label}</p>
            <p className={`text-2xl font-bold mt-3 ${summary.tone}`}>{loading ? '—' : summary.value.toLocaleString('en-IN')}</p>
          </div>
        ))}
      </div>

      {/* View toggle and search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            onClick={() => setView('active')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${view === 'active' ? 'bg-[#145d49] text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}
          >
            Customers
          </button>
          <button
            onClick={() => setView('trash')}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${view === 'trash' ? 'bg-slate-800 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}
          >
            <Trash2 className="w-3.5 h-3.5" /> Trash
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => exportSelectedOrFiltered('csv')} className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 text-xs font-semibold" title="Export filtered or selected customers to CSV">
            <Download className="w-4 h-4" /> CSV
          </button>
          <button onClick={() => exportSelectedOrFiltered('xlsx')} className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 text-xs font-semibold" title="Export filtered or selected customers to Excel">
            <Archive className="w-4 h-4" /> Excel
          </button>
          <button onClick={() => { setEditing(null); setShowForm(true); }} className="sm:hidden flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#145d49] text-white text-xs font-semibold">
            <Plus className="w-4 h-4" /> Add
          </button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-2 sm:gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
            placeholder="Search name, mobile or customer ID"
            className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-200 bg-white focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm placeholder:text-slate-400"
          />
        </div>
        <button
          onClick={() => setShowFilters(!showFilters)}
          className={`flex items-center justify-center gap-2 px-4 py-3 rounded-xl border transition-colors text-sm font-semibold ${showFilters || hasActiveFilters ? 'bg-teal-50 border-teal-300 text-teal-700' : 'bg-white border-slate-200 text-slate-600'}`}
        >
          <SlidersHorizontal className="w-4 h-4" /> Filters
        </button>
      </div>

      {/* Filters panel */}
      {showFilters && (
        <div className="bg-white rounded-2xl border border-slate-100 shadow-[0_8px_24px_rgba(30,63,49,0.04)] p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Filters</h3>
            <div className="flex items-center gap-3">
              <SaveFilterButton onSave={(name) => setSavedFilters(saveFilter('customers', name, { ...filters }))} />
              {hasActiveFilters && (
                <button onClick={clearFilters} className="text-xs font-semibold text-rose-600 hover:text-rose-700 flex items-center gap-1">
                  <X className="w-3.5 h-3.5" /> Reset all
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Status</label>
              <select
                value={filters.status}
                onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value as CustomerStatus | 'all' }))}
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
                value={filters.type}
                onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value as CustomerType | 'all' }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm"
              >
                <option value="all">All Types</option>
                <option value="individual">Individual</option>
                <option value="business">Business</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">City</label>
              <input
                value={filters.city}
                onChange={(e) => setFilters((f) => ({ ...f, city: e.target.value }))}
                placeholder="e.g. Ahmedabad"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:border-teal-500 outline-none text-slate-900 text-sm"
              />
            </div>
          </div>
          <SavedFilterChips
            names={savedFilters}
            onApply={applySaved}
            onDelete={(id) => setSavedFilters(deleteSavedFilter(id))}
          />
        </div>
      )}

      {/* Results count */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">
          {loading ? 'Loading...' : `Showing ${filtered.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, filtered.length)} of ${filtered.length.toLocaleString('en-IN')} customers`}
        </p>
        <span className="text-xs text-slate-400">Sorted by {sort.key === 'created' ? 'recently added' : sort.key}</span>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>
      )}
      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm text-emerald-700 flex items-center justify-between">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Bulk action bar */}
      {selectedIds.size > 0 && (
        <BulkActionBar
          table="customers"
          selectedCount={selectedIds.size}
          agents={[]}
          trashedRecords={view === 'trash' ? selectedRows.map((c) => ({ id: c.id, first_name: c.first_name, last_name: c.last_name, agent_id: c.agent_id, deleted_at: c.deleted_at, archived: c.archived })) : undefined}
          onDone={handleBulkDone}
          onClearSelection={() => setSelectedIds(new Set())}
          onExport={() => exportSelectedOrFiltered('csv')}
        />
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
          <h3 className="font-semibold text-slate-900">{hasActiveFilters || view === 'trash' ? 'No customers match your filters' : 'No customers yet'}</h3>
          <p className="text-slate-500 text-sm mt-1">
            {hasActiveFilters || view === 'trash' ? 'Try adjusting your search or filters.' : 'Get started by adding your first customer.'}
          </p>
          {!hasActiveFilters && view === 'active' && (
            <button
              onClick={() => { setEditing(null); setShowForm(true); }}
              className="mt-4 inline-flex items-center gap-1.5 bg-teal-600 text-white font-semibold text-sm px-4 py-2.5 rounded-xl hover:bg-teal-700"
            >
              <Plus className="w-4 h-4" /> Add Customer
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="bg-white rounded-xl border border-slate-200 px-4 py-2 flex items-center gap-3 flex-wrap">
            <SelectAllCheckbox checked={allPageSelected} indeterminate={somePageSelected} onChange={toggleSelectAll} />
            <span className="text-xs text-slate-500">Select all on this page</span>
            <span className="text-slate-200">|</span>
            <button
              onClick={toggleSelectAllFiltered}
              className="text-xs font-semibold text-teal-600 hover:text-teal-700"
            >
              {allFilteredSelected ? 'Deselect all' : `Select all ${filtered.length} matching`}
            </button>
            {isManager && filtered.length > 0 && (
              <button
                onClick={async () => {
                  await logAudit('data-management', 'delete_all_opened', 'customers', null, { count: filtered.length });
                  setShowDeleteAll(true);
                }}
                className="ml-auto text-xs font-bold text-rose-600 hover:text-rose-700 flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete all
              </button>
            )}
          </div>
          <div className="hidden lg:block bg-white rounded-2xl border border-slate-100 shadow-[0_8px_24px_rgba(30,63,49,0.06)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#fbfcfb] border-b border-slate-100">
                  <tr className="text-left text-[10px] uppercase tracking-wider text-slate-400">
                    <th className="px-5 py-4 w-12"><SelectAllCheckbox checked={allPageSelected} indeterminate={somePageSelected} onChange={toggleSelectAll} /></th>
                    <th className="px-3 py-4 font-semibold">Customer</th>
                    <th className="px-3 py-4 font-semibold">Contact</th>
                    <th className="px-3 py-4 font-semibold">Customer type</th>
                    <th className="px-3 py-4 font-semibold">Location</th>
                    <th className="px-3 py-4 font-semibold">Added</th>
                    <th className="px-5 py-4 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageRows.map((customer) => {
                    const fullName = `${customer.first_name} ${customer.last_name}`;
                    return (
                      <tr key={customer.id} onClick={() => setSelected(customer)} className={`cursor-pointer transition-colors hover:bg-[#f7fbf8] ${selectedIds.has(customer.id) ? 'bg-teal-50/40' : ''}`}>
                        <td className="px-5 py-3.5" onClick={(event) => event.stopPropagation()}><RowCheckbox checked={selectedIds.has(customer.id)} onChange={() => toggleSelect(customer.id)} /></td>
                        <td className="px-3 py-3.5"><div className="flex items-center gap-3 min-w-44"><div className={`w-9 h-9 rounded-full ${getAvatarColor(fullName)} text-white flex items-center justify-center text-xs font-bold flex-shrink-0`}>{customer.first_name.charAt(0)}{customer.last_name.charAt(0)}</div><div className="min-w-0"><p className="font-semibold text-slate-800 truncate">{fullName}</p><p className="text-[10px] text-slate-400">{customer.id.slice(0, 8).toUpperCase()}</p></div></div></td>
                        <td className="px-3 py-3.5 text-xs text-slate-600 whitespace-nowrap">{customer.phone}</td>
                        <td className="px-3 py-3.5 text-xs text-slate-600 capitalize">{customer.customer_type}</td>
                        <td className="px-3 py-3.5 text-xs text-slate-600">{customer.city || '—'}{customer.state ? `, ${customer.state}` : ''}</td>
                        <td className="px-3 py-3.5 text-xs text-slate-500 whitespace-nowrap">{formatDate(customer.created_at)}</td>
                        <td className="px-5 py-3.5"><StatusBadge status={customer.status} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:hidden space-y-2.5">
            {pageRows.map((customer) => {
              const fullName = `${customer.first_name} ${customer.last_name}`;
              return (
                <div key={customer.id} onClick={() => setSelected(customer)} className={`w-full bg-white rounded-2xl border p-4 transition-all flex items-start gap-3 text-left group cursor-pointer ${selectedIds.has(customer.id) ? 'border-teal-400 bg-teal-50/40' : 'border-slate-100 shadow-[0_5px_16px_rgba(30,63,49,0.04)]'}`}>
                  <div onClick={(event) => event.stopPropagation()}><RowCheckbox checked={selectedIds.has(customer.id)} onChange={() => toggleSelect(customer.id)} /></div>
                  <div className={`w-11 h-11 rounded-full ${getAvatarColor(fullName)} text-white flex items-center justify-center text-sm font-bold flex-shrink-0`}>{customer.first_name.charAt(0)}{customer.last_name.charAt(0)}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2"><p className="font-semibold text-slate-900 text-sm truncate">{fullName}</p><StatusBadge status={customer.status} /></div>
                    <p className="text-slate-500 text-xs truncate mt-1">{customer.phone}{customer.city && ` · ${customer.city}`}</p>
                    <div className="flex items-center gap-2 mt-2"><span className="text-[11px] text-slate-400 capitalize">{customer.customer_type}</span><span className="text-slate-200">·</span><span className="text-[11px] text-slate-400">Added {formatDate(customer.created_at)}</span></div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-slate-300 group-hover:text-teal-600 flex-shrink-0 mt-1" />
                </div>
              );
            })}
          </div>
          <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} />
        </>
      )}

      {/* Primary-Manager-only delete all (with typed confirmation) */}
      {showDeleteAll && (
        <DeleteAllDialog
          scope="customers"
          count={filtered.length}
          busy={deleteAllBusy}
          error={error}
          onCancel={() => { setShowDeleteAll(false); setError(null); }}
          onConfirm={handleDeleteAll}
        />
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
