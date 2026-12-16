-- A generation OpenRouter failed does not use up a daily slot.
ALTER TABLE evals ADD COLUMN counted INTEGER NOT NULL DEFAULT 1;
UPDATE evals SET counted = 0 WHERE error LIKE 'OpenRouter %';
