INSERT INTO public.checklists (title, description, items, status, display_order) VALUES
(
    'Before the DELF exam',
    'What to bring when you register, so you don''t have to come back, and where to prepare.',
    '[
        {"text": "Print a French copy of your ID and bring it to campus when you register for the exam"},
        {"text": "Bring the money in euros"},
        {"text": "Prepare with the DELF B2 resources on Info Links", "url": "https://infolinks.app/?q=DELF%20B2"}
    ]'::jsonb,
    'approved',
    1
),
(
    'Before the Licence degree',
    'What you need before the Licence is awarded.',
    '[
        {"text": "All required courses passed"},
        {"text": "DELF B1"},
        {"text": "Rapport de stage (internship report)"},
        {
            "text": "At least 18 credits chosen among these courses (Ouverture)",
            "children": [
                {"text": "NSY103 · Linux : principes et programmation", "note": "Ouverture · 3rd year, Semestre 5 · 6 credits"},
                {"text": "NFP121 · Programmation avancée (Java 4)", "note": "Ouverture · 3rd year, Semestre 5 · 6 credits"},
                {"text": "RCP101 · Recherche opérationnelle et aide à la décision (RO)", "note": "Ouverture · 3rd year, Semestre 5 · 6 credits"},
                {"text": "RSX101 · Réseaux et protocoles pour l''Internet (RSX)", "note": "Ouverture · 3rd year, Semestre 6 · 6 credits"},
                {"text": "NFP107 · Systèmes de gestion de bases de données (SGBD)", "note": "Ouverture · 3rd year, Semestre 6 · 6 credits"}
            ]
        }
    ]'::jsonb,
    'approved',
    2
),
(
    'Before the Master degree',
    'What you need before the Master is awarded.',
    '[
        {"text": "All required courses passed"},
        {"text": "DELF B2"},
        {"text": "Mémoire (thesis)"}
    ]'::jsonb,
    'approved',
    3
);
