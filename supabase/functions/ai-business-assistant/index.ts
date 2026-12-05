import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Centralized Gemini model config. Default model can be overridden per project
// by setting the GEMINI_MODEL edge function secret (no code change needed).
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash-lite";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

const supabase = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
);

interface GeminiPart { text: string }
interface GeminiContent { role: string; parts: GeminiPart[] }

// Map Gemini API failures to plain-language messages the UI can show directly
function friendlyGeminiError(status: number, body: string): string {
  let detail = body.slice(0, 200);
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } };
    if (parsed.error?.message) detail = parsed.error.message;
  } catch { /* keep raw text */ }

  switch (status) {
    case 401:
    case 403:
      return `Gemini API key is invalid or lacks permission. Check GEMINI_API_KEY in Supabase edge function secrets. (${detail})`;
    case 404:
      return `Gemini model "${GEMINI_MODEL}" is not available for this API key. Try setting the GEMINI_MODEL secret to a supported model. (${detail})`;
    case 429:
      return `Gemini API quota exceeded. Wait a moment and try again, or raise the quota in your AI Studio settings. (${detail})`;
    case 500:
    case 503:
      return `Gemini API is temporarily unavailable. Please try again shortly. (${detail})`;
    default:
      return `Gemini API error (${status}): ${detail}`;
  }
}

