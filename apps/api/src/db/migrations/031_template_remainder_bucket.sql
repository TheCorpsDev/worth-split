-- A percentage split of an amount in whole cents rarely comes out exact: each
-- share is rounded down and a few cents are left over. This marks the item of a
-- template that receives those cents, so the distributed total always equals the
-- amount typed. At most one item per template; a template without a mark (all
-- the ones made before) gives the cents to its first bucket with a share.
ALTER TABLE template_items
  ADD COLUMN receives_remainder boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX template_items_one_remainder
  ON template_items (template_id) WHERE receives_remainder;
