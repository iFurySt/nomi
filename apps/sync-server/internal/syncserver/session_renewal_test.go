package syncserver

import (
	"context"
	"net/http/httptest"
	"sync"
	"testing"
	"time"
)

func sessionExpiry(t *testing.T, s *Store, id string) time.Time {
	t.Helper()
	var expiry time.Time
	if err := s.DB.QueryRow(context.Background(), `SELECT expires_at FROM sync_sessions WHERE id=$1`, id).Scan(&expiry); err != nil {
		t.Fatal(err)
	}
	return expiry
}

// Use the idle pull made by both macOS and iOS, with a real token from each
// platform's sign-in flow. No edit, explicit refresh or token swap is needed.
func assertRenewalOnPull(t *testing.T, s *Store, space Space, identity Identity, token string) {
	t.Helper()
	ctx := context.Background()
	handler := (&Server{Store: s}).Handler()
	pull := func(want int) {
		t.Helper()
		r := httptest.NewRequest("GET", "/api/v1/spaces/"+space.ID+"/changes?after=0&limit=50", nil)
		r.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("pull: got %d, want %d", w.Code, want)
		}
	}
	// The same session can roll forward repeatedly beyond its original lifetime.
	for range 2 {
		var expected time.Time
		err := s.DB.QueryRow(ctx, `UPDATE sync_sessions SET created_at=now()-interval '90 days',
			expires_at=now()+interval '5 minutes' WHERE id=$1 RETURNING now()+interval '720 hours'`, identity.SessionID).Scan(&expected)
		if err != nil {
			t.Fatal(err)
		}
		pull(200)
		renewed := sessionExpiry(t, s, identity.SessionID)
		if renewed.Before(expected) || renewed.After(expected.Add(time.Minute)) {
			t.Fatalf("unexpected renewal deadline: %v", renewed)
		}
		pull(200)
		if !sessionExpiry(t, s, identity.SessionID).Equal(renewed) {
			t.Fatal("idle poll extended a fresh session")
		}
	}
	if _, err := s.DB.Exec(ctx, `UPDATE sync_sessions SET expires_at=now() WHERE id=$1`, identity.SessionID); err != nil {
		t.Fatal(err)
	}
	expired := sessionExpiry(t, s, identity.SessionID)
	pull(401)
	if !sessionExpiry(t, s, identity.SessionID).Equal(expired) {
		t.Fatal("expired session was renewed")
	}
}

func TestConcurrentSessionRenewalIsDeviceScoped(t *testing.T) {
	s := testStore(t)
	user, _ := fixture(t, s)
	ctx := context.Background()
	active, err := s.Login(ctx, Login{Email: user.Email, Password: "a-long-test-password", DeviceID: "device.active"})
	if err != nil {
		t.Fatal(err)
	}
	idle, err := s.issueSession(ctx, user, "device.idle", "Idle")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.DB.Exec(ctx, `UPDATE sync_sessions SET expires_at=now()+interval '696 hours' WHERE user_id=$1`, user.ID); err != nil {
		t.Fatal(err)
	}
	before := sessionExpiry(t, s, idle.SessionID)
	var wg sync.WaitGroup
	for range 12 {
		wg.Go(func() {
			got, err := s.Authenticate(ctx, active.Token)
			if err != nil || got != active.Identity {
				t.Errorf("concurrent authentication failed: %v", err)
			}
		})
	}
	wg.Wait()
	if sessionExpiry(t, s, active.SessionID).Before(before.Add(24 * time.Hour)) {
		t.Fatal("session was not renewed after one day")
	}
	if !sessionExpiry(t, s, idle.SessionID).Equal(before) {
		t.Fatal("a different device's session was renewed")
	}
	if err := s.Revoke(ctx, user.ID, active.SessionID); err != nil {
		t.Fatal(err)
	}
	_, err = s.Authenticate(ctx, active.Token)
	wantCode(t, err, "unauthorized")
}
