-- Count network pings by their step too, so the dashboard can tell which networks send new
-- installs and which send only versions without steps. `step` is the step a ping sent, '' when it
-- sent none, and NULL on rows counted before this column, whose steps were never recorded. NULLs
-- are never equal, so those rows sit beside the unique key and new pings never add to them.
CREATE TABLE ping_networks_stepped (
  day TEXT NOT NULL,
  asn INTEGER NOT NULL,
  app TEXT NOT NULL,
  platform TEXT NOT NULL,
  name TEXT NOT NULL,
  step TEXT,
  count INTEGER NOT NULL DEFAULT 0,
  UNIQUE (day, asn, app, platform, name, step)
);

INSERT INTO ping_networks_stepped (day, asn, app, platform, name, step, count)
SELECT day, asn, app, platform, name, NULL, count FROM ping_networks;

DROP TABLE ping_networks;
ALTER TABLE ping_networks_stepped RENAME TO ping_networks;
