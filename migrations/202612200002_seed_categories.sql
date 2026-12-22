-- Idempotent seed for the 8 core marketplace categories (Polish launch locale).

INSERT INTO categories (slug, icon_key, sort_order) VALUES
    ('sport', 'dumbbell', 10),
    ('languages', 'globe', 20),
    ('music', 'music', 30),
    ('dance', 'activity', 40),
    ('art', 'palette', 50),
    ('coding', 'code', 60),
    ('cooking', 'utensils', 70),
    ('kids', 'smile', 80)
ON CONFLICT (slug) DO UPDATE SET
    icon_key = EXCLUDED.icon_key,
    sort_order = EXCLUDED.sort_order;

INSERT INTO category_translations (category_id, locale, name, description)
SELECT c.id, 'pl', t.name, t.description
FROM (VALUES
    ('sport', 'Sport i ruch', 'Tenis, pływanie, wspinaczka, joga'),
    ('languages', 'Języki obce', 'Konwersacje, egzaminy, zajęcia 1:1'),
    ('music', 'Muzyka', 'Pianino, gitara, wokal, produkcja'),
    ('dance', 'Taniec', 'Współczesny, salsa, hip-hop, balet'),
    ('art', 'Sztuka i rękodzieło', 'Ceramika, rysunek, malarstwo, foto'),
    ('coding', 'Technologia i nauka', 'Programowanie, robotyka, korepetycje'),
    ('cooking', 'Warsztaty kulinarne', 'Kuchnia świata, piekarstwo, kawa'),
    ('kids', 'Dla dzieci i młodzieży', 'Kreatywne grupy, ruch, rozwój')
) AS t(slug, name, description)
JOIN categories c ON c.slug = t.slug
ON CONFLICT (category_id, locale) DO UPDATE SET
    name = EXCLUDED.name,
    description = EXCLUDED.description;
