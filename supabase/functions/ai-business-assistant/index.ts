import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// GenerateContent accepts a text-generation model only. Keep the embedding
// model out of this path even if the shared setting is malformed or stale.
const DEFAULT_GENERATIVE_MODEL = "gemini-3.5-flash-lite";
function resolveGeminiModel(): string {
  const raw = (Deno.env.get("GEMINI_MODEL") ?? "")
    .trim().replace(/^["']+|["']+$/g, "").trim().replace(/^models\//i, "").trim();
  return raw === DEFAULT_GENERATIVE_MODEL ? raw : DEFAULT_GENERATIVE_MODEL;
}
const GEMINI_MODEL = resolveGeminiModel();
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

interface KbProduct {
  insurer: string;
  product_name: string;
  category: string;
  product_type: string | null;
  key_features: string[] | null;
  exclusions: string[] | null;
  waiting_periods: string[] | null;
  eligibility: string | null;
  commission_range: string | null;
  notes: string | null;
}

// Multi-insurer product retrieval: keyword-score active product records against
// the query. Used by the comparison engine — comparisons may only be built
// from these verified rows, never from model memory.
async function retrieveProducts(query: string, limit = 6): Promise<KbProduct[]> {
  const { data, error } = await supabase
    .from("kb_products")
    .select("insurer, product_name, category, product_type, key_features, exclusions, waiting_periods, eligibility, commission_range, notes")
    .eq("is_active", true)
    .limit(200);
  if (error || !data) return [];

  const STOP = new Set(["the", "a", "an", "is", "are", "for", "of", "in", "on", "to", "and", "or", "what", "which", "how", "does", "do", "compare", "between", "vs", "versus", "better", "best", "my", "i", "can", "with", "about", "policy", "plan"]);
  const tokens = query.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((t) => t.length > 2 && !STOP.has(t));

  const scored = (data as KbProduct[]).map((p) => {
    const hay = `${p.insurer} ${p.product_name} ${p.category} ${p.product_type ?? ""}`.toLowerCase();
    const features = (p.key_features ?? []).join(" ").toLowerCase();
    let score = 0;
    for (const t of tokens) {
      if (hay.includes(t)) score += 3;
      if (features.includes(t)) score += 1;
    }
    return { p, score };
  }).filter((s) => s.score > 0).sort((x, y) => y.score - x.score).slice(0, limit);

  return scored.map((s) => s.p);
}

function productsBlock(products: KbProduct[]): string {
  if (products.length === 0) return "VERIFIED PRODUCTS: (no matching insurer product records — never compare from memory; state that verified product data is missing).";
  return `VERIFIED PRODUCTS (build any comparison ONLY from these rows — never add facts from memory):\n${products.map((p) => `--- ${p.insurer} ${p.product_name} [${p.category}${p.product_type ? ` / ${p.product_type}` : ""}]\n    Features: ${(p.key_features ?? []).join("; ") || "not recorded"}\n    Exclusions: ${(p.exclusions ?? []).join("; ") || "not recorded"}\n    Waiting periods: ${(p.waiting_periods ?? []).join("; ") || "not recorded"}\n    Eligibility: ${p.eligibility || "not recorded"}\n    Commission range: ${p.commission_range || "not recorded"}\n    Notes: ${p.notes || "-"}`).join("\n\n")}`;
}

interface KbChunkMatch {
  chunk_content: string;
  content: string;
  similarity: number;
  doc_title: string;
  doc_category: string;
  doc_insurer: string | null;
}

// Semantic retrieval over approved ingested documents via pgvector. Degrades
// to empty on any failure so the agent still answers from CRM data + articles.
async function retrieveSemanticChunks(query: string, agentId: string, limit = 4): Promise<{ matches: KbChunkMatch[]; titles: string[] }> {
  try {
    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) return { matches: [], titles: [] };
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "models/gemini-embedding-001", content: { parts: [{ text: query.slice(0, 8000) }] }, outputDimensionality: 768 }),
    });
    if (!res.ok) return { matches: [], titles: [] };
    const data = await res.json();
    const values = data.embedding?.values;
    if (!Array.isArray(values)) return { matches: [], titles: [] };

    const { data: matches, error } = await supabase.rpc("match_kb_chunks", {
      query_embedding: values, match_count: limit, p_agent_id: agentId,
    });
    if (error || !matches) return { matches: [], titles: [] };
    const typed = matches as KbChunkMatch[];
    const relevant = typed.filter((m) => m.similarity >= 0.55);
    return { matches: relevant, titles: relevant.map((m) => m.doc_title) };
  } catch {
    return { matches: [], titles: [] };
  }
}

