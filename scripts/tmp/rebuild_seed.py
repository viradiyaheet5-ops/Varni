import re

sql = open('/tmp/seed_questions_fixed.sql').read()
start = sql.index('FROM (VALUES') + len('FROM (VALUES')
end = sql.index(') AS q')
block = sql[start:end]

row_re = re.compile(r"\('((?:[^']|'')*)'::text, ARRAY\[(.*?)\]::text\], '([a-z-]+)'::text\)")
rows = row_re.findall(block)
print('parsed rows:', len(rows))

out = []
seen = set()
for q, kws, cat in rows:
    q = q.replace("''", "'")
    kw = [k.replace("''", "'") for k in re.findall(r"'((?:[^']|'')*)'", kws)]
    kw = list(dict.fromkeys(k for k in kw if k.strip()))
    if q in seen:
        continue
    seen.add(q)
    out.append((q, kw, cat))

esc = lambda s: s.replace("'", "''")
lines = []
for q, kw, cat in out:
    arr = 'ARRAY[' + ', '.join("'" + esc(k) + "'" for k in kw) + ']'
    lines.append("  ('%s', %s, '%s')" % (esc(q), arr, cat))

nl = chr(10)
new_sql = f"""/*
# Seed 200+ real-world AI test questions

1. Plain-English summary
   Populates the shared test-question bank used by the Knowledge Base accuracy
   analytics: {len(out)} questions across Health, Life, Motor, General,
   Claims/Regulatory and CRM/Agent-operations. Each question stores expected
   keywords the AI answer must contain to pass.

2. Data
   - Inserts into kb_test_questions with agent_id NULL (shared bank rows).
   - Idempotent: skips questions that already exist (matched by question text).

3. Security
   - No changes; RLS unchanged.
*/

INSERT INTO kb_test_questions (agent_id, question, expected_keywords, category)
SELECT NULL, q.question, q.keywords, q.category
FROM (VALUES
{nl.join(lines)}
) AS q(question, keywords, category)
WHERE NOT EXISTS (
  SELECT 1 FROM kb_test_questions t WHERE t.question = q.question
);
"""

open('/tmp/seed_final.sql', 'w').write(new_sql)
print('final rows:', len(out))
print(new_sql[:700])
