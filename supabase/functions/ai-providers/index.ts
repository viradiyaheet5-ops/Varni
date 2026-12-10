import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Provider connectivity verification ONLY. Each adapter is self-contained here
// (no shared code between functions). This function never returns or logs an
// API key value — only whether a key exists and whether a minimal completion
// succeeds. It does not route traffic: existing AI functions still use Gemini.
const GEMINI_DEFAULT_MODEL = "gemini-3.5-flash-lite";
const NVIDIA_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b";
const OPENAI_MODEL = "gpt-4o-mini";
const PING_TIMEOUT_MS = 20000;

function resolveGeminiModel(): string {
  const raw = (Deno.env.get("GEMINI_MODEL") ?? "")
    .trim().replace(/^["']+|["']+$/g, "").trim().replace(/^models\//i, "").trim();
  return /^[a-zA-Z0-9._-]+$/.test(raw) ? raw : GEMINI_DEFAULT_MODEL;
}

const supabase = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
);

export interface ProviderResult {
  provider: string;
  model: string;
  secret: string;
  configured: boolean;
  success: boolean;
  error: string | null;
  latencyMs: number | null;
}

// Map provider API failures to plain-language messages. Never includes the key.
function friendlyError(provider: string, status: number, body: string): string {
  let detail = body.slice(0, 200);
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } | string; message?: string };
    const msg = typeof parsed.error === "string" ? parsed.error : parsed.error?.message ?? parsed.message;
    if (msg) detail = msg;
  } catch { /* keep raw text */ }

  if (status === 401 || status === 403) {
    return `${provider} API key is invalid or lacks permission (${status}). Check the edge function secret.`;
  }
  if (status === 404) return `${provider} test model is not available for this API key (404). ${detail}`;
  if (status === 429) return `${provider} API quota exceeded or rate limited (429). ${detail}`;
  if (status >= 500) return `${provider} API is temporarily unavailable (${status}). ${detail}`;
  return `${provider} API error (${status}): ${detail}`;
}

function networkError(provider: string, err: unknown): string {
  if (err instanceof DOMException && err.name === "TimeoutError") {
    return `${provider} request timed out after ${PING_TIMEOUT_MS / 1000}s.`;
  }
  const msg = err instanceof Error ? err.message : "unknown network error";
  return `Could not reach the ${provider} API: ${msg}`;
}

// Gemini GenerateContent — same endpoint and model resolution as the existing
// AI functions, so this test reflects the real Biz AI / Advisor path.
async function pingGemini(): Promise<ProviderResult> {
  const model = resolveGeminiModel();
  const result: ProviderResult = { provider: "Gemini", model, secret: "GEMINI_API_KEY", configured: false, success: false, error: null, latencyMs: null };
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) {
    result.error = "GEMINI_API_KEY is not configured in edge function secrets.";
    return result;
  }
  result.configured = true;
  const start = Date.now();
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: "Reply with the single word: OK" }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 8 },
      }),
      signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });
    result.latencyMs = Date.now() - start;
    if (!res.ok) {
      result.error = friendlyError("Gemini", res.status, await res.text().catch(() => ""));
      return result;
    }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof text !== "string" || text.length === 0) {
      result.error = "Gemini returned an empty response.";
      return result;
    }
    result.success = true;
  } catch (err) {
    result.error = networkError("Gemini", err);
  }
  return result;
}

// NVIDIA NIM and OpenAI both expose OpenAI-compatible chat completions, but
// each is pinged against its own endpoint with its own key independently.
async function pingChatCompletions(
  provider: "NVIDIA NIM" | "OpenAI",
  url: string,
  secretName: "NVIDIA_API_KEY" | "OPENAI_API_KEY",
  model: string,
): Promise<ProviderResult> {
  const result: ProviderResult = { provider, model, secret: secretName, configured: false, success: false, error: null, latencyMs: null };
  const key = Deno.env.get(secretName);
  if (!key) {
    result.error = `${secretName} is not configured in edge function secrets.`;
    return result;
  }
  result.configured = true;
  const start = Date.now();
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply with the single word: OK" }],
        max_tokens: 8,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });
    result.latencyMs = Date.now() - start;
    if (!res.ok) {
      result.error = friendlyError(provider, res.status, await res.text().catch(() => ""));
      return result;
    }
    const data = await res.json();
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== "string" || text.length === 0) {
      result.error = `${provider} returned an empty response.`;
      return result;
    }
    result.success = true;
  } catch (err) {
    result.error = networkError(provider, err);
  }
  return result;
}

function pingNvidia(): Promise<ProviderResult> {
  return pingChatCompletions("NVIDIA NIM", "https://integrate.api.nvidia.com/v1/chat/completions", "NVIDIA_API_KEY", NVIDIA_MODEL);
}

function pingOpenai(): Promise<ProviderResult> {
  return pingChatCompletions("OpenAI", "https://api.openai.com/v1/chat/completions", "OPENAI_API_KEY", OPENAI_MODEL);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const action = body.action as string;
    const authHeader = req.headers.get("Authorization");
    // Presence check only (no network calls, no key values) — same harmless
    // probe pattern as the other AI functions' check_config.
    if (action === "check_config") {
      return new Response(JSON.stringify({
        configured: {
          GEMINI_API_KEY: Boolean(Deno.env.get("GEMINI_API_KEY")),
          NVIDIA_API_KEY: Boolean(Deno.env.get("NVIDIA_API_KEY")),
          OPENAI_API_KEY: Boolean(Deno.env.get("OPENAI_API_KEY")),
        },
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

   
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Authentication required." }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Invalid authentication." }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

const { data: profile, error: profileError } = await supabase
  .from("profiles")
  .select("role")
  .eq("id", user.id)
  .maybeSingle();

if (profileError || profile?.role !== "Manager") {
  return new Response(JSON.stringify({
    error: "Manager access required."
  }), {
    status: 403,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

    if (action === "check_providers") {
      const results = await Promise.all([pingGemini(), pingNvidia(), pingOpenai()]);

      // Audit log records success/latency only — never key material.
      await supabase.from("audit_logs").insert({
        agent_id: user.id,
        module: "ai-providers",
        action: "check_providers",
        entity_type: null,
        entity_id: null,
        details: {
          results: results.map((r) => ({ provider: r.provider, model: r.model, configured: r.configured, success: r.success, latencyMs: r.latencyMs })),
        } as unknown as Record<string, unknown>,
      });

      return new Response(JSON.stringify({ results }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Unknown action." }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unexpected server error.";
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
