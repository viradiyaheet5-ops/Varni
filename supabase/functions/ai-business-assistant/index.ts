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

interface KbArticle { title: string; category: string; tags: string[]; content: string }

// Shared knowledge retrieval: keyword-score active articles against the question
// and return the top matches with their titles (used for citations).
async function retrieveKnowledge(query: string, limit = 4): Promise<{ articles: KbArticle[]; titles: string[] }> {
  const { data, error } = await supabase
    .from("kb_articles")
    .select("title, category, tags, content")
    .eq("is_active", true)
    .limit(200);
  if (error || !data) return { articles: [], titles: [] };

  const STOP = new Set(["the", "a", "an", "is", "are", "for", "of", "in", "on", "to", "and", "or", "what", "which", "how", "does", "do", "my", "i", "can", "with", "about", "tell", "me", "explain", "kya", "hai"]);
  const tokens = query.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((t) => t.length > 2 && !STOP.has(t));

  const scored = (data as KbArticle[]).map((a) => {
    const title = a.title.toLowerCase();
    const cat = a.category.toLowerCase();
    const tags = (a.tags ?? []).map((t) => t.toLowerCase());
    let score = 0;
    for (const t of tokens) {
      if (title.includes(t)) score += 3;
      if (cat.includes(t)) score += 2;
      if (tags.some((tag) => tag === t || tag.includes(t))) score += 2;
      if (a.content.toLowerCase().includes(t)) score += 1;
    }
    return { a, score };
  }).filter((s) => s.score > 0).sort((x, y) => y.score - x.score).slice(0, limit);

  return { articles: scored.map((s) => s.a), titles: scored.map((s) => s.a.title) };
}

