CREATE TABLE intake_batches (
  id TEXT PRIMARY KEY, members TEXT NOT NULL
) STRICT;
CREATE TABLE captures (
  sequence INTEGER PRIMARY KEY, batch TEXT NOT NULL REFERENCES intake_batches,
  ticket TEXT NOT NULL REFERENCES tickets, scope TEXT NOT NULL, url TEXT NOT NULL, ref TEXT NOT NULL,
  snapshot TEXT, failure TEXT,
  CHECK ((snapshot IS NULL) != (failure IS NULL))
) STRICT;
CREATE INDEX resolved_url ON captures(scope, url, sequence DESC);
CREATE INDEX latest_capture ON captures(ticket, sequence DESC);
PRAGMA user_version=2;