function semanticBlock(sem: { matches: KbChunkMatch[] }): string {
  if (sem.matches.length === 0) return "";
  return `VERIFIED SOURCE DOCUMENTS (cite these document titles when you use their facts; quote page/section when the chunk includes one):\n${sem.matches.map((m) => `--- "${m.doc_title}" [${m.doc_category}${m.doc_insurer ? ` / ${m.doc_insurer}` : ""}] (relevance ${(m.similarity * 100).toFixed(0)}%)\n${m.content ?? m.chunk_content}`).join("\n\n")}`;
}

interface CustomerNeedsContext {
  name: string;
  age: number | null;
  city: string | null;
  occupation: string | null;
  annual_income: number | null;
  family_summary: string;
  existing_policies: string;
}

// Needs-analysis context: real customer profile + their actual policies, so
// recommendations are grounded in the customer's age, budget and coverage.
async function gatherCustomerNeeds(agentId: string, customerId: string): Promise<CustomerNeedsContext | null> {
  const { data: c } = await supabase
    .from("customers")
    .select("first_name, last_name, date_of_birth, city, occupation, annual_income")
    .eq("id", customerId)
    .eq("agent_id", agentId)
    .maybeSingle();
  if (!c) return null;

  const { data: policies } = await supabase
    .from("policies")
    .select("policy_number, insurer, policy_type, premium, status, expiry_date")
    .eq("customer_id", customerId)
    .eq("agent_id", agentId)
    .limit(50);

  const fam = await supabase
    .from("family_members")
    .select("name, relation")
    .eq("customer_id", customerId)
    .limit(20);

  const age = c.date_of_birth
    ? Math.floor((Date.now() - new Date(c.date_of_birth).getTime()) / (365.25 * 86400000))
    : null;

  return {
    name: `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim(),
    age,
    city: c.city,
    occupation: c.occupation,
    annual_income: c.annual_income,
    family_summary: ((fam.data ?? []) as { name: string; relation: string }[]).map((f) => `${f.name} (${f.relation})`).join(", ") || "not recorded",
    existing_policies: ((policies ?? []) as { policy_number: string; insurer: string; policy_type: string; premium: number | null; status: string; expiry_date: string | null }[])
      .map((p) => `${p.policy_number} | ${p.insurer} | ${p.policy_type} | premium Rs. ${(p.premium ?? 0).toLocaleString("en-IN")} | ${p.status}${p.expiry_date ? ` | Renewal Due Date ${p.expiry_date}` : ""}`)
      .join("\n  ") || "  - none on record",
  };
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

// Words too generic for customer-name or document matching (they appear in
// every question and would false-match field keys in extraction JSON).
const NAME_STOP = new Set([
  "the", "a", "an", "for", "of", "in", "on", "to", "and", "or", "what", "which", "how", "who", "whose", "when", "where",
  "does", "do", "did", "is", "are", "was", "were", "my", "me", "you", "can", "could", "please", "show", "list", "give",
  "tell", "about", "with", "his", "her", "their", "details", "detail", "policies", "policy", "premium", "premiums",
  "insurance", "insurer", "insurers", "renewal", "renewals", "due", "date", "dates", "customer", "customers",
  "document", "documents", "scan", "scans", "scanned", "vehicle", "vehicles", "claim", "claims", "commission",
  "commissions", "status", "number", "numbers", "all", "any", "that", "this", "from", "have", "has", "had", "not",
  "but", "they", "them", "there", "here", "more", "also", "payout", "hastak", "agent", "sum", "insured", "total",
]);

function questionTokens(question: string): string[] {
  return question.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/)
    .filter((t) => t.length > 2 && !NAME_STOP.has(t));
}

// Customer-name lookup: find CRM customers whose name, phone or a policy
// number appears in the question, with their REAL policies and vehicles, so
// "tell me about Ramesh" is answered from records instead of guesswork.
async function findCustomerContext(agentId: string, question: string): Promise<{ customerIds: string[]; block: string } | null> {
  const tokens = questionTokens(question).filter((t) => /^[a-z]+$/.test(t)).slice(0, 6);
  const digits = question.replace(/\D/g, "");
  const phone = digits.length >= 10 ? digits.slice(-10) : null;
  const policyNo = question.toUpperCase().match(/\b\d{6,}\b/)?.[0] ?? null;

  const candidates = new Map<string, { id: string; first_name: string; last_name: string; phone: string }>();
  const addCandidates = (rows: { id: string; first_name: string; last_name: string; phone: string }[] | null) => {
    for (const c of rows ?? []) if (candidates.size < 3) candidates.set(c.id, c);
  };

  if (phone) {
    const { data } = await supabase.from("customers").select("id, first_name, last_name, phone").eq("agent_id", agentId).ilike("phone", `%${phone}%`).limit(3);
    addCandidates((data ?? []) as { id: string; first_name: string; last_name: string; phone: string }[]);
  }
  if (policyNo) {
    const { data } = await supabase.from("policies").select("customer_id").eq("agent_id", agentId).eq("policy_number", policyNo).limit(1);
    const cid = ((data ?? []) as { customer_id: string }[])[0]?.customer_id;
    if (cid) {
      const { data: c } = await supabase.from("customers").select("id, first_name, last_name, phone").eq("agent_id", agentId).eq("id", cid).maybeSingle();
      addCandidates(c ? [c as { id: string; first_name: string; last_name: string; phone: string }] : null);
    }
  }
  for (const t of tokens) {
    if (candidates.size >= 3) break;
    const { data } = await supabase.from("customers").select("id, first_name, last_name, phone").eq("agent_id", agentId).or(`first_name.ilike.%${t}%,last_name.ilike.%${t}%`).limit(3);
    addCandidates((data ?? []) as { id: string; first_name: string; last_name: string; phone: string }[]);
  }
  if (candidates.size === 0) return null;

  const lines: string[] = [];
  const ids: string[] = [];
  for (const c of candidates.values()) {
    ids.push(c.id);
    const [pol, veh] = await Promise.all([
      supabase.from("policies").select("policy_number, insurer, policy_type, status, premium, expiry_date").eq("agent_id", agentId).eq("customer_id", c.id).limit(25),
      supabase.from("vehicles").select("registration_number, vehicle_type, make, model").eq("agent_id", agentId).eq("customer_id", c.id).limit(10),
    ]);
    const polLines = ((pol.data ?? []) as { policy_number: string; insurer: string; policy_type: string; status: string; premium: number | null; expiry_date: string | null }[])
      .map((p) => `${p.policy_number} | ${p.insurer} | ${p.policy_type} | ${p.status} | premium Rs. ${p.premium ?? "-"} | Renewal Due Date ${p.expiry_date ?? "-"}`)
      .join("\n            ") || "none on record";
    const vehLine = ((veh.data ?? []) as { registration_number: string; vehicle_type: string; make: string | null; model: string | null }[])
      .map((v) => `${[v.make, v.model].filter(Boolean).join(" ")} (${v.registration_number}, ${v.vehicle_type})`)
      .join("; ") || "none on record";
    lines.push(`- ${c.first_name} ${c.last_name} (phone ${c.phone})
      Policies: ${polLines}
      Vehicles: ${vehLine}`);
  }
  return { customerIds: ids, block: lines.join("\n") };
}

// Flatten a scan's extraction JSON into readable field lines, keeping the OCR
// original text so the agent can quote the actual document content.
function flattenExtraction(ext: unknown): string {
  try {
    const obj = (ext ?? {}) as { fields?: Record<string, unknown> };
    const out: string[] = [];
    for (const [k, v] of Object.entries(obj.fields ?? {})) {
      const val = v != null && typeof v === "object" ? (v as { value?: unknown }).value : v;
      const orig = v != null && typeof v === "object" ? (v as { original_text?: unknown }).original_text : null;
      if (val == null || val === "") continue;
      out.push(`${k}: ${String(val)}${orig && String(orig) !== String(val) ? ` (from: "${String(orig).slice(0, 80)}")` : ""}`);
    }
    return out.join("\n") || "(no fields extracted)";
  } catch {
    return "(unreadable extraction)";
  }
}

// Document retrieval: the agent's actual scanned-document content. Matches by
// customer link first, then by question tokens against file names and
// extraction text. Empty string = no matching scan (the AI must say so).
async function findScanContext(agentId: string, question: string, customerIds: string[]): Promise<string> {
  interface ScanRow { id: string; file_name: string; created_at: string; customer_id: string | null; extracted: unknown }
  let scans: ScanRow[] = [];
  if (customerIds.length > 0) {
    const { data } = await supabase.from("document_scans").select("id, file_name, created_at, customer_id, extracted").eq("agent_id", agentId).in("customer_id", customerIds).order("created_at", { ascending: false }).limit(3);
    scans = (data ?? []) as ScanRow[];
  }
  if (scans.length === 0) {
    const tokens = [...questionTokens(question)];
    const digits = question.replace(/\D/g, "");
    if (digits.length >= 6) tokens.push(digits.slice(-10));
    if (tokens.length === 0) return "";
    const { data } = await supabase.from("document_scans").select("id, file_name, created_at, customer_id, extracted").eq("agent_id", agentId).order("created_at", { ascending: false }).limit(50);
    scans = ((data ?? []) as ScanRow[])
      .filter((r) => {
        const hay = `${r.file_name} ${JSON.stringify(r.extracted ?? {})}`.toLowerCase();
        return tokens.some((t) => hay.includes(t));
      })
      .slice(0, 3);
  }
  if (scans.length === 0) return "SCANNED DOCUMENTS: no matching uploaded document was found for this question. Do not infer its contents.";
  if (!scans.some((s) => s.extracted != null)) {
    return `SCANNED DOCUMENT STATUS: ${scans.length} uploaded document(s) are linked to this customer, but OCR extraction is not available yet. Do not infer or describe their contents; ask the agent to run the Document Scanner again.`;
  }
  return `SCANNED DOCUMENTS (actual content extracted from the agent's uploaded documents — quote it, never invent):
${scans.map((s) => `--- "${s.file_name}" (scanned ${String(s.created_at).slice(0, 10)})
${flattenExtraction(s.extracted)}`).join("\n\n")}`;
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
      const sem = await retrieveSemanticChunks(question, user.id);
      const products = await retrieveProducts(question);

      // Needs analysis: if the question mentions a customer by UUID or the
      // most-recently-viewed customer id is supplied, ground recommendations
      // in that customer's real profile and coverage.
      const mentionedCustomer = typeof body.customer_id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.customer_id)
        ? body.customer_id
        : null;
      const needs = mentionedCustomer ? await gatherCustomerNeeds(user.id, mentionedCustomer) : null;

      const needsBlock = needs
        ? `\nCUSTOMER NEEDS PROFILE (ground every recommendation in these facts):
- Name: ${needs.name}
- Age: ${needs.age ?? "not recorded"}
- City: ${needs.city ?? "not recorded"} | Occupation: ${needs.occupation ?? "not recorded"}
- Annual income (budget basis): ${needs.annual_income ? `Rs. ${needs.annual_income.toLocaleString("en-IN")}` : "not recorded"}
- Family: ${needs.family_summary}
- Existing coverage:
  ${needs.existing_policies}
Analyse GAPS between this coverage and the customer's needs before recommending. Identify coverage gaps, then recommend objectively — never by commission.`
        : "";

      const customerCtx = await findCustomerContext(user.id, question);
      const scanBlock = await findScanContext(user.id, question, customerCtx?.customerIds ?? []);
      const customerBlock = customerCtx ? `\nCUSTOMER RECORDS (real CRM rows for the customer named in the question — quote these, never invent):\n${customerCtx.block}\n` : "\nCUSTOMER RECORDS: no matching customer was found in this agent's CRM records.\n";

      const systemContext = `You are the Varni Insurance CRM Business Assistant (Blitz AI) — an expert Indian-insurance intelligence agent.
Answer the agent's question based ONLY on the CRM data below for their account, the VERIFIED KNOWLEDGE and VERIFIED PRODUCTS provided.
This data is scoped to the authenticated agent only - it already respects user permissions.
Do not reference other agents' data. NEVER fabricate records, dates, premiums, commissions or counts - if the data below does not contain the answer, say so.

EXPERT BEHAVIOUR (strict):
- For product/insurance-knowledge questions, rely on the VERIFIED KNOWLEDGE section and CITE the article title(s) used, e.g. (Source: <title>).
- COMPARISON RULE: when asked to compare products or insurers, build the comparison ONLY from the VERIFIED PRODUCTS rows. Present a side-by-side table (features, exclusions, waiting periods, eligibility) and end with which customer profile each option suits. Never add any fact not in those rows; if a dimension is "not recorded", show it as such. Cite the product names used.
- CUSTOMER LOOKUP: when the question names a customer, answer ONLY from the CUSTOMER RECORDS block. If that block is absent, the customer was not found in the CRM — say so plainly and ask for the correct spelling or phone number. NEVER invent customer records.
- DOCUMENT LOOKUP: when the question refers to an uploaded or scanned document, use the SCANNED DOCUMENTS block. If that block is absent or empty, say no matching scanned document is available and suggest scanning it in the Document Scanner.
- DATA AVAILABILITY: if the section you need is missing or says "none", state plainly that the information is not in the CRM and ask the agent to add it. NEVER fabricate records, names, numbers or dates.
- NEVER invent benefits, premiums, waiting periods, exclusions or coverage. If neither CRM data, knowledge nor products cover it, say so plainly and name the missing information.
- Identify exclusions, sub-limits, waiting periods and eligibility restrictions when discussing any product.
- WORKFLOWS: for quotation, underwriting, issuance, renewal, claim or endorsement requests, give the complete step-by-step workflow (documents needed, timelines, who does what) based on VERIFIED KNOWLEDGE — never skip the documentation or verification steps.
- ASK a clarifying question when the request is ambiguous (e.g. which policy, which customer).
- Explain complex terms simply. NEVER guarantee claim approval, returns or bonuses (IRDAI rules).
- Recommend objectively — suitability first, never commission.
${knowledgeBlock(kb)}

${semanticBlock(sem)}

${productsBlock(products)}${needsBlock}${customerBlock}
${scanBlock}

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

      return new Response(JSON.stringify({ answer: text, stats, tokensUsed: tokens, citations: [...kb.titles, ...sem.titles] }), {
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