function knowledgeBlock(kb: { articles: KbArticle[] }): string {
  if (kb.articles.length === 0) return "VERIFIED KNOWLEDGE: (no matching knowledge articles for this question — say so if product-specific facts are needed and avoid stating specifics from memory).";
  return `VERIFIED KNOWLEDGE (cite these article titles when you use their facts):\n${kb.articles.map((a) => `--- ${a.title} [category: ${a.category}] ---\n${a.content}`).join("\n\n")}`;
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

interface RenewalRowContext {
  customer: string;
  phone: string;
  policy_number: string;
  insurer: string;
  policy_type: string;
  premium: number | null;
  renewal_due_date: string; // the CRM's Renewal Due Date (policies.expiry_date)
  days_until: number;
  hastak: string;
  responsible_agent: string;
}

interface CommissionTotals {
  expectedTotal: number;
  receivedTotal: number;
  pendingTotal: number;
}

// Renewal Due Date in this CRM lives in policies.expiry_date. Excel imports map
// RENEWAL DATE onto it. All renewal questions must be answered from this field.
async function gatherRenewalRows(agentId: string): Promise<{ dueThisMonth: RenewalRowContext[]; dueNextWeek: RenewalRowContext[]; overdue: RenewalRowContext[] }> {
  const now = new Date();
  const today = now.toISOString().split("T")[0];
  const weekAhead = new Date(now.getTime() + 7 * 86400000).toISOString().split("T")[0];
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().split("T")[0];

  const { data, error } = await supabase
    .from("policies")
    .select(`premium, expiry_date, policy_number, insurer, policy_type, details,` +
      `customers(first_name, last_name, phone)`)
    .eq("agent_id", agentId)
    .eq("status", "active")
    .not("expiry_date", "is", null)
    .lte("expiry_date", monthEnd)
    .order("expiry_date", { ascending: true })
    .limit(200);
  if (error) return { dueThisMonth: [], dueNextWeek: [], overdue: [] };

  const map = (p: Record<string, unknown>): RenewalRowContext => {
    const c = (p["customers"] ?? {}) as Record<string, unknown>;
    const d = (p["details"] ?? {}) as Record<string, unknown>;
    const due = String(p["expiry_date"]);
    return {
      customer: `${c["first_name"] ?? ""} ${c["last_name"] ?? ""}`.trim(),
      phone: String(c["phone"] ?? ""),
      policy_number: String(p["policy_number"]),
      insurer: String(p["insurer"]),
      policy_type: String(p["policy_type"]),
      premium: (p["premium"] as number | null) ?? null,
      renewal_due_date: due,
      days_until: Math.ceil((new Date(due).getTime() - now.getTime()) / 86400000),
      hastak: String(d["hastak"] ?? "Our Office"),
      responsible_agent: String(d["responsible_agent"] ?? ""),
    };
  };

  const rows = ((data ?? []) as unknown as Record<string, unknown>[]).map(map);
  return {
    dueThisMonth: rows.filter((r) => r.renewal_due_date >= today),
    dueNextWeek: rows.filter((r) => r.renewal_due_date >= today && r.renewal_due_date <= weekAhead),
    overdue: rows.filter((r) => r.renewal_due_date < today),
  };
}

async function gatherCommissionTotals(agentId: string): Promise<CommissionTotals> {
  const { data, error } = await supabase
    .from("commissions")
    .select("expected_amount, commission_amount, paid")
    .eq("agent_id", agentId);
  if (error) return { expectedTotal: 0, receivedTotal: 0, pendingTotal: 0 };
  let expectedTotal = 0;
  let receivedTotal = 0;
  for (const c of (data ?? []) as { expected_amount: number | null; commission_amount: number | null; paid: boolean }[]) {
    const amt = c.expected_amount ?? c.commission_amount ?? 0;
    expectedTotal += amt;
    if (c.paid) receivedTotal += amt;
  }
  return { expectedTotal, receivedTotal, pendingTotal: expectedTotal - receivedTotal };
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
      const [stats, renewals, commissions] = await Promise.all([
        gatherCrmStats(user.id),
        gatherRenewalRows(user.id),
        gatherCommissionTotals(user.id),
      ]);

      const renewalLines = (rows: RenewalRowContext[]) =>
        rows.map((r) =>
          `  - ${r.customer} (${r.phone}) | policy ${r.policy_number} | ${r.insurer} | ${r.policy_type} | premium Rs. ${(r.premium ?? 0).toLocaleString("en-IN")} | Renewal Due Date ${r.renewal_due_date} (${r.days_until < 0 ? `${Math.abs(r.days_until)} days OVERDUE` : `in ${r.days_until} days`}) | HASTAK: ${r.hastak}${r.responsible_agent ? ` | Agent: ${r.responsible_agent}` : ""}`
        ).join("\n") || "  - none";

      const kb = await retrieveKnowledge(question);
      const systemContext = `You are the Varni Insurance CRM Business Assistant (Blitz AI) — an expert Indian-insurance intelligence agent.
Answer the agent's question based ONLY on the CRM data below for their account and the VERIFIED KNOWLEDGE provided.
This data is scoped to the authenticated agent only - it already respects user permissions.
Do not reference other agents' data. NEVER fabricate records, dates, premiums, commissions or counts - if the data below does not contain the answer, say so.

EXPERT BEHAVIOUR (strict):
- For product/insurance-knowledge questions, rely on the VERIFIED KNOWLEDGE section and CITE the article title(s) used, e.g. (Source: <title>).
- NEVER invent benefits, premiums, waiting periods, exclusions or coverage. If neither CRM data nor knowledge covers it, say so plainly.
- Identify exclusions and limitations when discussing any product.
- ASK a clarifying question when the request is ambiguous (e.g. which policy, which customer).
- Explain complex terms simply. NEVER guarantee claim approval, returns or bonuses (IRDAI rules).
- Recommend objectively — suitability first, never commission.
${knowledgeBlock(kb)}

VARNI TERMINOLOGY (always apply):
- "Renewal Due Date" = the date the next renewal payment is due, stored per policy (policies.expiry_date). Excel column RENEWAL DATE maps to it. Answer every "due for renewal / overdue / next week / due in <month>" question from the Renewal Due Date lists below, not from guesswork.
- "PAYOUT" means agent commission.
- "TP" means Third Party coverage.
- "CODE DETAILS" means the responsible insurance agent (stored on the policy details).
- "HASTAK" blank means Our Office policy; filled means the policy was referred by that agent/friend.

CRM Summary (this agent's records only):
- Total customers: ${stats.totalCustomers}
- Active policies: ${stats.activePolicies}
- Policies due for renewal this month (by Renewal Due Date): ${stats.expiringThisMonth}
- Overdue renewals: ${stats.overdueRenewals}
- Total premium from active policies: Rs. ${stats.monthlyPremium.toLocaleString("en-IN")}
- Policies by type: Life ${stats.policiesByType.life}, Health ${stats.policiesByType.health}, Motor ${stats.policiesByType.motor}, General ${stats.policiesByType.general}
- Customers with multiple policies: ${stats.multiPolicyCustomers}
- Pending follow-ups (due or overdue): ${stats.pendingFollowups}
- Top insurers: ${stats.topInsurers.map((t) => `${t.insurer} (${t.count})`).join(", ") || "none"}
- Commission: expected Rs. ${commissions.expectedTotal.toLocaleString("en-IN")}, received Rs. ${commissions.receivedTotal.toLocaleString("en-IN")}, pending Rs. ${commissions.pendingTotal.toLocaleString("en-IN")}

Renewals DUE THIS MONTH (Renewal Due Date from today onward):
${renewalLines(renewals.dueThisMonth)}

Renewals DUE IN THE NEXT 7 DAYS:
${renewalLines(renewals.dueNextWeek)}

OVERDUE RENEWALS (Renewal Due Date already passed):
${renewalLines(renewals.overdue)}

When listing policies, quote the actual customer, policy number, insurer, premium and Renewal Due Date from the lists above. Answer concisely and professionally. Use bullet points where helpful.`;

      const { text, tokens } = await callGemini(question, systemContext);

      // Save query to audit log
      await supabase.from("ai_business_queries").insert({
        agent_id: user.id, question, answer: text,
        data: { stats, commissions, renewalCounts: { dueThisMonth: renewals.dueThisMonth.length, dueNextWeek: renewals.dueNextWeek.length, overdue: renewals.overdue.length }, tokensUsed: tokens } as unknown as Record<string, unknown>,
      });

      await supabase.from("audit_logs").insert({
        agent_id: user.id, module: "business-assistant", action: "ask", details: { question } as unknown as Record<string, unknown>,
      });

      return new Response(JSON.stringify({ answer: text, stats, tokensUsed: tokens, citations: kb.titles }), {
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
