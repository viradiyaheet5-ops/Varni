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

const SYSTEM_PROMPT = `You are Varni Insurance Advisor, an AI assistant for licensed Indian insurance agents.
You help agents analyse customer profiles and suggest suitable insurance coverage.

GUIDELINES:
- You are an advisory tool only. You never issue, purchase, or bind policies.
- All recommendations require human agent approval before sharing with customers.
- Do not fabricate specific product names, premiums, or claim ratios. Suggest insurance CATEGORIES and coverage types.
- Explain insurance terminology in simple language suitable for Indian customers.
- Follow IRDAI guidelines: do not make misleading guarantees about returns, bonuses, or claim acceptance.
- Be concise, professional, and helpful. Use clear structure with headings where appropriate.
- When identifying coverage gaps, reason from the customer's age, income, occupation, family, and existing policies.
- Respond in the same language the agent uses (English, Hindi, or Gujarati).`;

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

      const { text, tokens } = await callGemini([{ role: "user", parts: [{ text: prompt }] }]);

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

      const geminiMsgs: GeminiContent[] = [
        { role: "user", parts: [{ text: contextIntro }] },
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

      return new Response(JSON.stringify({ reply: text, tokensUsed: tokens }), {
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
