/*
# Allow Primary Manager to correct shared knowledge articles

1. Plain-English summary
   System-seeded knowledge articles have no owner, so previously no signed-in
   user could edit them. This adds an UPDATE policy allowing users whose
   profiles.role = 'manager' (the Primary Manager / admin) to correct shared
   articles. Regular agents still cannot modify shared articles.

2. Security changes
   - New policy "kb_articles_manager_update" on kb_articles FOR UPDATE to
     authenticated, using a profiles role check.
*/

DROP POLICY IF EXISTS "kb_articles_manager_update" ON kb_articles;
CREATE POLICY "kb_articles_manager_update" ON kb_articles
FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'manager'))
WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'manager'));
