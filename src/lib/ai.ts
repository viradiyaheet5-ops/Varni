import { supabase } from '@/lib/supabase';

export async function logAudit(
  module: string,
  action: string,
  entityType?: string | null,
  entityId?: string | null,
  details?: Record<string, unknown> | null,
): Promise<void> {
  try {
    await supabase.from('audit_logs').insert({
      module,
      action,
      entity_type: entityType ?? null,
      entity_id: entityId ?? null,
      details: details ?? null,
    });
  } catch {
    // audit failures should never break user flows
  }
}

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

export async function callEdgeFunction<T>(
  name: string,
  body: Record<string, unknown>,
): Promise<{ data: T | null; error: string | null; status: number }> {
  try {
    const { data: session } = await supabase.auth.getSession();
    const token = session.session?.access_token ?? SUPABASE_ANON_KEY;
    const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_ANON_KEY,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      let msg = `Request failed (${res.status})`;
      try {
        const parsed = JSON.parse(text);
        if (parsed.error) msg = parsed.error;
      } catch {
        if (text) msg = text;
      }
      return { data: null, error: msg, status: res.status };
    }

    const json = (await res.json()) as T;
    return { data: json, error: null, status: res.status };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error contacting the server.';
    return { data: null, error: msg, status: 0 };
  }
}

export async function checkSecretConfigured(secretName: string): Promise<boolean> {
  const { data, error } = await callEdgeFunction<{ configured: Record<string, boolean> }>('ai-advisor', {
    action: 'check_config',
    secret: secretName,
  });
  if (error || !data) return false;
  return Boolean(data.configured?.[secretName]);
}
