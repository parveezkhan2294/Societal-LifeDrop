CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin')));
CREATE TABLE IF NOT EXISTS donors(id INTEGER PRIMARY KEY, name TEXT NOT NULL, contact TEXT UNIQUE NOT NULL, blood_group TEXT NOT NULL, city TEXT NOT NULL, consent INTEGER NOT NULL CHECK(consent IN (0,1)), willing INTEGER NOT NULL CHECK(willing IN (0,1)), created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS donor_lookup ON donors(blood_group,city,consent,willing);
CREATE TABLE IF NOT EXISTS institutions(id INTEGER PRIMARY KEY, name TEXT NOT NULL, city TEXT NOT NULL, verified INTEGER NOT NULL CHECK(verified IN (0,1)));
CREATE TABLE IF NOT EXISTS inventory(id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL REFERENCES institutions(id), blood_group TEXT NOT NULL, units INTEGER NOT NULL CHECK(units>=0), expiry_date TEXT NOT NULL, reported_date TEXT NOT NULL, UNIQUE(institution_id,blood_group));
CREATE TABLE IF NOT EXISTS thresholds(institution_id INTEGER NOT NULL REFERENCES institutions(id), blood_group TEXT NOT NULL, minimum_units INTEGER NOT NULL CHECK(minimum_units>=0), PRIMARY KEY(institution_id,blood_group));
CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY, name TEXT NOT NULL, blood_group TEXT NOT NULL, units INTEGER NOT NULL CHECK(units>0), city TEXT NOT NULL, contact TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('Pending','Under review','Matched','Closed')), created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS request_history(id INTEGER PRIMARY KEY, request_id TEXT NOT NULL REFERENCES requests(id), old_status TEXT, new_status TEXT NOT NULL, changed_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS matches(id INTEGER PRIMARY KEY, request_id TEXT NOT NULL REFERENCES requests(id), source TEXT NOT NULL, units INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), action TEXT NOT NULL, target TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS transfers(id INTEGER PRIMARY KEY, receiving_stock_id INTEGER NOT NULL REFERENCES inventory(id), offering_stock_id INTEGER NOT NULL REFERENCES inventory(id), blood_group TEXT NOT NULL, units INTEGER NOT NULL CHECK(units>0), status TEXT NOT NULL CHECK(status IN ('Proposed','Accepted','Declined')), created_at TEXT NOT NULL, CHECK(receiving_stock_id<>offering_stock_id));

-- Shared cursor for live clients, including across server restarts.
CREATE TABLE IF NOT EXISTS live_state (
    id INTEGER PRIMARY KEY CHECK (id=1),
    revision INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO live_state(id) VALUES(1);
