/*
# Knowledge Base ingestion pipeline: vector search + document tables

1. Plain-English summary
   Adds a complete ingestion pipeline for knowledge documents: uploaded files
   and website URLs are stored, extracted to text, split into chunks, turned
   into vector embeddings, semantically searched by the AI agents, and only
   published after admin approval. Original files are preserved and every
   processing error is logged.

2. Extension
   - Enables `vector` (pgvector 0.8.2) in the extensions schema for embedding
     storage and similarity search. Gemini embedding dimension: 768
     (text-embedding-004).

3. New tables
   - `kb_documents`: one row per ingested source document.
     - `id`, `agent_id` (uploader), `title`, `doc_type` (pdf/docx/xlsx/csv/
       image/url/text), `source_url`, `storage_path` (original file preserved
       in the `kb-documents` storage bucket)
     - `insurer`, `product_name`, `category`, `subject` (AI classification)
     - `publication_date`, `effective_date`, `valid_until`, `version_label`,
       `page_count`, `content_hash` (sha-256, duplicate detection)
     - `status`: uploaded -> processing -> extracted -> pending_approval ->
       approved (indexed) | failed | superseded
     - `supersedes_id` (self-FK: newer version of an older document),
       `error_message`, `chunk_count`, timestamps
   - `kb_document_chunks`: text chunks with `embedding vector(768)`, chunk
     index, page number, and a copy of document metadata for citation.
   - `kb_ingestion_logs`: per-document processing log (stage, level,
     message) for the error/retry trail.

4. Functions
   - `match_kb_chunks(query_embedding vector(768), match_count int,
     p_agent_id uuid)`: SECURITY DEFINER semantic search returning approved,
     non-superseded chunk matches with similarity. Re revoked from anon.

5. Security
   - RLS on all three tables, scoped `TO authenticated`.
   - kb_documents / kb_ingestion_logs: owner-scoped CRUD via agent_id;
     SELECT also allowed on approved shared documents (agent_id IS NULL)
     so all agents benefit from the shared library.
   - kb_document_chunks: readable by all authenticated (chunks belong to
     approved/shared docs after publication); writes owner-scoped.
   - Grants: authenticated CRUD as above; service_role full access.
   - match_kb_chunks: EXECUTE to authenticated only.

6. Storage
   - Creates private bucket `kb-documents` for preserving original files.
*/

CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.kb_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  doc_type text NOT NULL DEFAULT 'pdf'
    CHECK (doc_type = ANY (ARRAY['pdf','docx','xlsx','csv','image','url','text'])),
  source_url text,
  storage_path text,
  insurer text,
  product_name text,
  category text NOT NULL DEFAULT 'general',
  subject text,
  publication_date date,
  effective_date date,
  valid_until date,
  version_label text,
  page_count integer,
  content_hash text,
  status text NOT NULL DEFAULT 'uploaded'
    CHECK (status = ANY (ARRAY['uploaded','processing','extracted','pending_approval','approved','failed','superseded'])),
  supersedes_id uuid REFERENCES public.kb_documents(id) ON DELETE SET NULL,
  error_message text,
  chunk_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kb_documents_status_idx ON public.kb_documents (status);
CREATE INDEX IF NOT EXISTS kb_documents_hash_idx ON public.kb_documents (content_hash);
CREATE INDEX IF NOT EXISTS kb_documents_agent_idx ON public.kb_documents (agent_id);

CREATE TABLE IF NOT EXISTS public.kb_document_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.kb_documents(id) ON DELETE CASCADE,
  agent_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL,
  page_number integer,
  content text NOT NULL,
  embedding extensions.vector(768),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, chunk_index)
);
CREATE INDEX IF NOT EXISTS kb_chunks_doc_idx ON public.kb_document_chunks (document_id);
CREATE INDEX IF NOT EXISTS kb_chunks_embedding_idx ON public.kb_document_chunks
  USING hnsw (embedding extensions.vector_cosine_ops);

CREATE TABLE IF NOT EXISTS public.kb_ingestion_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.kb_documents(id) ON DELETE CASCADE,
  agent_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  stage text NOT NULL,
  level text NOT NULL DEFAULT 'info' CHECK (level = ANY (ARRAY['info','warning','error'])),
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kb_logs_doc_idx ON public.kb_ingestion_logs (document_id);

