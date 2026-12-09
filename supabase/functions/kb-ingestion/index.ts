import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// The GEMINI_MODEL secret is normalized: a "models/" prefix, surrounding
// quotes or whitespace make Gemini reject the request URL with "unexpected
// model name format", so strip them and fall back to the default on any
// malformed value.
function resolveGeminiModel(): string {
  const raw = (Deno.env.get("GEMINI_MODEL") ?? "").trim().replace(/^models\//i, "").replace(/^["']|["']$/g, "").trim();
  return /^[a-zA-Z0-9._-]+$/.test(raw) ? raw : "gemini-3.5-flash-lite";
}
const GEMINI_MODEL = resolveGeminiModel();
const EMBED_MODEL = "gemini-embedding-001";
const EMBED_URL = `https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:embedContent`;
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
const BUCKET = "kb-documents";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
);

const CHUNK_SIZE = 1800; // characters per chunk (~450 tokens)
const CHUNK_OVERLAP = 200;

interface GeminiPart { text: string }
interface GeminiContent { role: string; parts: GeminiPart[] }

function friendlyGeminiError(status: number, body: string): string {
  let detail = body.slice(0, 200);
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } };
    if (parsed.error?.message) detail = parsed.error.message;
  } catch { /* keep raw */ }
  if (status === 401 || status === 403) return `Gemini API key is invalid or lacks permission. (${detail})`;
  if (status === 404) return `Model "${GEMINI_MODEL}" not available. (${detail})`;
  if (status === 429) return `Gemini API quota exceeded. Try again later. (${detail})`;
  return `Gemini API error (${status}): ${detail}`;
}

async function callGemini(prompt: string, maxTokens = 2048): Promise<string> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) throw new Error("Gemini API key is not configured.");
  const res = await fetch(`${GEMINI_URL}?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.1, maxOutputTokens: maxTokens, responseMimeType: "application/json" },
    }),
  });
  if (!res.ok) throw new Error(friendlyGeminiError(res.status, await res.text().catch(() => "")));
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
}

async function embedText(text: string): Promise<number[]> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) throw new Error("Gemini API key is not configured.");
  const res = await fetch(`${EMBED_URL}?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: `models/${EMBED_MODEL}`, content: { parts: [{ text: text.slice(0, 8000) }] }, outputDimensionality: 768 }),
  });
  if (!res.ok) throw new Error(friendlyGeminiError(res.status, await res.text().catch(() => "")));
  const data = await res.json();
  const values = data.embedding?.values;
  if (!Array.isArray(values) || values.length !== 768) throw new Error("Embedding service returned an unexpected result.");
  return values as number[];
}

async function log(documentId: string, agentId: string, stage: string, level: "info" | "warning" | "error", message: string) {
  await supabase.from("kb_ingestion_logs").insert({ document_id: documentId, agent_id: agentId, stage, level, message });
}

// ---------- text extraction ----------

// Minimal PDF text extraction: decode FlateDecode streams via Deno's
// DecompressionStream, then pull text from Tj/TJ operators and split on page
// objects. Handles text-based PDFs (the majority of insurer circulars and
// wordings). Scanned/image PDFs fall back to the Gemini OCR path below.
async function extractPdfText(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  const decoder = new TextDecoder("latin1");
  const raw = decoder.decode(bytes);
  const pageCount = (raw.match(/\/Type\s*\/Page[^s]/g) ?? []).length || 1;

  const streamRe = /stream\r?\n([\s\S]*?)endstream/g;
  let pieces: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = streamRe.exec(raw)) !== null) {
    const data = m[1];
    let decoded = "";
    try {
      const buf = Uint8Array.from(data, (ch) => ch.charCodeAt(0) & 0xff);
      const out = new Response(buf).body!.pipeThrough(new DecompressionStream("deflate"));
      decoded = new TextDecoder().decode(await new Response(out).arrayBuffer());
    } catch {
      decoded = data; // uncompressed stream
    }
    const textOps = decoded.match(/\((?:\\.|[^\\()])*\)/g) ?? [];
    let line = textOps.map((t) => t.slice(1, -1).replace(/\\([()\\])/g, "$1")).join(" ");
    line = line.replace(/-?\d+(\.\d+)?\s+(Tc|Tw|Tz|TL|Tf|Td|TD|Tm|T\*)/g, " ");
    if (line.trim()) pieces.push(line);
  }
  if (pieces.length === 0) return { text: "", pages: pageCount };
  return { text: pieces.join("\n"), pages: pageCount };
}

