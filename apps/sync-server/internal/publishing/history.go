package publishing

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type history struct {
	db                  *pgxpool.Pool
	owner, channel, key string
}

var errConflict = errors.New("publishing attempt conflicts with a previous send")

const scopeSQL = "owner_id=$1 AND channel=$2 AND note_key=$3"

func (h history) list(ctx context.Context) ([]Receipt, error) {
	rows, err := h.db.Query(ctx, "SELECT receipt FROM publishing_attempts WHERE "+scopeSQL+" ORDER BY sequence DESC", h.owner, h.channel, h.key)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Receipt{}
	for rows.Next() {
		var row Receipt
		if err = rows.Scan(&row); err != nil {
			return nil, err
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

// Commit unknown before contacting a platform. A concurrent request, a lost
// response or a restart must never replay a possibly successful write.
func (h history) reserve(ctx context.Context, in request) (Receipt, bool, error) {
	var job Receipt
	tx, err := h.db.Begin(ctx)
	if err != nil {
		return job, false, err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1, 71001))", h.channel+h.key); err != nil {
		return job, false, err
	}
	err = tx.QueryRow(ctx, "SELECT receipt FROM publishing_attempts WHERE "+scopeSQL+" AND attempt_id=$4", h.owner, h.channel, h.key, in.ID).Scan(&job)
	if err == nil {
		if job.Version != in.Version || job.Action != in.Action || job.RetryOf != in.RetryOf {
			return job, false, errConflict
		}
		return job, false, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return job, false, err
	}
	job = Receipt{ID: in.ID, Version: in.Version, Action: in.Action, RetryOf: in.RetryOf, Started: time.Now().UnixMilli(), Status: "unknown"}
	job.PendingUntil = job.Started + deliveryTimeout.Milliseconds()
	var prev Receipt
	err = tx.QueryRow(ctx, "SELECT receipt FROM publishing_attempts WHERE "+scopeSQL+" AND version=$4 ORDER BY sequence DESC LIMIT 1", h.owner, h.channel, h.key, in.Version).Scan(&prev)
	if err == nil {
		if prev.Status != "failed" || prev.ID != in.RetryOf || prev.Action != in.Action {
			return job, false, errConflict
		}
		job.RemoteID = prev.RemoteID
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return job, false, err
	}
	// A local preflight error can have a retry ID but no prior server receipt.
	_, err = tx.Exec(ctx, `INSERT INTO publishing_attempts(owner_id,channel,note_key,attempt_id,version,receipt)
 VALUES($1,$2,$3,$4,$5,$6)`, h.owner, h.channel, h.key, job.ID, job.Version, job)
	if err != nil {
		return job, false, err
	}
	return job, true, tx.Commit(ctx)
}

func (h history) save(ctx context.Context, job Receipt) error {
	tag, err := h.db.Exec(ctx, "UPDATE publishing_attempts SET receipt=$5 WHERE "+scopeSQL+" AND attempt_id=$4", h.owner, h.channel, h.key, job.ID, job)
	if err == nil && tag.RowsAffected() != 1 {
		return errors.New("missing publishing attempt")
	}
	return err
}
