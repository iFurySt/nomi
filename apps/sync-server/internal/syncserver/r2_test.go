package syncserver

import (
	"bytes"
	"context"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"sort"
	"strings"
	"sync"
	"testing"
)

// Exercise the actual SDK, signing, preconditions and XML responses over loopback.
type testBucket struct {
	mu         sync.Mutex
	objects    map[string][]byte
	failDelete bool
}

func fakeR2(t *testing.T) (*R2Objects, *testBucket) {
	t.Helper()
	b := &testBucket{objects: make(map[string][]byte)}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b.mu.Lock()
		defer b.mu.Unlock()
		if !strings.HasPrefix(r.Header.Get("Authorization"), "AWS4-HMAC-SHA256 Credential=test/") ||
			!strings.HasPrefix(r.URL.Path, "/nomi-test") {
			t.Error("unexpected S3 signature or bucket")
			w.WriteHeader(403)
			return
		}
		key := strings.TrimPrefix(r.URL.Path, "/nomi-test/")
		q := r.URL.Query()
		switch {
		case r.Method == "GET" && q.Get("list-type") == "2":
			keys := []string{}
			for name := range b.objects {
				if strings.HasPrefix(name, q.Get("prefix")) {
					keys = append(keys, name)
				}
			}
			sort.Strings(keys)
			// Force pagination even for a tiny fixture.
			fmt.Fprintf(w, "<ListBucketResult><IsTruncated>%t</IsTruncated>", len(keys) > 1)
			if len(keys) > 0 {
				fmt.Fprintf(w, "<Contents><Key>%s</Key></Contents>", keys[0])
			}
			fmt.Fprint(w, "</ListBucketResult>")
		case r.Method == "POST" && q.Has("delete"):
			var del struct {
				Keys []string `xml:"Object>Key"`
			}
			if err := xml.NewDecoder(r.Body).Decode(&del); err != nil || len(del.Keys) == 0 {
				t.Error("invalid batch delete", err)
				w.WriteHeader(400)
				return
			}
			if b.failDelete {
				fmt.Fprint(w, "<DeleteResult><Error><Code>AccessDenied</Code></Error></DeleteResult>")
				return
			}
			for _, name := range del.Keys {
				delete(b.objects, name)
			}
			fmt.Fprint(w, "<DeleteResult/>")
		case r.Method == "PUT":
			if r.Header.Get("If-None-Match") != "*" {
				t.Error("missing immutable write condition")
			}
			data, err := io.ReadAll(r.Body)
			if err != nil || !strings.HasSuffix(key, "/"+digest(data)) {
				t.Error("upload body or digest mismatch", err)
				w.WriteHeader(400)
				return
			}
			if _, found := b.objects[key]; found {
				w.WriteHeader(412)
				fmt.Fprint(w, "<Error><Code>PreconditionFailed</Code></Error>")
				return
			}
			b.objects[key] = data
		case r.Method == "GET":
			data, ok := b.objects[key]
			if !ok {
				w.WriteHeader(404)
				fmt.Fprint(w, "<Error><Code>NoSuchKey</Code></Error>")
				return
			}
			_, _ = w.Write(data)
		default:
			t.Errorf("unexpected SDK method %s", r.Method)
			w.WriteHeader(400)
		}
	}))
	t.Cleanup(server.Close)
	return newR2Client(server.URL, "nomi-test", "test", "fixture"), b
}

func TestR2ConditionalWritesAndValidation(t *testing.T) {
	ctx := t.Context()
	r, b := fakeR2(t)
	data := []byte("a synthetic attachment")
	hash := digest(data)
	put := func() error {
		_, err := r.Put(ctx, "space.a", hash, bytes.NewReader(data))
		return err
	}
	t.Setenv("TMPDIR", t.TempDir())
	if err := r.RequireEmpty(ctx); err != nil {
		t.Fatal(err)
	}
	_, err := r.Put(ctx, "space.a", hash, bytes.NewBufferString("bad"))
	wantCode(t, err, "digest_mismatch")
	_, err = r.Put(ctx, "space.a", hash, &brokenReader{})
	if err == nil {
		t.Fatal("accepted an interrupted upload")
	}
	_, err = r.Put(ctx, "space.a", hash, bytes.NewReader(make([]byte, MaxObjectBytes+1)))
	wantCode(t, err, "object_too_large")
	if err = r.RequireEmpty(ctx); err != nil {
		t.Fatal("failed upload published an object")
	}
	canceled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err = r.Put(canceled, "space.a", hash, bytes.NewReader(data)); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	done := make(chan error, 2)
	for range 2 {
		go func() { done <- put() }()
	}
	for range 2 {
		if err = <-done; err != nil {
			t.Fatal(err)
		}
	}
	if _, err = r.Open(ctx, "space.b", hash); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("unexpected cross-space result", err)
	}
	if r.RequireEmpty(ctx) == nil {
		t.Fatal("nonempty bucket accepted")
	}
	b.mu.Lock()
	b.objects["space.a/"+hash] = []byte("corrupt")
	b.mu.Unlock()
	wantCode(t, put(), "object_corrupt")
	_, err = r.Open(ctx, "space.a", hash)
	wantCode(t, err, "object_corrupt")
	if files, err := os.ReadDir(os.TempDir()); err != nil || len(files) != 0 {
		t.Fatal("temporary files leaked", err)
	}
}

