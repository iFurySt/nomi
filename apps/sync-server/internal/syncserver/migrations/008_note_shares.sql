-- The owner can retrieve the same random URL from any signed-in desktop.
-- Exclude these grants from disaster recovery dumps to avoid reviving old URLs.
CREATE TABLE sync_note_shares (
  space_id text NOT NULL REFERENCES sync_spaces(id) ON DELETE CASCADE,
  note_id text NOT NULL,
  token text NOT NULL UNIQUE,
  PRIMARY KEY (space_id, note_id)
);

CREATE FUNCTION revoke_deleted_note_share() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM sync_note_shares WHERE space_id = NEW.space_id AND note_id = NEW.id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER revoke_deleted_note_share AFTER UPDATE OF deleted ON sync_entities
FOR EACH ROW WHEN (NEW.kind = 'note' AND NEW.deleted)
EXECUTE FUNCTION revoke_deleted_note_share();
