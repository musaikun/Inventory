ALTER TABLE checklists ADD COLUMN breaks_json TEXT;
CREATE INDEX IF NOT EXISTS idx_checklist_breaks ON checklists(shop_code) WHERE breaks_json IS NOT NULL;
