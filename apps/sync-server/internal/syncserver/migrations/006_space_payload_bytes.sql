-- Maintain logical live payload bytes as rows change, including older v1 writers.
ALTER TABLE sync_spaces ADD COLUMN payload_bytes bigint NOT NULL DEFAULT 0;
CREATE FUNCTION sync_payload_bytes(gone boolean, metadata jsonb, body text)
RETURNS bigint LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN gone THEN 0::bigint ELSE
    coalesce(octet_length(metadata::text),0)::bigint + coalesce(octet_length(body),0) END
$$;
LOCK TABLE sync_entities IN SHARE ROW EXCLUSIVE MODE;
UPDATE sync_spaces s SET payload_bytes = t.bytes FROM
 (SELECT space_id, sum(sync_payload_bytes(deleted,data,source)) AS bytes
  FROM sync_entities GROUP BY space_id) t WHERE s.id=t.space_id;
-- Transition tables update each affected space once per SQL statement.
CREATE FUNCTION sync_track_payload_bytes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP = 'INSERT' THEN
   UPDATE sync_spaces s SET payload_bytes=s.payload_bytes+d.bytes FROM
    (SELECT space_id,sum(sync_payload_bytes(deleted,data,source)) AS bytes FROM new_rows GROUP BY space_id) d
    WHERE s.id=d.space_id AND d.bytes<>0;
 ELSIF TG_OP = 'DELETE' THEN
   UPDATE sync_spaces s SET payload_bytes=s.payload_bytes-d.bytes FROM
    (SELECT space_id,sum(sync_payload_bytes(deleted,data,source)) AS bytes FROM old_rows GROUP BY space_id) d
    WHERE s.id=d.space_id AND d.bytes<>0;
 ELSE
   UPDATE sync_spaces s SET payload_bytes=s.payload_bytes+d.bytes FROM
    (SELECT space_id,sum(delta) AS bytes FROM
      (SELECT space_id,sync_payload_bytes(deleted,data,source) AS delta FROM new_rows
       UNION ALL SELECT space_id,-sync_payload_bytes(deleted,data,source) FROM old_rows) changes
     GROUP BY space_id) d WHERE s.id=d.space_id AND d.bytes<>0;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER sync_payload_insert AFTER INSERT ON sync_entities REFERENCING NEW TABLE AS new_rows
 FOR EACH STATEMENT EXECUTE FUNCTION sync_track_payload_bytes();
CREATE TRIGGER sync_payload_update AFTER UPDATE ON sync_entities REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
 FOR EACH STATEMENT EXECUTE FUNCTION sync_track_payload_bytes();
CREATE TRIGGER sync_payload_delete AFTER DELETE ON sync_entities REFERENCING OLD TABLE AS old_rows
 FOR EACH STATEMENT EXECUTE FUNCTION sync_track_payload_bytes();
