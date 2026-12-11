-- Pull request follow-ups were removed; their Inbox events no longer parse.
DELETE FROM `inbox_events` WHERE json_extract(`value`, '$.kind') = 'github_event';
