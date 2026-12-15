CREATE TABLE evals (
 id INTEGER PRIMARY KEY,
 created INTEGER NOT NULL,
 model TEXT NOT NULL,
 name TEXT NOT NULL,
 config TEXT NOT NULL,
 svg TEXT,
 error TEXT,
 thinking INTEGER,
 output INTEGER,
 cost REAL,
 elapsed INTEGER
);
CREATE INDEX evals_created ON evals(created);
