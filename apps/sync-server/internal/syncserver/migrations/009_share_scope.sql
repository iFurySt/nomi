-- Opt in only on creation. Do not silently disclose files on previously issued links.
ALTER TABLE sync_note_shares ADD COLUMN full_content boolean NOT NULL DEFAULT false;
