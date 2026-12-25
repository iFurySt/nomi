package syncserver

import (
	"context"
	"crypto/rand"
	"encoding/base32"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
)

const diagnosticTTL = 14 * 24 * time.Hour

var diagnosticID = regexp.MustCompile("^NOMI-[A-Z2-7]{16}$")
var appVersion = regexp.MustCompile(`^[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}$`)

// Only structured fields can enter the report. Re-encode the typed object,
// never retain the request body, headers, device identity or arbitrary messages.
type diagnosticReport struct {
	Schema       int               `json:"schema"`
	At           int64             `json:"at"`
	Version      string            `json:"version"`
	Platform     string            `json:"platform"`
	Phase        string            `json:"phase"`
	Initialized  bool              `json:"initialized"`
	Cursor       int64             `json:"cursor"`
	Baseline     int64             `json:"baseline"`
	Pending      bool              `json:"pending"`
	Conflicts    int64             `json:"conflicts"`
	Structural   bool              `json:"structural"`
	RemoteCursor *int64            `json:"remoteCursor,omitempty"`
	Events       []diagnosticEvent `json:"events"`
	Items        []diagnosticItem  `json:"items"`
}
type diagnosticEvent struct {
	Base   *int64 `json:"base,omitempty"`
	Remote *int64 `json:"remote,omitempty"`
	At     int64  `json:"at"`
	Event  string `json:"event"`
	Cursor *int64 `json:"cursor,omitempty"`
	Count  *int64 `json:"count,omitempty"`
	Status *int64 `json:"status,omitempty"`
}
type diagnosticItem struct {
	Kind        string `json:"kind"`
	Note        *int64 `json:"note,omitempty"`
	Reason      string `json:"reason"`
	Base        *int64 `json:"base,omitempty"`
	Remote      *int64 `json:"remote,omitempty"`
	LocalState  string `json:"localState"`
	RemoteState string `json:"remoteState"`
}

func (d diagnosticReport) valid() bool {
	oneOf := func(s string, values ...string) bool { return slices.Contains(values, s) }
	validValue := func(v string) bool { return oneOf(v, "missing", "empty", "default-title", "present") }
	nonnegative := func(ns ...*int64) bool {
		for _, n := range ns {
			if n != nil && *n < 0 {
				return false
			}
		}
		return true
	}
	if d.Schema != 1 || d.At <= 0 || !appVersion.MatchString(d.Version) || !oneOf(d.Platform, "darwin", "linux", "win32", "other") ||
		!oneOf(d.Phase, "off", "ready", "syncing", "pending", "conflict", "error", "auth") ||
		!nonnegative(&d.Cursor, &d.Baseline, &d.Conflicts, d.RemoteCursor) ||
		d.Events == nil || len(d.Events) > 256 || d.Items == nil || len(d.Items) > 40 {
		return false
	}
	for _, e := range d.Events {
		if e.At <= 0 || !nonnegative(e.Cursor, e.Count, e.Status, e.Base, e.Remote) || (e.Status != nil && *e.Status > 599) ||
			!oneOf(e.Event, "binding.new", "binding.open", "snapshot", "pull", "pull.reset", "pull.failed", "poll", "save", "apply", "apply.failed", "baseline.saved", "state.failed", "commit", "commit.ack", "commit.failed", "commit.retry", "review", "review.structure", "review.resolved", "review.undo", "sync.failed", "editor.busy", "conflict.no-base", "conflict.deletion", "conflict.title", "conflict.text", "conflict.other") {
			return false
		}
	}
	for _, i := range d.Items {
		if !validKind(i.Kind) || !validValue(i.LocalState) || !validValue(i.RemoteState) || !nonnegative(i.Note, i.Base, i.Remote) ||
			!oneOf(i.Reason, "no-base", "deletion", "title", "text", "other") {
			return false
		}
	}
	return true
}
func (s *Server) submitDiagnostics(w http.ResponseWriter, r *http.Request, user string) {
	if !s.limiter.allowLimit("diagnostics:"+user, 5) {
		w.Header().Set("Retry-After", "60")
		writeError(w, problem(429, "rate_limited", "Try again later"))
		return
	}
	var report diagnosticReport
	if !decodeLimited(w, r, &report, 64*1024) {
		return
	}
	if !report.valid() {
		writeError(w, problem(400, "invalid_report", "Invalid diagnostics"))
		return
	}
	var key [10]byte
	if _, err := rand.Read(key[:]); err != nil {
		writeError(w, err)
		return
	}
	id := "NOMI-" + base32.StdEncoding.EncodeToString(key[:])
	data, err := json.Marshal(report)
	if err != nil {
		writeError(w, err)
		return
	}
	// Serialize the daily limit per account across server processes.
	ctx := r.Context()
	tx, err := s.Store.DB.Begin(ctx)
	if err != nil {
		writeError(w, err)
		return
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT id FROM sync_users WHERE id=$1 FOR UPDATE", user); err != nil {
		writeError(w, err)
		return
	}
	tag, err := tx.Exec(ctx, `INSERT INTO sync_diagnostics(id,user_id,report)
 SELECT $1,$2,$3 WHERE (SELECT count(*) FROM sync_diagnostics WHERE user_id=$2 AND created_at>now()-interval '24 hours')<20`, id, user, data)
	if err != nil {
		writeError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, problem(429, "rate_limited", "Daily report limit reached"))
		return
	}
	if err = tx.Commit(ctx); err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 201, map[string]string{"id": id})
}

// Diagnostic is deliberately available only to the operator CLI.
func (s *Store) Diagnostic(ctx context.Context, id string) (json.RawMessage, error) {
	if !diagnosticID.MatchString(id) {
		return nil, errors.New("invalid diagnostic ID")
	}
	var data json.RawMessage
	err := s.DB.QueryRow(ctx, "SELECT report FROM sync_diagnostics WHERE id=$1 AND created_at>$2", id, time.Now().Add(-diagnosticTTL)).Scan(&data)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, errors.New("diagnostic report unavailable or expired")
	}
	return data, err
}
