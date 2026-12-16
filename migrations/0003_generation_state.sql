ALTER TABLE evals ADD COLUMN state TEXT NOT NULL DEFAULT 'queued'
 CHECK (state IN ('queued', 'running', 'done', 'failed'));
ALTER TABLE evals ADD COLUMN started INTEGER;

-- Old requests were never queued. Do not replay them or change their quota.
UPDATE evals SET
 state = CASE WHEN svg IS NOT NULL THEN 'done' ELSE 'failed' END,
 error = CASE WHEN elapsed IS NULL AND error IS NULL THEN 'Generation interrupted.' ELSE error END;
