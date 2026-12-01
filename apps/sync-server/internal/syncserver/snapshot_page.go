package syncserver

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"
)

type snapshotPage struct {
	Snapshot
	More bool `json:"hasMore"`
}

// The first page chooses a watermark. Subsequent pages must still see it;
// callers discard partial results and retry if there was an intervening write.
func (s *Store) SnapshotPage(ctx context.Context, user, space, kind, id string, revision *int64) (snapshotPage, error) {
	var out snapshotPage
	if (revision == nil && (kind != "" || id != "")) || (revision != nil && (!validKind(kind) || !safeID(id))) {
		return out, problem(400, "invalid_cursor", "Invalid snapshot position")
	}
	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return out, err
	}
	defer tx.Rollback(ctx)
	seq, _, err := owned(ctx, tx, user, space, false)
	if err != nil {
		return out, err
	}
	if revision != nil && *revision != seq {
		return out, problem(410, "reset_required", "Snapshot changed during pagination")
	}
	const limit = 256
	rows, err := tx.Query(ctx, `SELECT kind,id,version,deleted,data,source,updated_at FROM sync_entities WHERE space_id=$1 AND (kind,id)>($2,$3) ORDER BY kind,id LIMIT $4`, space, kind, id, limit+1)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	out.Snapshot = Snapshot{Protocol: Protocol, Cursor: seq, Records: []Record{}}
	size := 128
	for rows.Next() {
		var r Record
		var source *string
		if err = rows.Scan(&r.Kind, &r.ID, &r.Version, &r.Deleted, &r.Data, &source, &r.UpdatedAt); err != nil {
			return out, err
		}
		restoreSource(&r, source)
		encoded, err := json.Marshal(r)
		if err != nil {
			return out, err
		}
		if len(out.Records) >= limit || (len(out.Records) > 0 && size+len(encoded)+1 > MaxBody) {
			out.More = true
			break
		}
		out.Records = append(out.Records, r)
		size += len(encoded) + 1
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return out, err
	}
	return out, tx.Commit(ctx)
}
