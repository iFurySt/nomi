// Package publishing owns the cross-client publishing protocol and durable attempts.
// Channel adapters receive an article and a checkpoint, never a Nomi session.
package publishing

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type Article struct {
	Title, Content string
	Images         map[string][]byte
}

type request struct {
	Article
	Op, Destination, AppID, Note, ID, Version, Action, RetryOf string
}

type Receipt struct {
	ID           string `json:"id"`
	Version      string `json:"version"`
	Action       string `json:"action"`
	Started      int64  `json:"started"`
	RetryOf      string `json:"retryOf,omitempty"`
	Status       string `json:"status"`
	RemoteID     string `json:"remoteId,omitempty"`
	Code         int    `json:"code,omitempty"`
	Checked      bool   `json:"checked,omitempty"`
	Stage        string `json:"stage,omitempty"`
	PendingUntil int64  `json:"pendingUntil,omitempty"`
}

type Channel struct {
	Owner, Destination string
	Actions            []string
	Deliver            func(context.Context, Article, *Receipt, func() error)
}

type Service struct {
	db       *pgxpool.Pool
	channels map[string]Channel
}

func New(db *pgxpool.Pool, channels map[string]Channel) *Service {
	return &Service{db: db, channels: channels}
}

const deliveryTimeout = 3 * time.Minute

func (scope history) send(parent context.Context, adapter Channel, in request) (Receipt, error) {
	job, created, err := scope.reserve(parent, in)
	if err != nil || !created {
		return job, err
	}
	// Keep the original unknown reservation safe for older clients, even if
	// the process stops. Slow deliveries finish independently of the HTTP reply.
	initial := job
	done := make(chan error, 1)
	go func() {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(parent), deliveryTimeout)
		defer cancel()
		save := func() error {
			dbctx, stop := context.WithTimeout(context.Background(), 4*time.Second)
			defer stop()
			return scope.save(dbctx, job)
		}
		adapter.Deliver(ctx, in.Article, &job, save)
		job.PendingUntil = 0
		done <- save()
	}()
	select {
	case err := <-done:
		return job, err
	case <-time.After(35 * time.Second):
		return initial, nil
	case <-parent.Done():
		return initial, nil
	}
}
