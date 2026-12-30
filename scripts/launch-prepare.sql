-- December 2026 only. This file prepares an inert one-time request table.
-- It does not issue a request. Never run it as an application migration.
CREATE TABLE launch_request_2027 (
  expected_count INTEGER NOT NULL,
  expected_last_id INTEGER NOT NULL,
  expected_workouts INTEGER NOT NULL,
  expected_choices INTEGER NOT NULL
);

CREATE TRIGGER prepare_launch_2027 AFTER INSERT ON launch_request_2027
BEGIN
  -- Toronto is UTC-5 on these dates. Refuse early, late and repeated requests.
  SELECT CASE WHEN CURRENT_TIMESTAMP < '2026-12-30 05:00:00'
    OR CURRENT_TIMESTAMP >= '2027-01-01 05:00:00'
    OR (SELECT count(*) FROM launch_request_2027) <> 1
    THEN RAISE(ABORT,'Review Toronto launch date and request') END;

  SELECT CASE WHEN
    (SELECT count(*) FROM garmin_workouts) <> NEW.expected_workouts OR
    (SELECT count(*) FROM garmin_choices) <> NEW.expected_choices OR
    EXISTS (SELECT 1 FROM garmin_workouts WHERE workout_date IS NULL
      OR workout_date NOT BETWEEN '2026-12-01' AND '2026-12-31'
      OR date(workout_date,'+0 days') IS NOT workout_date) OR
    EXISTS (SELECT 1 FROM garmin_choices c
      LEFT JOIN garmin_workouts w ON w.id=c.id
      LEFT JOIN activity_log a ON a.id=c.activity_id
      WHERE w.id IS NULL OR c.included NOT IN (0,1)
        OR (c.activity_id IS NULL AND c.included<>0)
        OR (c.activity_id IS NOT NULL AND a.activity_date IS NOT w.workout_date))
    THEN RAISE(ABORT,'Review Garmin dates, choices and counts') END;

  SELECT CASE WHEN
    NEW.expected_count < 1 OR
    (SELECT count(*) FROM activity_log) <> NEW.expected_count OR
    (SELECT max(id) FROM activity_log) IS NOT NEW.expected_last_id OR
    EXISTS (SELECT 1 FROM activity_log WHERE character_id IS NOT 1
      OR activity_date IS NULL OR activity_date NOT BETWEEN '2026-12-01' AND '2026-12-31'
      OR date(activity_date,'+0 days') IS NOT activity_date)
    THEN RAISE(ABORT,'Review the test entry range') END;

  SELECT CASE WHEN
    (SELECT count(*) FROM character) <> 1 OR
    NOT EXISTS(SELECT 1 FROM character WHERE id=1) OR
    (SELECT count(*) FROM attributes) <> 5 OR
    (SELECT count(DISTINCT name) FROM attributes WHERE character_id=1
      AND name IN ('Vitality','Knowledge','Creativity','Spirit','Connection')) <> 5 OR
    EXISTS (SELECT 1 FROM achievements)
    THEN RAISE(ABORT,'Review character and achievement data') END;

  DELETE FROM garmin_choices;
  DELETE FROM garmin_workouts;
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
    EXISTS (SELECT 1 FROM garmin_workouts) OR EXISTS (SELECT 1 FROM garmin_choices) OR
    EXISTS (SELECT 1 FROM submission_keys) OR EXISTS (SELECT 1 FROM activity_log)
    THEN RAISE(ABORT,'Unexpected rows remain') END;
END;
