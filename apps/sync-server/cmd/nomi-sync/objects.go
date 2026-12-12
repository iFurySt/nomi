package main

import (
	"context"
	"errors"
	"os"

	"github.com/iFurySt/nomi/apps/sync-server/internal/syncserver"
)

// The HTTP server and all backup/restore commands must select the same store.
func objectStore(ctx context.Context) (syncserver.ObjectStore, error) {
	switch os.Getenv("NOMI_SYNC_OBJECT_BACKEND") {
	case "", "disk":
		dir := os.Getenv("NOMI_SYNC_OBJECT_DIR")
		if dir == "" {
			return nil, errors.New("NOMI_SYNC_OBJECT_DIR required for disk storage")
		}
		return syncserver.NewDiskObjects(dir)
	case "r2":
		return syncserver.NewR2Objects(ctx, os.Getenv("NOMI_SYNC_R2_ACCOUNT_ID"),
			os.Getenv("NOMI_SYNC_R2_BUCKET"), os.Getenv("NOMI_SYNC_R2_ACCESS_KEY_ID"),
			os.Getenv("NOMI_SYNC_R2_SECRET_ACCESS_KEY"))
	default:
		return nil, errors.New("NOMI_SYNC_OBJECT_BACKEND must be disk or r2")
	}
}
