-- December 2026 only. This file prepares an inert one-time request table.
-- It does not issue a request. Never run it as an application migration.
CREATE TABLE launch_request_2027 (
  expected_count INTEGER NOT NULL,
  expected_last_id INTEGER NOT NULL
);

CREATE TRIGGER prepare_launch_2027 AFTER INSERT ON launch_request_2027
BEGIN
  SELECT CASE WHEN
    NEW.expected_count < 1 OR
    (SELECT count(*) FROM activity_log) <> NEW.expected_count OR
    (SELECT max(id) FROM activity_log) IS NOT NEW.expected_last_id OR
    EXISTS (SELECT 1 FROM activity_log WHERE character_id IS NOT 1
      OR activity_date IS NULL OR activity_date NOT BETWEEN '2026-12-01' AND '2026-12-31'
      OR date(activity_date) IS NOT activity_date)
    THEN RAISE(ABORT,'Review the test entry range') END;

  SELECT CASE WHEN
    (SELECT count(*) FROM character) <> 1 OR
    NOT EXISTS(SELECT 1 FROM character WHERE id=1) OR
    (SELECT count(*) FROM attributes) <> 5 OR
    (SELECT count(DISTINCT name) FROM attributes WHERE character_id=1
      AND name IN ('Vitality','Knowledge','Creativity','Spirit','Connection')) <> 5 OR
    EXISTS (SELECT 1 FROM achievements)
    THEN RAISE(ABORT,'Review character and achievement data') END;

  DELETE FROM activity_retries WHERE activity_id IN (SELECT id FROM activity_log);
  DELETE FROM reward_log WHERE activity_id IN (SELECT id FROM activity_log);
  DELETE FROM reward_processing WHERE activity_id IN (SELECT id FROM activity_log);
  DELETE FROM lwl_events WHERE character_id=1 AND activity_id IN (SELECT id FROM activity_log);
  DELETE FROM activity_log WHERE character_id=1;

  UPDATE attributes SET
    rank=CASE name WHEN 'Connection' THEN 'Iron' ELSE 'Bronze' END,
    level=CASE name WHEN 'Vitality' THEN 3 WHEN 'Knowledge' THEN 5
      WHEN 'Creativity' THEN 7 WHEN 'Spirit' THEN 1 WHEN 'Connection' THEN 8 END,
    xp=0, banked_development=0, revision=revision+1
  WHERE character_id=1;

  SELECT CASE WHEN changes() <> 5 OR
    EXISTS (SELECT 1 FROM activity_retries) OR EXISTS (SELECT 1 FROM reward_log) OR
    EXISTS (SELECT 1 FROM reward_processing) OR EXISTS (SELECT 1 FROM lwl_events) OR
    EXISTS (SELECT 1 FROM activity_log)
    THEN RAISE(ABORT,'Unexpected rows remain') END;
END;