// XLSX: parse sharedStrings.xml + sheet cells from the zip via manual local-file
// header walk (no external deps in Deno).
async function extractXlsxText(bytes: Uint8Array): Promise<string> {
  // Central directory scan for file entries
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = bytes.length - 22;
  while (off >= 0 && dv.getUint32(off, true) !== 0x06054b50) off--;
  if (off < 0) return "";
  const entries = dv.getUint16(off + 10, true);
  let p = off + 22;
  const files: { name: string; start: number; compSize: number; method: number }[] = [];
  for (let i = 0; i < entries; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.slice(p + 46, p + 46 + nameLen));
    const lhNameLen = dv.getUint16(lho + 26, true);
    const lhExtraLen = dv.getUint16(lho + 28, true);
    const start = lho + 30 + lhNameLen + lhExtraLen;
    files.push({ name, start, compSize, method });
    p += 46 + nameLen + extraLen + commentLen;
  }

  const inflate = async (f: { start: number; compSize: number; method: number }) => {
    const raw = bytes.slice(f.start, f.start + f.compSize);
    if (f.method === 0) return new TextDecoder().decode(raw);
    const out = new Response(raw).body!.pipeThrough(new DecompressionStream("deflate-raw"));
    return new TextDecoder().decode(await new Response(out).arrayBuffer());
  };

  // Shared strings
  const shared: string[] = [];
  const sst = files.find((f) => f.name === "xl/sharedStrings.xml");
  if (sst) {
    const xml = await inflate(sst);
    for (const si of xml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      const texts = [...si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]);
      shared.push(texts.join("").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
    }
  }

  // First worksheet rows -> CSV-like text
  const sheet = files.find((f) => /^xl\/worksheets\/sheet1\.xml$/.test(f.name));
  if (!sheet) return "";
  const xml = await inflate(sheet);
  const rows: string[] = [];
  for (const row of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    for (const c of row[1].matchAll(/<c[^>]*?(?:t="([^"]*)")?[^>]*>([\s\S]*?)<\/c>/g)) {
      const type = c[1];
      const vMatch = c[2].match(/<v>([\s\S]*?)<\/v>/);
      if (!vMatch) { cells.push(""); continue; }
      if (type === "s") cells.push(shared[Number(vMatch[1])] ?? "");
      else cells.push(vMatch[1]);
    }
    if (cells.some((c) => c.trim())) rows.push(cells.join(" | "));
  }
  return rows.join("\n");
}

