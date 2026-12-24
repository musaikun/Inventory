-- UX-001: 定期の未実施を持ち越す。carry_from ＝ 持ち越しを始めた日（この日からの回だけ持ち越す）。NULL ＝ 持ち越さず未実施として残す（初め）
ALTER TABLE checklists ADD COLUMN carry_from TEXT;
CREATE INDEX IF NOT EXISTS idx_checklists_carry ON checklists(shop_code) WHERE carry_from IS NOT NULL;
