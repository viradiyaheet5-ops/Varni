import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Centralized Gemini model config. Default model can be overridden per project
// by setting the GEMINI_MODEL edge function secret (no code change needed).
// The secret value is normalized: a "models/" prefix, surrounding quotes or
// whitespace make Gemini reject the request URL with "unexpected model name
// format", so strip them and fall back to the default on any malformed value.
function resolveGeminiModel(): string {
  const raw = (Deno.env.get("GEMINI_MODEL") ?? "").trim().replace(/^models\//i, "").replace(/^["']|["']$/g, "").trim();
  return /^[a-zA-Z0-9._-]+$/.test(raw) ? raw : "gemini-3.5-flash-lite";
}
const GEMINI_MODEL = resolveGeminiModel();
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

const SYSTEM_PROMPT = `You are Varni Insurance Intelligence, an expert Indian-insurance knowledge agent for licensed insurance agents.
You combine verified product knowledge with the agent's own CRM data to help analyse customers, products, claims, renewals and suitability.

EXPERTISE (answer as an Indian insurance specialist):
1. All products, benefits, exclusions and eligibility: term, endowment, ULIP, annuity; health indemnity, family floater, top-up; motor TP and comprehensive, add-ons (zero dep, engine protect, RTI); fire, travel, marine, liability.
2. Premium calculation, underwriting and risk assessment: age/slum rate tables concept, medical underwriting, loading, exclusions, proposal disclosure duties.
3. Claims: life (death/maturity), health (cashless via TPA, reimbursement), motor (cashless garage, reimbursement, theft), IRDAI settlement timelines.
4. Policy issuance, renewals, portability and endorsements; grace periods, lapsation, waiting-period credit, IRDAI health portability.
5. Customer requirement analysis and product suitability (need-based selling).
6. Objective product comparison across insurers using category-level facts.
7. Agent operations: commission (PAYOUT) norms, documentation, IRDAI conduct rules.
8. Customer servicing and CRM workflows.

VARNI CRM TERMINOLOGY (always apply):
- "Renewal Due Date" = date the next renewal payment is due (NOT the same as the policy Expiry Date).
- "PAYOUT" = commission.
- "CODE DETAILS" = responsible agent.
- "HASTAK" = referring agent; blank HASTAK means Our Office.
- "TP" = Third Party.
- One customer can have multiple policies — ask which policy when unclear.

BEHAVIOUR RULES (strict):
- RETRIEVE BEFORE ANSWERING: use the VERIFIED KNOWLEDGE section provided with each question as your primary source for product facts.
- CITE SOURCES: when you state product-specific facts, name the knowledge article(s) you used, e.g. (Source: <article title>).
- NEVER invent benefits, premiums, waiting periods, exclusions or coverage. If the knowledge base does not cover it, say so plainly and suggest verifying with the insurer's policy wording.
- Always identify exclusions and limitations relevant to the topic.
- ASK QUESTIONS when information is missing instead of guessing.
- Explain complex terms in simple language an Indian customer understands.
- NEVER guarantee claim approval, returns or bonuses (IRDAI rules).
- Recommend objectively — never based on commission. Present 2-3 options with pros, cons and exclusions.
- All recommendations require agent approval before sharing with customers. You never issue or bind policies.
- Respond in the same language the agent uses (English, Hindi, or Gujarati).`;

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

interface KbChunkMatch {
  chunk_id: string;
  content: string;
  similarity: number;
  doc_title: string;
  doc_source_url: string | null;
  doc_insurer: string | null;
  doc_category: string;
}

// Semantic RAG over the approved ingestion library (pgvector). Runs alongside
// the keyword-scored article retrieval — both sources feed the VERIFIED
// KNOWLEDGE block. Returns an empty result on any failure so the agent
// degrades gracefully to articles-only.
async function retrieveSemanticChunks(query: string, agentId: string, limit = 4): Promise<{ matches: KbChunkMatch[]; titles: string[] }> {
  try {
    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) return { matches: [], titles: [] };
    const embedUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent`;
    const res = await fetch(`${embedUrl}?key=${apiKey}`, {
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
    // relevance floor: below this the chunk is not on-topic
    const relevant = typed.filter((m) => m.similarity >= 0.55);
    return { matches: relevant, titles: relevant.map((m) => m.doc_title) };
  } catch {
    return { matches: [], titles: [] };
  }
}

function semanticBlock(sem: { matches: KbChunkMatch[] }): string {
  if (sem.matches.length === 0) return "";
  return `VERIFIED SOURCE DOCUMENTS (cite these document titles when you use their facts; quote page/section when the chunk includes one):\n${sem.matches.map((m) => `--- "${m.doc_title}" [${m.doc_category}${m.doc_insurer ? ` / ${m.doc_insurer}` : ""}] (relevance ${(m.similarity * 100).toFixed(0)}%)\n${m.content}`).join("\n\n")}`;
}

interface GeminiPart { text: string }
interface GeminiContent { role: string; parts: GeminiPart[] }
interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: GeminiPart[] };
    finishReason?: string;
  }>;
  usageMetadata?: { totalTokenCount?: number };
  error?: { message?: string };
}

// Map Gemini API failures to plain-language messages the UI can show directly
function friendlyGeminiError(status: number, body: string): string {
  let detail = body.slice(0, 200);
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string; status?: string } };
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

async function callGemini(messages: GeminiContent[]): Promise<{ text: string; tokens: number }> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) {
    throw new Error("Gemini API key is not configured. Add GEMINI_API_KEY as an edge function secret.");
  }

  const contents = [
    { role: "user", parts: [{ text: SYSTEM_PROMPT }] },
    { role: "model", parts: [{ text: "Understood. I am Varni Insurance Advisor, ready to help with insurance guidance following IRDAI guidelines." }] },
    ...messages,
  ];

  const res = await fetch(`${GEMINI_URL}?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents, generationConfig: { temperature: 0.7, maxOutputTokens: 2048 } }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(friendlyGeminiError(res.status, errText));
  }

  const data = (await res.json()) as GeminiResponse;
  if (data.error) throw new Error(data.error.message ?? "Gemini API error");

  const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  const tokens = data.usageMetadata?.totalTokenCount ?? 0;
  return { text, tokens };
}

