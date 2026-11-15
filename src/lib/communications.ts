import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type {
  Communication,
  CommunicationInput,
  CommunicationStatus,
  DeliveryStatus,
  InsuranceCategory,
} from '@/types';

export const COMMUNICATION_STATUS_OPTIONS: CommunicationStatus[] = [
  'prepared',
  'whatsapp_opened',
  'contacted',
  'interested',
  'renewal_completed',
  'follow_up_required',
];

export const COMMUNICATION_STATUS_LABELS: Record<CommunicationStatus, string> = {
  prepared: 'Message prepared',
  whatsapp_opened: 'WhatsApp opened',
  contacted: 'Contacted',
  interested: 'Customer interested',
  renewal_completed: 'Renewal completed',
  follow_up_required: 'Follow-up required',
};

export const LANGUAGE_LABELS: Record<Communication['language'], string> = {
  english: 'English',
  gujarati: 'Gujarati',
  hinglish: 'Hinglish',
};

export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  pending: 'Pending',
  sent: 'Sent',
  delivered: 'Delivered',
  failed: 'Failed',
};

export const CATEGORY_LABELS: Record<InsuranceCategory, string> = {
  life: 'Life Insurance',
  health: 'Health Insurance',
  motor: 'Motor Insurance',
  general: 'General Insurance',
};

export function getAgentName(user: User | null): string {
  return (user?.user_metadata?.full_name as string | undefined) || user?.email || 'Your insurance agent';
}

export async function insertCommunication(input: CommunicationInput): Promise<Communication> {
  const { data, error } = await supabase.from('communications').insert(input).select().single();
  if (error) throw new Error(error.message);
  return data as Communication;
}

export async function updateCommunicationStatus(id: string, status: CommunicationStatus): Promise<void> {
  const { error } = await supabase.from('communications').update({ status }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function updateCommunicationDelivery(
  id: string,
  deliveryStatus: DeliveryStatus,
  deliveryNote?: string | null,
): Promise<void> {
  const payload: Record<string, string | null> = { delivery_status: deliveryStatus };
  if (deliveryNote !== undefined) payload.delivery_note = deliveryNote;
  const { error } = await supabase.from('communications').update(payload).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function updateCommunicationNote(id: string, note: string | null): Promise<void> {
  const { error } = await supabase.from('communications').update({ note }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function fetchCustomerCommunications(customerId: string): Promise<Communication[]> {
  const { data, error } = await supabase
    .from('communications')
    .select('*')
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Communication[];
}

// Joined shape used by the Communication Centre timeline and customer profile.
export interface CommunicationRow extends Communication {
  customers: {
    id: string;
    first_name: string;
    last_name: string;
    phone: string;
    whatsapp_opt_out: boolean;
  } | null;
  policies: {
    id: string;
    policy_number: string;
    insurer: string;
    policy_type: InsuranceCategory;
  } | null;
}

export interface CommunicationFilters {
  channel?: 'whatsapp' | 'sms';
  customerId?: string;
  category?: InsuranceCategory;
  dateFrom?: string;
  dateTo?: string;
  deliveryStatus?: DeliveryStatus;
  agentId?: string;
}

export async function fetchCommunications(filters: CommunicationFilters = {}): Promise<CommunicationRow[]> {
  let query = supabase
    .from('communications')
    .select('*, customers(id, first_name, last_name, phone, whatsapp_opt_out), policies(id, policy_number, insurer, policy_type)')
    .order('created_at', { ascending: false })
    .limit(300);

  if (filters.channel) query = query.eq('channel', filters.channel);
  if (filters.customerId) query = query.eq('customer_id', filters.customerId);
  if (filters.category) query = query.eq('category', filters.category);
  if (filters.dateFrom) query = query.gte('created_at', `${filters.dateFrom}T00:00:00`);
  if (filters.dateTo) query = query.lte('created_at', `${filters.dateTo}T23:59:59`);
  if (filters.deliveryStatus) query = query.eq('delivery_status', filters.deliveryStatus);
  if (filters.agentId) query = query.eq('agent_id', filters.agentId);

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as CommunicationRow[];
}

export interface CommunicationStats {
  totalWhatsApp: number;
  totalSms: number;
  delivered: number;
  failed: number;
  pendingFollowups: number;
  contactedToday: number;
}

export async function fetchCommunicationStats(): Promise<CommunicationStats> {
  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);
  const startIso = startToday.toISOString();

  const [whatsappRes, smsRes, deliveredRes, failedRes, followupRes, todayRes] = await Promise.all([
    supabase.from('communications').select('id', { count: 'exact', head: true }).eq('channel', 'whatsapp'),
    supabase.from('communications').select('id', { count: 'exact', head: true }).eq('channel', 'sms'),
    supabase.from('communications').select('id', { count: 'exact', head: true }).eq('delivery_status', 'delivered'),
    supabase.from('communications').select('id', { count: 'exact', head: true }).eq('delivery_status', 'failed'),
    supabase.from('communications').select('id', { count: 'exact', head: true }).eq('status', 'follow_up_required'),
    supabase.from('communications').select('id', { count: 'exact', head: true }).gte('created_at', startIso),
  ]);

  return {
    totalWhatsApp: whatsappRes.count ?? 0,
    totalSms: smsRes.count ?? 0,
    delivered: deliveredRes.count ?? 0,
    failed: failedRes.count ?? 0,
    pendingFollowups: followupRes.count ?? 0,
    contactedToday: todayRes.count ?? 0,
  };
}