func TestR2PurgeAndRetry(t *testing.T) {
	ctx := t.Context()
	r, b := fakeR2(t)
	for _, space := range []string{"a", "a.other"} {
		for _, v := range []string{"one", "two"} {
			if _, err := r.Put(ctx, space, digest([]byte(v)), strings.NewReader(v)); err != nil {
				t.Fatal(err)
			}
		}
	}
	if r.PurgeSpace(ctx, "../a") == nil {
		t.Fatal("unsafe prefix accepted")
	}
	b.mu.Lock()
	b.failDelete = true
	b.mu.Unlock()
	if r.PurgeSpace(ctx, "a") == nil {
		t.Fatal("partial delete accepted")
	}
	b.mu.Lock()
	b.failDelete = false
	b.mu.Unlock()
	if err := r.PurgeSpace(ctx, "a"); err != nil {
		t.Fatal(err)
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if len(b.objects) != 2 {
		t.Fatalf("remaining objects: %d", len(b.objects))
	}
	for key := range b.objects {
		if !strings.HasPrefix(key, "a.other/") {
			t.Fatal("wrong prefix erased")
		}
	}
}

func TestR2BackupAndRestore(t *testing.T) {
	s := testStore(t)
	u, sp := fixture(t, s)
	seed(t, s, u, sp)
	ctx := t.Context()
	r, b := fakeR2(t)
	data := []byte("backup from disk")
	hash := digest(data)
	disk, err := NewDiskObjects(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer disk.Close()
	if _, err = disk.Put(ctx, sp.ID, hash, bytes.NewReader(data)); err != nil {
		t.Fatal(err)
	}
	if _, err = s.DB.Exec(ctx, "INSERT INTO sync_objects(space_id,sha256,bytes) VALUES($1,$2,$3)", sp.ID, hash, len(data)); err != nil {
		t.Fatal(err)
	}
	var archive bytes.Buffer
	if err = s.ExportObjects(ctx, disk, &archive); err != nil {
		t.Fatal(err)
	}
	if err = ImportObjects(ctx, r, bytes.NewReader(archive.Bytes())); err != nil {
		t.Fatal(err)
	}
	if err = ImportObjects(ctx, r, bytes.NewReader(archive.Bytes())); err == nil {
		t.Fatal("accepted populated target")
	}
	if report, err := s.Verify(ctx, r); err != nil || report.Objects != 1 {
		t.Fatal(report, err)
	}
	archive.Reset()
	if err = s.ExportObjects(ctx, r, &archive); err != nil {
		t.Fatal(err)
	}
	restored, err := NewDiskObjects(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer restored.Close()
	if err = ImportObjects(ctx, restored, &archive); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Verify(ctx, restored); err != nil {
		t.Fatal(err)
	}
	if err = s.DeleteAccount(ctx, u.ID); err != nil {
		t.Fatal(err)
	}
	b.mu.Lock()
	b.failDelete = true
	b.mu.Unlock()
	if s.PurgeErasedSpaces(ctx, r) == nil {
		t.Fatal("failed cleanup accepted")
	}
	b.mu.Lock()
	b.failDelete = false
	b.mu.Unlock()
	if err = s.PurgeErasedSpaces(ctx, r); err != nil {
		t.Fatal(err)
	}
	if err = r.RequireEmpty(ctx); err != nil {
		t.Fatal("erasure was not retried", err)
	}
}

func TestR2ProviderFailure(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		w.WriteHeader(http.StatusForbidden)
		fmt.Fprint(w, "<Error><Code>AccessDenied</Code><Message>private-details</Message></Error>")
	}))
	defer server.Close()
	r := newR2Client(server.URL, "nomi-test", "test", "fixture")
	ctx := t.Context()
	wantCode(t, r.RequireEmpty(ctx), "objects_unavailable")
	hash := digest([]byte("file"))
	_, err := r.Put(ctx, "space", hash, strings.NewReader("file"))
	wantCode(t, err, "objects_unavailable")
	_, err = r.Open(ctx, "space", hash)
	wantCode(t, err, "objects_unavailable")
	if strings.Contains(err.Error(), "private-details") {
		t.Fatal("provider response was exposed")
	}
}

// Opt-in only. Never use the configured production bucket for integration tests.
func TestR2LiveDev(t *testing.T) {
	if os.Getenv("NOMI_SYNC_TEST_R2") != "nomi-assets-dev" {
		t.Skip("requires explicit opt-in and dedicated dev credentials")
	}
	if os.Getenv("NOMI_SYNC_R2_BUCKET") != "nomi-assets-dev" {
		t.Fatal("live test only supports nomi-assets-dev")
	}
	ctx := t.Context()
	r, err := NewR2Objects(ctx, os.Getenv("NOMI_SYNC_R2_ACCOUNT_ID"), "nomi-assets-dev",
		os.Getenv("NOMI_SYNC_R2_ACCESS_KEY_ID"), os.Getenv("NOMI_SYNC_R2_SECRET_ACCESS_KEY"))
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	space := randomID("dev")
	defer func() {
		if err := r.PurgeSpace(ctx, space); err != nil {
			t.Error("failed to clean up synthetic objects", err)
		}
	}()
	data := []byte("Nomi R2 synthetic data")
	hash := digest(data)
	for range 2 {
		if _, err := r.Put(ctx, space, hash, bytes.NewReader(data)); err != nil {
			t.Fatal(err)
		}
	}
	f, err := r.Open(ctx, space, hash)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	got, err := io.ReadAll(f)
	if err != nil || !bytes.Equal(got, data) {
		t.Fatal("live object mismatch", err)
	}
}
