-- Three more bucket types: physical cash, a goal to reach, and retirement
-- savings. The type is only a label (icon, default colour), so existing
-- buckets and totals are untouched and the old application keeps working.
ALTER TYPE bucket_type ADD VALUE IF NOT EXISTS 'cash';
ALTER TYPE bucket_type ADD VALUE IF NOT EXISTS 'goal';
ALTER TYPE bucket_type ADD VALUE IF NOT EXISTS 'pension';