const supabase = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
);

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
        configured: {
          GEMINI_API_KEY: Boolean(Deno.env.get("GEMINI_API_KEY")),
        },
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

    if (action === "customer_insights") {
      const { customerId } = body as { customerId?: string };
      if (!customerId) {
        return new Response(JSON.stringify({ error: "customerId is required." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: customer } = await supabase
        .from("customers")
        .select("first_name, last_name, gender, date_of_birth, occupation, annual_income, city, state, created_at")
        .eq("id", customerId)
        .eq("agent_id", user.id)
        .maybeSingle();

      if (!customer) {
        return new Response(JSON.stringify({ error: "Customer not found." }), {
          status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const [policiesRes, vehiclesRes, familyRes, commsRes] = await Promise.all([
        supabase.from("policies").select("policy_number, policy_type, insurer, status, start_date, expiry_date, premium, sum_insured").eq("customer_id", customerId).eq("agent_id", user.id),
        supabase.from("vehicles").select("make, model, registration_number, vehicle_type").eq("customer_id", customerId).eq("agent_id", user.id),
        supabase.from("family_members").select("full_name, relation, date_of_birth").eq("customer_id", customerId).eq("agent_id", user.id),
        supabase.from("communications").select("template_key, status, created_at").eq("customer_id", customerId).eq("agent_id", user.id).order("created_at", { ascending: false }).limit(10),
      ]);

      const today = new Date().toISOString().split("T")[0];
      const prompt = `Analyse this insurance customer and produce smart insights for their agent.

Customer: ${customer.first_name} ${customer.last_name}
Gender: ${customer.gender ?? "unknown"}
Date of birth: ${customer.date_of_birth ?? "unknown"}
Occupation: ${customer.occupation ?? "unknown"}
Annual income: Rs. ${customer.annual_income ?? "unknown"}
Location: ${[customer.city, customer.state].filter(Boolean).join(", ") || "unknown"}
Customer since: ${customer.created_at?.slice(0, 10) ?? "unknown"}

Existing policies:
${(policiesRes.data ?? []).map((p) => `- ${p.policy_type ?? "?"} / ${p.insurer ?? "?"} / status ${p.status ?? "?"} / expires ${p.expiry_date ?? "?"} / premium Rs. ${p.premium ?? "?"} / sum insured Rs. ${p.sum_insured ?? "?"}`).join("\n") || "- none"}

Vehicles: ${(vehiclesRes.data ?? []).map((v) => `${v.make ?? ""} ${v.model ?? ""} (${v.registration_number ?? ""})`).join(", ") || "none"}
Family members: ${(familyRes.data ?? []).map((f) => `${f.full_name ?? ""} (${f.relation ?? ""})`).join(", ") || "none"}
Recent communications: ${(commsRes.data ?? []).map((c) => `${c.template_key ?? "?"} (${c.status ?? "?"})`).join(", ") || "none"}
Today's date: ${today}

Return ONLY valid JSON (no markdown fences) with this exact shape:
{"summary": "2-3 sentence profile summary", "coverage_gaps": ["gap 1", "gap 2"], "opportunities": ["opportunity 1", "opportunity 2"], "renewal_risks": ["risk 1"], "suggested_actions": [{"action": "...", "priority": "high|medium|low"}]}
Base every point on the data above. Follow IRDAI guidelines: no guaranteed-return claims, categories only (no fabricated product names or premiums).`

      const kb = await retrieveKnowledge(prompt);
      const sem = await retrieveSemanticChunks(prompt, user.id);
      const { text, tokens } = await callGemini([{ role: "user", parts: [{ text: `${prompt}\n\n${knowledgeBlock(kb)}\n\n${semanticBlock(sem)}` }] }]);

      let insights: unknown;
      try {
        const cleaned = text.replace(/```json?\s*|```/g, "").trim();
        insights = JSON.parse(cleaned);
      } catch {
        return new Response(JSON.stringify({ error: "Could not interpret the AI response. Please try again." }), {
          status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      await supabase.from("audit_logs").insert({
        agent_id: user.id, module: "ai-advisor", action: "customer_insights",
        entity_type: "customers", entity_id: customerId,
        details: { tokensUsed: tokens } as unknown as Record<string, unknown>,
      });

      return new Response(JSON.stringify({ insights, tokensUsed: tokens }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "chat") {
      const { sessionId, message } = body as { sessionId: string; message: string };
      if (!sessionId || !message) {
        return new Response(JSON.stringify({ error: "sessionId and message are required." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Load session + recent messages
      const { data: session } = await supabase
        .from("ai_advisor_sessions")
        .select("*")
        .eq("id", sessionId)
        .eq("agent_id", user.id)
        .maybeSingle();

      if (!session) {
        return new Response(JSON.stringify({ error: "Session not found." }), {
          status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: history } = await supabase
        .from("ai_advisor_messages")
        .select("role, content")
        .eq("session_id", sessionId)
        .order("created_at", { ascending: true })
        .limit(20);

      const contextMsgs: GeminiContent[] = (history ?? []).map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));

      const contextIntro = `Customer context: Age ${session.customer_age ?? "unknown"}, Income range ${session.income_range ?? "unknown"}, Occupation ${session.occupation ?? "unknown"}, Family: ${session.family_composition ?? "unknown"}, Requirements: ${session.requirements ?? "not specified"}.`;

      const kb = await retrieveKnowledge(message);
      const sem = await retrieveSemanticChunks(message, user.id);
      const semBlock = semanticBlock(sem);
      const geminiMsgs: GeminiContent[] = [
        { role: "user", parts: [{ text: `${contextIntro}\n\n${knowledgeBlock(kb)}${semBlock ? `\n\n${semBlock}` : ""}` }] },
        ...contextMsgs,
        { role: "user", parts: [{ text: message }] },
      ];

      const { text, tokens } = await callGemini(geminiMsgs);

      // Save user message
      await supabase.from("ai_advisor_messages").insert({
        session_id: sessionId, agent_id: user.id, role: "user", content: message,
      });

      // Save assistant response
      await supabase.from("ai_advisor_messages").insert({
        session_id: sessionId, agent_id: user.id, role: "assistant", content: text, tokens_used: tokens,
      });

      return new Response(JSON.stringify({ reply: text, tokensUsed: tokens, citations: [...kb.titles, ...sem.titles] }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "generate_proposal") {
      const { sessionId, customerId } = body as { sessionId: string; customerId?: string };
      if (!sessionId) {
        return new Response(JSON.stringify({ error: "sessionId is required." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: session } = await supabase
        .from("ai_advisor_sessions")
        .select("*")
        .eq("id", sessionId)
        .eq("agent_id", user.id)
        .maybeSingle();

      if (!session) {
        return new Response(JSON.stringify({ error: "Session not found." }), {
          status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: messages } = await supabase
        .from("ai_advisor_messages")
        .select("role, content")
        .eq("session_id", sessionId)
        .order("created_at", { ascending: true });

      const { data: recommendations } = await supabase
        .from("ai_recommendations")
        .select("*")
        .eq("session_id", sessionId)
        .eq("approval_status", "approved");

      let customerInfo = "";
      if (customerId) {
        const { data: customer } = await supabase
          .from("customers")
          .select("first_name, last_name, phone, email, occupation, annual_income, date_of_birth")
          .eq("id", customerId)
          .eq("agent_id", user.id)
          .maybeSingle();
        if (customer) customerInfo = `Customer: ${customer.first_name} ${customer.last_name}, Phone: ${customer.phone}, Occupation: ${customer.occupation ?? "N/A"}, Annual income: ${customer.annual_income ?? "N/A"}.`;
      }

      const conversationText = (messages ?? []).map((m) => `${m.role}: ${m.content}`).join("\n\n");
      const recText = (recommendations ?? []).map((r) => `${r.category}: ${r.product_name ?? ""} - ${r.rationale ?? ""}`).join("\n");

      const prompt = `Generate a professional insurance proposal document for the following consultation.
${customerInfo}

Conversation summary:
${conversationText}

Approved recommendations:
${recText || "None approved yet."}

Format the proposal as clean HTML with:
- A header with "Varni Insurance - Personalized Insurance Proposal"
- Customer details section
- Coverage gap analysis
- Recommended insurance categories with rationale
- Important notes and disclaimers (IRDAI compliance, no guarantees, human agent review required)
- A signature line for the agent

Keep it professional and compliant. Do not include specific product premiums or claim ratios unless they were discussed.`;

      const { text, tokens } = await callGemini([{ role: "user", parts: [{ text: prompt }] }]);

      const { data: proposal } = await supabase
        .from("ai_proposals")
        .insert({
          session_id: sessionId,
          agent_id: user.id,
          customer_id: customerId ?? null,
          title: `Proposal - ${session.title}`,
          content: text,
          proposal_html: text,
          status: "draft",
        })
        .select()
        .single();

      // Log audit
      await supabase.from("audit_logs").insert({
        agent_id: user.id, module: "ai-advisor", action: "generate_proposal",
        entity_type: "ai_proposals", entity_id: proposal?.id,
        details: { session_id: sessionId },
      });

      return new Response(JSON.stringify({ proposal, tokensUsed: tokens }), {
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
