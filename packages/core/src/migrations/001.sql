CREATE TABLE tickets (
  id TEXT PRIMARY KEY, canonical TEXT NOT NULL UNIQUE
) STRICT;
CREATE TABLE obligations (
  ticket TEXT PRIMARY KEY REFERENCES tickets, path TEXT NOT NULL UNIQUE, owner TEXT NOT NULL, path_key TEXT NOT NULL UNIQUE
) STRICT;
CREATE TABLE jobs (
  id TEXT PRIMARY KEY REFERENCES tickets, stage TEXT NOT NULL, input TEXT NOT NULL,
  inputs TEXT NOT NULL, status TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'ready',
  attempt INTEGER NOT NULL DEFAULT 0, reason TEXT
) STRICT;
CREATE TABLE attempts (
  job TEXT NOT NULL REFERENCES jobs, stage TEXT NOT NULL, input TEXT NOT NULL,
  actor TEXT NOT NULL, attempt INTEGER NOT NULL, expires INTEGER NOT NULL,
  PRIMARY KEY(job,attempt), UNIQUE(job,stage,input,attempt)
) STRICT;
CREATE TABLE leases (
  job TEXT PRIMARY KEY, attempt INTEGER NOT NULL,
  FOREIGN KEY(job,attempt) REFERENCES attempts
) STRICT;
CREATE TABLE events (
  seq INTEGER PRIMARY KEY, job TEXT NOT NULL REFERENCES jobs, stage TEXT NOT NULL,
  actor TEXT NOT NULL, attempt INTEGER NOT NULL, input TEXT NOT NULL,
  output TEXT, timestamp INTEGER NOT NULL, kind TEXT NOT NULL, detail TEXT
) STRICT;
CREATE INDEX history ON events(job,seq);
CREATE TRIGGER immutable_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT,'immutable event'); END;
CREATE TRIGGER immutable_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT,'immutable event'); END;
CREATE TABLE artifacts (
  digest TEXT PRIMARY KEY, bytes INTEGER NOT NULL
) STRICT;
CREATE TABLE checkpoints (
  job TEXT NOT NULL, stage TEXT NOT NULL, input TEXT NOT NULL,
  output TEXT NOT NULL REFERENCES artifacts, attempt INTEGER NOT NULL, active INTEGER NOT NULL,
  PRIMARY KEY(job,stage,input), FOREIGN KEY(job,attempt) REFERENCES attempts
) STRICT;
CREATE UNIQUE INDEX current_checkpoint ON checkpoints(job,stage) WHERE active=1;
CREATE TABLE decisions (
  job TEXT NOT NULL REFERENCES jobs, claim TEXT NOT NULL, digest TEXT NOT NULL,
  decision TEXT NOT NULL, PRIMARY KEY(job,claim)
) STRICT;
CREATE TABLE operations (
  id TEXT PRIMARY KEY, job TEXT NOT NULL REFERENCES jobs, stage TEXT NOT NULL,
  input TEXT NOT NULL, name TEXT NOT NULL, receipt TEXT,
  UNIQUE(job,stage,input,name)
) STRICT;
CREATE INDEX unfinished ON operations(job) WHERE receipt IS NULL;
PRAGMA user_version=1;
