SELECT count(*) AS entries, min(activity_date) AS earliest,
       max(activity_date) AS latest, max(id) AS last_id,
       (SELECT count(*) FROM garmin_workouts) AS workouts,
       (SELECT count(*) FROM garmin_choices) AS choices,
       (SELECT min(workout_date) FROM garmin_workouts) AS first_workout,
       (SELECT max(workout_date) FROM garmin_workouts) AS last_workout,
       (SELECT count(*) FROM submission_keys) AS submissions,
       (SELECT count(*) FROM reward_processing) AS processed,
       (SELECT count(*) FROM reward_log) AS rewards,
       (SELECT count(*) FROM lwl_events) AS events,
       (SELECT count(*) FROM activity_retries) AS retries,
       (SELECT count(*) FROM achievements) AS achievements
FROM activity_log;
