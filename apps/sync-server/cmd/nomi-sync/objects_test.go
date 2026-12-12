package main

import "testing"

func TestObjectBackendSelection(t *testing.T) {
	t.Setenv("NOMI_SYNC_OBJECT_DIR", t.TempDir())
	t.Setenv("NOMI_SYNC_OBJECT_BACKEND", "")
	disk, err := objectStore(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer disk.Close()
	t.Setenv("NOMI_SYNC_R2_ACCOUNT_ID", "")
	for _, mode := range []string{"invalid", "r2"} {
		t.Setenv("NOMI_SYNC_OBJECT_BACKEND", mode)
		if _, err := objectStore(t.Context()); err == nil {
			t.Fatalf("invalid %s configuration fell back to disk", mode)
		}
	}
}