async function extractDocxText(bytes: Uint8Array): Promise<string> {
  // Same zip walk as xlsx; read word/document.xml paragraphs
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = bytes.length - 22;
  while (off >= 0 && dv.getUint32(off, true) !== 0x06054b50) off--;
  if (off < 0) return "";
  const entries = dv.getUint16(off + 10, true);
  let p = off + 22;
  for (let i = 0; i < entries; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.slice(p + 46, p + 46 + nameLen));
    if (name === "word/document.xml") {
      const lhNameLen = dv.getUint16(lho + 26, true);
      const lhExtraLen = dv.getUint16(lho + 28, true);
      const start = lho + 30 + lhNameLen + lhExtraLen;
      const raw = bytes.slice(start, start + compSize);
      const xml = method === 0
        ? new TextDecoder().decode(raw)
        : await new TextDecoder("utf-8").decode(
          await new Response(new Response(raw).body!.pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer(),
        );
      return [...xml.matchAll(/<w:p[ >]([\s\S]*?)<\/w:p>/g)]
        .map((par) => [...par[1].matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map((t) => t[1]).join(""))
        .filter((t) => t.trim())
        .join("\n");
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return "";
}

// Gemini vision OCR for images (and scanned PDFs handled by caller fallback)
async function ocrImage(base64: string, mime: string): Promise<string> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) throw new Error("Gemini API key is not configured.");
  const res = await fetch(`${GEMINI_URL}?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{
        role: "user",
        parts: [
          { text: "Transcribe ALL text from this document image, preserving structure and tables. Output only the transcription." },
          { inlineData: { mimeType: mime, data: base64 } },
        ],
      }],
      generationConfig: { temperature: 0.1, maxOutputTokens: 4096 },
    }),
  });
  if (!res.ok) throw new Error(friendlyGeminiError(res.status, await res.text().catch(() => "")));
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
}

// ---------- classification ----------

interface Classification {
  title: string;
  insurer: string | null;
  product_name: string | null;
  category: "life" | "health" | "motor" | "general";
  subject: string | null;
  publication_date: string | null;
  effective_date: string | null;
  valid_until: string | null;
  version_label: string | null;
}

async function classifyDocument(text: string, fileName: string, sourceUrl: string | null): Promise<Classification | null> {
  try {
    const raw = await callGemini(`Classify this insurance document for the Varni Insurance CRM knowledge base.

Return ONLY valid JSON:
{"title": string, "insurer": string|null, "product_name": string|null, "category": "life"|"health"|"motor"|"general", "subject": string|null, "publication_date": "YYYY-MM-DD"|null, "effective_date": "YYYY-MM-DD"|null, "valid_until": "YYYY-MM-DD"|null, "version_label": string|null}

RULES:
- title: the document's real title (circular subject, product name + "policy wording", etc.), max 120 chars.
- insurer: the insurance company that issued it (expand abbreviations, e.g. "LIC" -> "Life Insurance Corporation of India"), null if unknown.
- product_name: the specific product/plan name, null if the document covers many products.
- subject: one-line summary of what the document regulates or describes.
- Dates: only when clearly stated in the document. null when absent — NEVER guess.
- version_label: e.g. "IRDAI circular 2024-25", "v3.2", "revised", when stated; null otherwise.

File name: ${fileName}
Source URL: ${sourceUrl ?? "none"}

Document text (first 12000 chars):
${text.slice(0, 12000)}`);
    const parsed = JSON.parse(raw) as Classification;
    if (!parsed.title || typeof parsed.title !== "string") return null;
    parsed.category = ["life", "health", "motor", "general"].includes(parsed.category) ? parsed.category : "general";
    return parsed;
  } catch {
    return null;
  }
}

// ---------- chunking ----------

function splitIntoChunks(text: string): { content: string; page: number | null }[] {
  const chunks: { content: string; page: number | null }[] = [];
  // Split on double newlines into paragraphs, then pack into chunk windows
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  let current = "";
  let currentPages: number[] = [];

  const flush = () => {
    if (!current.trim()) return;
    const page = currentPages.length > 0 ? Math.min(...currentPages) : null;
    chunks.push({ content: current.trim(), page });
    // keep overlap tail
    const tail = current.slice(-CHUNK_OVERLAP);
    current = tail.includes(" ") ? tail.slice(tail.indexOf(" ") + 1) : "";
    currentPages = [];
  };

  for (const para of paragraphs) {
    const pageMatch = para.match(/^\s*__PAGE_(\d+)__\s*$/);
    if (pageMatch) { currentPages.push(Number(pageMatch[1])); continue; }
    if (current.length + para.length + 1 > CHUNK_SIZE && current.trim()) flush();
    if (para.length > CHUNK_SIZE) {
      // hard-split oversized paragraph
      for (let i = 0; i < para.length; i += CHUNK_SIZE - CHUNK_OVERLAP) {
        chunks.push({ content: para.slice(i, i + CHUNK_SIZE), page: currentPages[0] ?? null });
      }
      current = "";
      currentPages = [];
    } else {
      current += (current ? "\n\n" : "") + para;
    }
  }
  flush();
  return chunks;
}

// ---------- helpers ----------

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Postgres text/JSON values cannot contain NUL (0x00) or other raw control
// bytes. Binary junk that survives PDF extraction otherwise fails every chunk
// insert with "unsupported Unicode escape sequence".
function sanitizeText(s: string): string {
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

async function markFailed(documentId: string, agentId: string, message: string) {
  await supabase.from("kb_documents").update({ status: "failed", error_message: message.slice(0, 500) }).eq("id", documentId);
  await log(documentId, agentId, "pipeline", "error", message.slice(0, 500));
}

async function processDocument(documentId: string, agentId: string, rawText: string, pages: number | null): Promise<{ classified: boolean; chunks: number }> {
  const text = sanitizeText(rawText);
  await supabase.from("kb_documents").update({ status: "processing" }).eq("id", documentId);
  await log(documentId, agentId, "classify", "info", "Starting classification and chunking.");

  if (!text || text.trim().length < 40) {
    await markFailed(documentId, agentId, "Could not extract readable text. The file may be a scanned image without a text layer — use the image OCR upload path or check the file quality.");
    return { classified: false, chunks: 0 };
  }

  const classified = await classifyDocument(text, "", null);
  const update: Record<string, unknown> = { status: "extracted", page_count: pages };
  if (classified) {
    update.title = classified.title;
    update.insurer = classified.insurer;
    update.product_name = classified.product_name;
    update.category = classified.category;
    update.subject = classified.subject;
    update.publication_date = classified.publication_date;
    update.effective_date = classified.effective_date;
    update.valid_until = classified.valid_until;
    update.version_label = classified.version_label;
  } else {
    await log(documentId, agentId, "classify", "warning", "AI classification unavailable; document keeps file-name title and general category.");
  }
  await supabase.from("kb_documents").update(update).eq("id", documentId);

  // Chunk + embed
  const chunks = splitIntoChunks(text);
  if (chunks.length === 0) {
    await markFailed(documentId, agentId, "Text extracted but no meaningful chunks could be built.");
    return { classified: Boolean(classified), chunks: 0 };
  }

  let inserted = 0;
  const BATCH = 4; // embed in small batches to stay within quotas
  for (let i = 0; i < chunks.length; i += BATCH) {
    const batch = chunks.slice(i, i + BATCH);
    const rows: Record<string, unknown>[] = [];
    for (let j = 0; j < batch.length; j++) {
      const c = batch[j];
      try {
        const embedding = await embedText(c.content);
        rows.push({ document_id: documentId, agent_id: agentId, chunk_index: i + j, page_number: c.page, content: c.content, embedding: JSON.stringify(embedding) });
      } catch (err) {
        await log(documentId, agentId, "embed", "warning", `Chunk ${i + j} embedding failed: ${err instanceof Error ? err.message : "unknown"}`);
      }
    }
    if (rows.length > 0) {
      const { error } = await supabase.from("kb_document_chunks").insert(rows);
      if (error) throw new Error(`Could not store chunk embeddings: ${error.message}`);
      inserted += rows.length;
    }
  }

  await supabase.from("kb_documents").update({ status: "pending_approval", chunk_count: inserted }).eq("id", documentId);
  await log(documentId, agentId, "complete", "info", `Extracted ${chunks.length} chunks, embedded ${inserted}. Awaiting approval before publishing.`);
  return { classified: Boolean(classified), chunks: inserted };
}

async function checkDuplicate(contentHash: string, agentId: string): Promise<{ id: string; title: string; status: string } | null> {
  const { data } = await supabase
    .from("kb_documents")
    .select("id, title, status")
    .eq("content_hash", contentHash)
    .neq("status", "superseded")
    .limit(1);
  return ((data ?? []) as { id: string; title: string; status: string }[])[0] ?? null;
}

// ---------- request handler ----------

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Authentication required." }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Invalid authentication." }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const body = await req.json().catch(() => ({}));
    const action = body.action as string;

    // ---- ingest uploaded file (base64) ----
    if (action === "ingest_file") {
      const { fileName, mimeType, base64 } = body as { fileName: string; mimeType: string; base64: string };
      if (!fileName || !base64) {
        return new Response(JSON.stringify({ error: "fileName and base64 are required." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
      if (bytes.byteLength > 20 * 1024 * 1024) {
        return new Response(JSON.stringify({ error: "File is larger than 20 MB." }), { status: 413, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const contentHash = await sha256Hex(bytes);

      // duplicate detection by content hash
      const dup = await checkDuplicate(contentHash, user.id);
      if (dup) {
        return new Response(JSON.stringify({ duplicate: true, existing: dup }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const lowerName = fileName.toLowerCase();
      const ext = lowerName.split(".").pop() ?? "";
      const docType = ["pdf", "docx", "xlsx", "csv", "image", "text"].includes(ext) ? ext
        : mimeType.startsWith("image/") ? "image"
        : mimeType.includes("pdf") ? "pdf" : "text";

      // preserve original in storage
      const path = `${user.id}/${crypto.randomUUID()}-${fileName.replace(/[^\w.\- ]/g, "_")}`;
      const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: mimeType || "application/octet-stream" });
      if (upErr) throw new Error(`Could not store the original file: ${upErr.message}`);

      const { data: doc, error: docErr } = await supabase.from("kb_documents").insert({
        agent_id: user.id, title: fileName.replace(/\.[^.]+$/, ""), doc_type: docType,
        storage_path: path, content_hash: contentHash, status: "processing",
      }).select("id").single();
      if (docErr || !doc) throw new Error(`Could not create the document record: ${docErr?.message}`);
      const docId = (doc as { id: string }).id;
      await log(docId, user.id, "upload", "info", `Stored original file (${(bytes.byteLength / 1024).toFixed(0)} KB) as ${docType}.`);

      try {
        let text = "";
        let pages: number | null = null;
        if (docType === "pdf") {
          const r = await extractPdfText(bytes);
          text = r.text;
          pages = r.pages;
        } else if (docType === "xlsx" || docType === "csv") {
          text = new TextDecoder().decode(bytes);
          if (docType === "xlsx") text = await extractXlsxText(bytes) || text;
        } else if (docType === "docx") {
          text = await extractDocxText(bytes);
        } else if (docType === "image") {
          text = await ocrImage(base64, mimeType || "image/jpeg");
        } else {
          text = new TextDecoder().decode(bytes);
        }
        const result = await processDocument(docId, user.id, text, pages);
        return new Response(JSON.stringify({ ok: true, documentId: docId, ...result, duplicate: false }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      } catch (err) {
        await markFailed(docId, user.id, err instanceof Error ? err.message : "Processing failed.");
        return new Response(JSON.stringify({ ok: false, documentId: docId, error: err instanceof Error ? err.message : "Processing failed." }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    // ---- ingest from URL (official websites / PDF links) ----
    if (action === "ingest_url") {
      const { url } = body as { url: string };
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(url);
      } catch {
        return new Response(JSON.stringify({ error: "Enter a valid URL including https://" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        return new Response(JSON.stringify({ error: "Only http and https URLs are supported." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const res = await fetch(parsedUrl.toString(), { redirect: "follow" });
      if (!res.ok) {
        return new Response(JSON.stringify({ error: `The website returned an error (${res.status}). Check the URL and try again.` }), { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const contentType = res.headers.get("content-type") ?? "";
      const isPdf = contentType.includes("pdf") || parsedUrl.pathname.toLowerCase().endsWith(".pdf");
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.byteLength > 20 * 1024 * 1024) {
        return new Response(JSON.stringify({ error: "The file at this URL is larger than 20 MB." }), { status: 413, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const contentHash = await sha256Hex(bytes);
      const dup = await checkDuplicate(contentHash, user.id);
      if (dup) {
        return new Response(JSON.stringify({ duplicate: true, existing: dup }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const fileName = decodeURIComponent(parsedUrl.pathname.split("/").pop() || "webpage");
      const docType = isPdf ? "pdf" : "url";
      const path = `${user.id}/${crypto.randomUUID()}-${fileName.replace(/[^\w.\- ]/g, "_")}`;
      const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: contentType || "application/octet-stream" });
      if (upErr) throw new Error(`Could not store the original file: ${upErr.message}`);

      const { data: doc, error: docErr } = await supabase.from("kb_documents").insert({
        agent_id: user.id, title: fileName.replace(/\.[^.]+$/, "") || parsedUrl.hostname, doc_type: docType,
        source_url: parsedUrl.toString(), storage_path: path, content_hash: contentHash, status: "processing",
      }).select("id").single();
      if (docErr || !doc) throw new Error(`Could not create the document record: ${docErr?.message}`);
      const docId = (doc as { id: string }).id;
      await log(docId, user.id, "upload", "info", `Fetched ${isPdf ? "PDF" : "web page"} from ${parsedUrl.hostname}.`);

      try {
        let text = "";
        let pages: number | null = null;
        if (isPdf) {
          const r = await extractPdfText(bytes);
          text = r.text;
          pages = r.pages;
        } else {
          // strip scripts/styles/tags from HTML
          const html = new TextDecoder().decode(bytes);
          text = html
            .replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
            .replace(/<[^>]+>/g, "\n").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
            .replace(/\n{3,}/g, "\n\n").trim();
        }
        const result = await processDocument(docId, user.id, text, pages);
        return new Response(JSON.stringify({ ok: true, documentId: docId, ...result, duplicate: false }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      } catch (err) {
        await markFailed(docId, user.id, err instanceof Error ? err.message : "Processing failed.");
        return new Response(JSON.stringify({ ok: false, documentId: docId, error: err instanceof Error ? err.message : "Processing failed." }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    // ---- approve: publish pending document as verified knowledge ----
    if (action === "approve") {
      const { documentId } = body as { documentId: string };
      const { data: doc } = await supabase.from("kb_documents").select("id, status, chunk_count, title").eq("id", documentId).maybeSingle();
      const d = doc as { id: string; status: string; chunk_count: number; title: string } | null;
      if (!d) return new Response(JSON.stringify({ error: "Document not found." }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (d.status !== "pending_approval") {
        return new Response(JSON.stringify({ error: "Only documents that finished processing and are awaiting approval can be published." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      if (!d.chunk_count || d.chunk_count === 0) {
        return new Response(JSON.stringify({ error: "Document has no indexed chunks — cannot publish incomplete documents." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      await supabase.from("kb_documents").update({ status: "approved" }).eq("id", documentId);
      await log(documentId, user.id, "approve", "info", `Published "${d.title}" to the AI knowledge base.`);
      await supabase.from("audit_logs").insert({
        agent_id: user.id, module: "kb-ingestion", action: "approve", entity_type: "kb_documents", entity_id: documentId,
        details: { title: d.title } as unknown as Record<string, unknown>,
      });
      return new Response(JSON.stringify({ ok: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ---- supersede: mark old version replaced by a newer document ----
    if (action === "supersede") {
      const { documentId, newDocumentId } = body as { documentId: string; newDocumentId: string | null };
      const { data: doc } = await supabase.from("kb_documents").select("id, title, status").eq("id", documentId).maybeSingle();
      if (!doc) return new Response(JSON.stringify({ error: "Document not found." }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const update: Record<string, unknown> = { status: "superseded" };
      if (newDocumentId) update.supersedes_id = newDocumentId;
      await supabase.from("kb_documents").update(update).eq("id", documentId);
      await log(documentId, user.id, "supersede", "info", `Marked "${(doc as { title: string }).title}" as superseded.`);
      return new Response(JSON.stringify({ ok: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ---- retry a failed document ----
    if (action === "retry") {
      const { documentId } = body as { documentId: string };
      const { data: doc } = await supabase.from("kb_documents").select("id, storage_path, doc_type, status, chunk_count").eq("id", documentId).maybeSingle();
      const d = doc as { id: string; storage_path: string; doc_type: string; status: string; chunk_count: number } | null;
      if (!d) return new Response(JSON.stringify({ error: "Document not found." }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (d.status !== "failed" && !(d.status === "pending_approval" && !d.chunk_count)) return new Response(JSON.stringify({ error: "Only failed documents, or documents awaiting approval with no indexed chunks, can be reprocessed." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });

      await supabase.from("kb_document_chunks").delete().eq("document_id", documentId);
      const { data: fileData, error: dlErr } = await supabase.storage.from(BUCKET).download(d.storage_path);
      if (dlErr || !fileData) {
        await markFailed(documentId, user.id, "Retry failed: the original file could not be reloaded from storage.");
        return new Response(JSON.stringify({ error: "The original file could not be reloaded from storage." }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const bytes = new Uint8Array(await fileData.arrayBuffer());
      try {
        let text = "";
        let pages: number | null = null;
        if (d.doc_type === "pdf") { const r = await extractPdfText(bytes); text = r.text; pages = r.pages; }
        else if (d.doc_type === "docx") text = await extractDocxText(bytes);
        else if (d.doc_type === "xlsx") text = await extractXlsxText(bytes);
        else if (d.doc_type === "image") text = await ocrImage(btoa(String.fromCharCode(...bytes.slice(0, 8 * 1024 * 1024))), "image/jpeg");
        else text = new TextDecoder().decode(bytes);
        const result = await processDocument(documentId, user.id, text, pages);
        return new Response(JSON.stringify({ ok: true, ...result }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      } catch (err) {
        await markFailed(documentId, user.id, err instanceof Error ? err.message : "Retry failed.");
        return new Response(JSON.stringify({ error: err instanceof Error ? err.message : "Retry failed." }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    // ---- semantic search (used by the dashboard preview) ----
    if (action === "search") {
      const { query, limit } = body as { query: string; limit?: number };
      if (!query) return new Response(JSON.stringify({ error: "query is required." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const embedding = await embedText(query);
      const { data, error } = await supabase.rpc("match_kb_chunks", {
        query_embedding: embedding, match_count: Math.min(limit ?? 5, 20), p_agent_id: user.id,
      });
      if (error) throw new Error(`Semantic search failed: ${error.message}`);
      return new Response(JSON.stringify({ results: data }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    return new Response(JSON.stringify({ error: "Unknown action." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Server error.";
    return new Response(JSON.stringify({ error: msg }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
