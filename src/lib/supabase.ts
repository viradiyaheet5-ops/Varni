import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase environment variables. Please check your .env file.');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
export async function testAIProviders() {
  const { data: { session }, error } = await supabase.auth.getSession();

  if (error || !session) {
    throw new Error("Please log in first.");
  }

  return await supabase.functions.invoke("ai-providers", {
    body: { action: "check_providers" },
  });
}