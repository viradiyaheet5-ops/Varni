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

async function extractWithGemini(input: { textContent: string; fileBase64?: string; mimeType?: string }, fileName: string): Promise<Record<string, unknown>> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) {
    throw new Error("Gemini API key is not configured. Add GEMINI_API_KEY as an edge function secret.");
  }

  const prompt = `You are an insurance document analyser for the Varni Insurance CRM. Extract fields from this insurance document (policy PDF, policy photograph transcript, customer document or renewal notice).

Return ONLY a valid JSON object with exactly this shape:
{
  "fields": {
    "customer_name":   { "value": string|null, "confidence": "high"|"medium"|"low", "original_text": string|null },
    "mobile":          { "value": string|null, "confidence": "high"|"medium"|"low", "original_text": string|null },
    "policy_number":   { "value": string|null, "confidence": "high"|"medium"|"low", "original_text": string|null },
    "insurer":         { "value": string|null, "confidence": "high"|"medium"|"low", "original_text": string|null },
    "policy_category": { "value": "life"|"health"|"motor"|"general"|null, "confidence": "high"|"medium"|"low", "original_text": string|null },
    "product_name":    { "value": string|null, "confidence": "high"|"medium"|"low", "original_text": string|null },
    "premium":         { "value": string|null, "confidence": "high"|"medium"|"low", "original_text": string|null },
    "sum_insured":     { "value": string|null, "confidence": "high"|"medium"|"low", "original_text": string|null },
    "vehicle_number":  { "value": string|null, "confidence": "high"|"medium"|"low", "original_text": string|null },
    "vehicle_make_model": { "value": string|null, "confidence": "high"|"medium"|"low", "original_text": string|null },
    "vehicle_class":   { "value": "two_wheeler"|"four_wheeler"|"other_motor"|null, "confidence": "high"|"medium"|"low", "original_text": string|null },
    "idv":             { "value": string|null, "confidence": "high"|"medium"|"low", "original_text": string|null },
    "tp_coverage":     { "value": string|null, "confidence": "high"|"medium"|"low", "original_text": string|null },
    "chassis_number":  { "value": string|null, "confidence": "high"|"medium"|"low", "original_text": string|null },
    "engine_number":   { "value": string|null, "confidence": "high"|"medium"|"low", "original_text": string|null },
    "renewal_due_date":{ "value": string|null (YYYY-MM-DD), "confidence": "high"|"medium"|"low", "original_text": string|null },
    "policy_start":    { "value": string|null (YYYY-MM-DD), "confidence": "high"|"medium"|"low", "original_text": string|null },
    "agent":           { "value": string|null, "confidence": "high"|"medium"|"low", "original_text": string|null }
  },
  "corrections": [ { "field": string, "original": string, "suggested": string, "reason": string } ]
}

STRICT RULES:
- "value" is the CLEANED value: normalize dates to YYYY-MM-DD (input may be DD/MM/YYYY, DD-MM-YY, "5 Jan 2026", etc.), strip currency text from amounts ("Rs 12,500/-" -> "12500"), trim extra spaces, and expand common insurer abbreviations (LIC, HDFC, ICICI, SBI, TATA, BAJAJ, NEW INDIA, UNITED INDIA, oriental, star health, etc.).
- "original_text" keeps the EXACT raw text the value came from, so the agent can compare.
- "corrections" lists every place you fixed a likely OCR/spelling error, reformatted a date or mobile number, or expanded an abbreviation. If the text was clean, return an empty array. NEVER change digits of policy numbers or amounts without listing the original in corrections.
- OCR ERROR CORRECTION (Indian insurance documents): fix common OCR confusions inside words and labels — O/o/D vs 0, I/l vs 1, S vs 5, B vs 8, Z vs 2, g/q vs 9 — but ONLY when the surrounding context (label, known insurer name, date format, digit-count) makes the reading unambiguous. Join words split across lines without hyphens. Normalise Indian names transliterated inconsistently (e.g. "GUPTA"/"Gupta"). When the digits of a policy number, premium or mobile are ambiguous, prefer "low" confidence over a guess.
- If a field is not in the document, use null for its value. NEVER guess or invent missing information — a blank is always better than a fabricated value.
- confidence: "high" = clearly printed and unambiguous; "medium" = reconstructed through context (e.g. OCR noise, unusual format); "low" = uncertain or conflicting.
- "renewal_due_date" is the date the next renewal payment is due (Renewal Due Date). Use the policy expiry/valid-until date for it when the document labels it expiry but clearly means the next renewal date.
- "vehicle_class" (motor documents only): "two_wheeler" for motorcycles/scooters, "four_wheeler" for private cars/SUVs/vans, "other_motor" for commercial vehicles, three-wheelers, buses or anything uncertain. Judge from the make/model/type of vehicle printed on the document, NOT from the registration number. Leave null if the document is not a motor policy.
- "vehicle_make_model" is the vehicle description as printed (e.g. "Maruti Swift VXi", "Honda Activa 6G").
- "idv" is the Insured Declared Value (motor only). "tp_coverage" is the Third Party liability coverage amount or description if present (motor only).
- "chassis_number" and "engine_number" are the last-printed full chassis/engine numbers (motor only).
- Mobile numbers: keep only digits, and if it looks like a 10-digit Indian number keep it as-is; list any reformatting in corrections.

Document file name: ${fileName}
${input.fileBase64 ? "The uploaded document is attached to this request. Read the attachment directly." : `Document content (text extracted):\n${input.textContent.slice(0, 15000)}`}`;

  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  if (input.fileBase64 && input.mimeType) {
    parts.push({ inlineData: { mimeType: input.mimeType, data: input.fileBase64 } });
  }
  const res = await fetch(`${GEMINI_URL}?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: { temperature: 0.1, maxOutputTokens: 1024, responseMimeType: "application/json" },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(friendlyGeminiError(res.status, errText));
  }

  const data = await res.json();
  const raw = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";

  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    // Try to extract JSON from text
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) {
      try { return JSON.parse(match[0]) as Record<string, unknown>; } catch { /* fallthrough */ }
    }
    return { error: "Could not parse extraction result", raw };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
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

    const body = await req.json();
    const action = body.action as string;

    if (action === "check_config") {
      return new Response(JSON.stringify({
        configured: { GEMINI_API_KEY: Boolean(Deno.env.get("GEMINI_API_KEY")) },
        model: GEMINI_MODEL,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "extract") {
      const { scanId, fileContent, fileBase64, fileMimeType, fileName } = body as {
        scanId: string; fileContent?: string; fileBase64?: string; fileMimeType?: string; fileName: string;
      };

      if (!scanId) {
        return new Response(JSON.stringify({ error: "scanId is required." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Verify scan belongs to agent
      const { data: scan } = await supabase
        .from("document_scans")
        .select("id, agent_id, file_name")
        .eq("id", scanId)
        .eq("agent_id", user.id)
        .maybeSingle();

      if (!scan) {
        return new Response(JSON.stringify({ error: "Scan not found." }), {
          status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const extracted = await extractWithGemini({
        textContent: fileContent ?? "",
        fileBase64,
        mimeType: fileMimeType,
      }, fileName ?? scan.file_name);

      // Update scan with extracted data (keeps old flat shape readable for older rows)
      await supabase
        .from("document_scans")
        .update({ extracted: extracted as unknown as Record<string, never> })
        .eq("id", scanId);

      await supabase.from("audit_logs").insert({
        agent_id: user.id, module: "document-scanner", action: "extract",
        entity_type: "document_scans", entity_id: scanId,
        details: { corrections: (extracted as { corrections?: unknown }).corrections ?? [] } as unknown as Record<string, unknown>,
      });

      return new Response(JSON.stringify({ extracted }), {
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
