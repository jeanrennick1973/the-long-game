CREATE TABLE IF NOT EXISTS character (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL,
    birth_date TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS attributes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id INTEGER NOT NULL REFERENCES character(id),
    name TEXT NOT NULL,
    rank TEXT NOT NULL DEFAULT 'Iron'
        CHECK (rank IN ('Iron', 'Bronze', 'Silver', 'Gold', 'Diamond')),
    level INTEGER NOT NULL DEFAULT 0
        CHECK (level BETWEEN 0 AND 9),
    xp INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
    banked_development INTEGER NOT NULL DEFAULT 0
        CHECK (banked_development >= 0),
    revision INTEGER NOT NULL DEFAULT 0,
    UNIQUE (character_id, name)
);

CREATE TABLE IF NOT EXISTS activity_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id INTEGER NOT NULL REFERENCES character(id),
    activity_date TEXT NOT NULL,
    original_input TEXT NOT NULL,
    interpreted_data TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS reward_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    activity_id INTEGER NOT NULL REFERENCES activity_log(id),
    attribute_id INTEGER NOT NULL REFERENCES attributes(id),
    xp_awarded INTEGER NOT NULL DEFAULT 0,
    development_awarded INTEGER NOT NULL DEFAULT 0,
    reason TEXT NOT NULL,
    rule_version TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS achievements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id INTEGER NOT NULL REFERENCES character(id),
    activity_id INTEGER REFERENCES activity_log(id),
    achievement_key TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL,
    scope TEXT NOT NULL,
    scope_key TEXT NOT NULL,
    achieved_date TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (character_id, achievement_key, scope, scope_key)
);


CREATE TABLE IF NOT EXISTS reward_processing (
    activity_id INTEGER PRIMARY KEY
        REFERENCES activity_log(id),
    rule_version TEXT NOT NULL,
    processed_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP
);


CREATE TRIGGER IF NOT EXISTS attribute_revision_guard
BEFORE UPDATE ON attributes
FOR EACH ROW
WHEN NEW.revision != OLD.revision + 1
BEGIN
    SELECT RAISE(ABORT, 'Attribute revision conflict');
END;

CREATE TABLE IF NOT EXISTS lwl_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    activity_id INTEGER NOT NULL
        REFERENCES activity_log(id),
    activity_index INTEGER NOT NULL,
    character_id INTEGER NOT NULL
        REFERENCES character(id),
    activity_date TEXT NOT NULL,
    dimension TEXT NOT NULL CHECK (
        dimension IN (
            'Move', 'Learn', 'Create', 'Connect',
            'Reflect', 'Explore', 'Culture', 'Challenge'
        )
    ),
    category TEXT NOT NULL,
    subcategory TEXT,
    base_engagement INTEGER NOT NULL DEFAULT 0,
    engagement_awarded INTEGER NOT NULL DEFAULT 0,
    highlight_points INTEGER NOT NULL DEFAULT 0,
    rule_version TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(activity_id, activity_index, dimension)
);

CREATE INDEX IF NOT EXISTS idx_lwl_history
ON lwl_events (
    character_id,
    dimension,
    activity_date,
    category
);
