SELECT count(*) AS entries, min(activity_date) AS earliest,
       max(activity_date) AS latest, max(id) AS last_id,
       (SELECT count(*) FROM reward_processing) AS processed,
       (SELECT count(*) FROM reward_log) AS rewards,
       (SELECT count(*) FROM lwl_events) AS events,
       (SELECT count(*) FROM activity_retries) AS retries,
       (SELECT count(*) FROM achievements) AS achievements
FROM activity_log;
