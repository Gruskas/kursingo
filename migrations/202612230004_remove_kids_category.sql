-- Remove the standalone 'kids' ("Dla dzieci i młodzieży") category.
-- Age suitability is represented by activity age bounds (min_age_years / max_age_years).

UPDATE activities
SET category_id = (SELECT id FROM categories WHERE slug = 'art')
WHERE category_id = (SELECT id FROM categories WHERE slug = 'kids')
  AND EXISTS (SELECT 1 FROM categories WHERE slug = 'art');

DELETE FROM categories WHERE slug = 'kids';
