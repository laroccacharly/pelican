-- Deleted IDs must never address a new evaluation or its generation alarm.
CREATE TABLE evals_new (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 created INTEGER NOT NULL,
 model TEXT NOT NULL,
 name TEXT NOT NULL,
 config TEXT NOT NULL,
 svg TEXT,
 error TEXT,
 thinking INTEGER,
 output INTEGER,
 cost REAL,
 elapsed INTEGER,
 counted INTEGER NOT NULL DEFAULT 1,
 state TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'running', 'done', 'failed')),
 started INTEGER
);

INSERT INTO evals_new (id,created,model,name,config,svg,error,thinking,output,cost,elapsed,counted,state,started)
 SELECT id,created,model,name,config,svg,error,thinking,output,cost,elapsed,counted,state,started FROM evals;
DROP TABLE evals;
ALTER TABLE evals_new RENAME TO evals;
CREATE INDEX evals_created ON evals(created);