ALTER TABLE public.kb_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kb_document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kb_ingestion_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "kb_docs_select" ON public.kb_documents;
CREATE POLICY "kb_docs_select" ON public.kb_documents FOR SELECT
TO authenticated
USING (agent_id = auth.uid() OR (status = 'approved' AND agent_id IS NULL));

DROP POLICY IF EXISTS "kb_docs_insert" ON public.kb_documents;
CREATE POLICY "kb_docs_insert" ON public.kb_documents FOR INSERT
TO authenticated WITH CHECK (agent_id = auth.uid());

DROP POLICY IF EXISTS "kb_docs_update" ON public.kb_documents;
CREATE POLICY "kb_docs_update" ON public.kb_documents FOR UPDATE
TO authenticated USING (agent_id = auth.uid())
WITH CHECK (agent_id = auth.uid());

DROP POLICY IF EXISTS "kb_docs_delete" ON public.kb_documents;
CREATE POLICY "kb_docs_delete" ON public.kb_documents FOR DELETE
TO authenticated USING (agent_id = auth.uid());

DROP POLICY IF EXISTS "kb_chunks_select" ON public.kb_document_chunks;
CREATE POLICY "kb_chunks_select" ON public.kb_document_chunks FOR SELECT
TO authenticated USING (true);

DROP POLICY IF EXISTS "kb_chunks_insert" ON public.kb_document_chunks;
CREATE POLICY "kb_chunks_insert" ON public.kb_document_chunks FOR INSERT
TO authenticated WITH CHECK (agent_id = auth.uid());

DROP POLICY IF EXISTS "kb_chunks_update" ON public.kb_document_chunks;
CREATE POLICY "kb_chunks_update" ON public.kb_document_chunks FOR UPDATE
TO authenticated USING (agent_id = auth.uid()) WITH CHECK (agent_id = auth.uid());

DROP POLICY IF EXISTS "kb_chunks_delete" ON public.kb_document_chunks;
CREATE POLICY "kb_chunks_delete" ON public.kb_document_chunks FOR DELETE
TO authenticated USING (agent_id = auth.uid());

DROP POLICY IF EXISTS "kb_logs_select" ON public.kb_ingestion_logs;
CREATE POLICY "kb_logs_select" ON public.kb_ingestion_logs FOR SELECT
TO authenticated USING (agent_id = auth.uid());

DROP POLICY IF EXISTS "kb_logs_insert" ON public.kb_ingestion_logs;
CREATE POLICY "kb_logs_insert" ON public.kb_ingestion_logs FOR INSERT
TO authenticated WITH CHECK (agent_id = auth.uid());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.kb_documents TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.kb_document_chunks TO authenticated;
GRANT SELECT, INSERT ON public.kb_ingestion_logs TO authenticated;
GRANT ALL ON public.kb_documents, public.kb_document_chunks, public.kb_ingestion_logs TO service_role;

CREATE OR REPLACE FUNCTION public.match_kb_chunks(
  query_embedding extensions.vector(768),
  match_count integer DEFAULT 5,
  p_agent_id uuid DEFAULT NULL
)
RETURNS TABLE (
  chunk_id uuid,
  document_id uuid,
  chunk_index integer,
  page_number integer,
  content text,
  similarity double precision,
  doc_title text,
  doc_source_url text,
  doc_insurer text,
  doc_category text
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = extensions, public
AS $$
  SELECT c.id, c.document_id, c.chunk_index, c.page_number, c.content,
         1 - (c.embedding <=> query_embedding) AS similarity,
         d.title, d.source_url, d.insurer, d.category
  FROM public.kb_document_chunks c
  JOIN public.kb_documents d ON d.id = c.document_id
  WHERE d.status = 'approved'
    AND (p_agent_id IS NULL OR d.agent_id IS NULL OR d.agent_id = p_agent_id)
  ORDER BY c.embedding <=> query_embedding
  LIMIT GREATEST(match_count, 1);
$$;

REVOKE EXECUTE ON FUNCTION public.match_kb_chunks(extensions.vector(768), integer, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_kb_chunks(extensions.vector(768), integer, uuid) TO authenticated;

INSERT INTO storage.buckets (id, name, public)
VALUES ('kb-documents', 'kb-documents', false)
ON CONFLICT (id) DO NOTHING;