async function callGemini(prompt: string, systemContext: string): Promise<{ text: string; tokens: number }> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) {
    throw new Error("Gemini API key is not configured. Add GEMINI_API_KEY as an edge function secret.");
  }

  const contents: GeminiContent[] = [
    { role: "user", parts: [{ text: systemContext }] },
    { role: "model", parts: [{ text: "Understood. I will answer based only on the provided data." }] },
    { role: "user", parts: [{ text: prompt }] },
  ];

  const res = await fetch(`${GEMINI_URL}?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents, generationConfig: { temperature: 0.3, maxOutputTokens: 1024 } }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(friendlyGeminiError(res.status, errText));
  }

  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  const tokens = data.usageMetadata?.totalTokenCount ?? 0;
  return { text, tokens };
}

interface CrmStats {
  totalCustomers: number;
  activePolicies: number;
  expiringThisMonth: number;
  overdueRenewals: number;
  monthlyPremium: number;
  policiesByType: { life: number; health: number; motor: number; general: number };
  multiPolicyCustomers: number;
  pendingFollowups: number;
  topInsurers: { insurer: string; count: number }[];
}

async function gatherCrmStats(agentId: string): Promise<CrmStats> {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split("T")[0];
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().split("T")[0];
  const today = now.toISOString().split("T")[0];

  const [
    customersRes, activePoliciesRes, expiringRes, overdueRes,
    followupsRes, lifeRes, healthRes, motorRes, generalRes,
  ] = await Promise.all([
    supabase.from("customers").select("id", { count: "exact", head: true }).eq("agent_id", agentId),
    supabase.from("policies").select("id", { count: "exact", head: true }).eq("agent_id", agentId).eq("status", "active"),
    supabase.from("policies").select("id", { count: "exact", head: true }).eq("agent_id", agentId).eq("status", "active").gte("expiry_date", monthStart).lte("expiry_date", monthEnd),
    supabase.from("policies").select("id", { count: "exact", head: true }).eq("agent_id", agentId).eq("status", "active").lt("expiry_date", today),
    supabase.from("activities").select("id", { count: "exact", head: true }).eq("agent_id", agentId).not("next_follow_up", "is", null).lte("next_follow_up", today),
    supabase.from("policies").select("id", { count: "exact", head: true }).eq("agent_id", agentId).eq("policy_type", "life"),
    supabase.from("policies").select("id", { count: "exact", head: true }).eq("agent_id", agentId).eq("policy_type", "health"),
    supabase.from("policies").select("id", { count: "exact", head: true }).eq("agent_id", agentId).eq("policy_type", "motor"),
    supabase.from("policies").select("id", { count: "exact", head: true }).eq("agent_id", agentId).eq("policy_type", "general"),
  ]);

  // Monthly premium collection
  const { data: premiumData } = await supabase
    .from("policies")
    .select("premium")
    .eq("agent_id", agentId)
    .eq("status", "active")
    .not("premium", "is", null);

  const monthlyPremium = (premiumData ?? []).reduce((sum, p) => sum + (p.premium ?? 0), 0);

  // Multi-policy customers
  const { data: policyCustomers } = await supabase
    .from("policies")
    .select("customer_id")
    .eq("agent_id", agentId);

  const customerPolicyCount = new Map<string, number>();
  for (const pc of policyCustomers ?? []) {
    customerPolicyCount.set(pc.customer_id, (customerPolicyCount.get(pc.customer_id) ?? 0) + 1);
  }
  const multiPolicyCustomers = Array.from(customerPolicyCount.values()).filter((c) => c > 1).length;

  // Top insurers
  const { data: insurerData } = await supabase
    .from("policies")
    .select("insurer")
    .eq("agent_id", agentId);

  const insurerCount = new Map<string, number>();
  for (const p of insurerData ?? []) {
    insurerCount.set(p.insurer, (insurerCount.get(p.insurer) ?? 0) + 1);
  }
  const topInsurers = Array.from(insurerCount.entries())
    .map(([insurer, count]) => ({ insurer, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  return {
    totalCustomers: customersRes.count ?? 0,
    activePolicies: activePoliciesRes.count ?? 0,
    expiringThisMonth: expiringRes.count ?? 0,
    overdueRenewals: overdueRes.count ?? 0,
    monthlyPremium,
    policiesByType: {
      life: lifeRes.count ?? 0,
      health: healthRes.count ?? 0,
      motor: motorRes.count ?? 0,
      general: generalRes.count ?? 0,
    },
    multiPolicyCustomers,
    pendingFollowups: followupsRes.count ?? 0,
    topInsurers,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const action = body.action as string;

    // Harmless probe (returns only a boolean + model name) - allowed pre-auth so the
    // app can report configuration status before a session is restored.
    if (action === "check_config") {
      return new Response(JSON.stringify({
        configured: { GEMINI_API_KEY: Boolean(Deno.env.get("GEMINI_API_KEY")) },
        model: GEMINI_MODEL,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const authHeader = req.headers.get("Authorization");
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

    if (action === "ask") {
      const { question } = body as { question: string };
      if (!question) {
        return new Response(JSON.stringify({ error: "question is required." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Gather CRM stats scoped to this agent only
      const stats = await gatherCrmStats(user.id);

      const systemContext = `You are the Varni Insurance CRM Business Assistant.
Answer the agent's question based ONLY on the following CRM data for their account.
This data is scoped to the authenticated agent only - it already respects user permissions.
Do not reference other agents' data. Do not fabricate numbers.

CRM Data Summary (this agent's records only):
- Total customers: ${stats.totalCustomers}
- Active policies: ${stats.activePolicies}
- Policies expiring this month: ${stats.expiringThisMonth}
- Overdue renewals: ${stats.overdueRenewals}
- Total annual premium from active policies: Rs. ${stats.monthlyPremium.toLocaleString("en-IN")}
- Policies by type: Life ${stats.policiesByType.life}, Health ${stats.policiesByType.health}, Motor ${stats.policiesByType.motor}, General ${stats.policiesByType.general}
- Customers with multiple policies: ${stats.multiPolicyCustomers}
- Pending follow-ups (due or overdue): ${stats.pendingFollowups}
- Top insurers: ${stats.topInsurers.map((t) => `${t.insurer} (${t.count})`).join(", ") || "none"}

Note: Commission and agent conversion data are not tracked in this CRM. If asked, explain that these features require commission tracking to be set up.
Answer concisely and professionally. Use bullet points where helpful.`;

      const { text, tokens } = await callGemini(question, systemContext);

      // Save query to audit log
      await supabase.from("ai_business_queries").insert({
        agent_id: user.id, question, answer: text, data: { stats, tokensUsed: tokens } as unknown as Record<string, unknown>,
      });

      await supabase.from("audit_logs").insert({
        agent_id: user.id, module: "business-assistant", action: "ask", details: { question } as unknown as Record<string, unknown>,
      });

      return new Response(JSON.stringify({ answer: text, stats, tokensUsed: tokens }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Unknown action." }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Server error.";
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
