DELETE FROM public.checklists
WHERE user_id IS NULL
  AND title IN ('Before the DELF exam', 'Before the Licence degree', 'Before the Master degree');
