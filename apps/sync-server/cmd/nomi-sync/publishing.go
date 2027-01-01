package main

import (
	"encoding/json"
	"errors"
	"io"
	"os"

	"github.com/iFurySt/nomi/apps/sync-server/internal/publishing"
	"github.com/iFurySt/nomi/apps/sync-server/internal/publishing/wechat"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Only enabled installations mount this file. The CLI never prints its contents.
func publishingService(db *pgxpool.Pool, path string) (*publishing.Service, error) {
	if path == "" {
		return nil, nil
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, errors.New("cannot read publishing configuration")
	}
	defer f.Close()
	var cfg struct{ WeChat *wechat.Config }
	d := json.NewDecoder(f)
	d.DisallowUnknownFields()
	if d.Decode(&cfg) != nil || d.Decode(&struct{}{}) != io.EOF {
		return nil, errors.New("invalid publishing configuration")
	}
	channels := map[string]publishing.Channel{}
	if cfg.WeChat != nil {
		channel, err := wechat.New(*cfg.WeChat)
		if err != nil {
			return nil, err
		}
		channels["wechat"] = channel
	}
	return publishing.New(db, channels), nil
}
