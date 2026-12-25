package syncserver

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestDiagnostics(t *testing.T) {
	ctx := context.Background()
	s := testStore(t)
	user, _ := fixture(t, s)
	login, err := s.Login(ctx, Login{Email: user.Email, Password: "a-long-test-password", DeviceID: "test.mac"})
	if err != nil {
		t.Fatal(err)
	}
	h := (&Server{Store: s}).Handler()
	const body = `{"schema":1,"at":1,"platform":"darwin","phase":"conflict","version":"1.2.3","events":[{"at":1,"event":"review"}],"items":[{"kind":"note","reason":"no-base","localState":"default-title","remoteState":"present"}]}`
	call := func(method, token, raw string, want int) string {
		t.Helper()
		r := httptest.NewRequest(method, "/api/v1/diagnostics", strings.NewReader(raw))
		if token != "" {
			r.Header.Set("Authorization", "Bearer "+token)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("want %d got %d %s", want, w.Code, w.Body.String())
		}
		var result struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result.ID
	}
	call("POST", "", body, 401)
	call("GET", login.Token, "", 404)
	call("POST", login.Token, strings.Replace(body, `"event":"review"`, `"event":"review","title":"private"`, 1), 400)
	call("POST", login.Token, strings.Replace(body, "review", "private", 1), 400)
	call("POST", login.Token, body+strings.Repeat(" ", 65536), 400)
	id := call("POST", login.Token, body, 201)
	if !diagnosticID.MatchString(id) {
		t.Fatal("invalid ID")
	}
	data, err := s.Diagnostic(ctx, id)
	if err != nil || strings.Contains(string(data), user.ID) || !strings.Contains(string(data), "no-base") {
		t.Fatal("invalid report", err)
	}
	if _, err = s.DB.Exec(ctx, "UPDATE sync_diagnostics SET created_at=now()-interval '15 days' WHERE id=$1", id); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Diagnostic(ctx, id); err == nil {
		t.Fatal("expired report returned")
	}
	for _, apply := range []bool{false, true} {
		m, err := s.Maintain(ctx, time.Now(), apply)
		if err != nil || m.Diagnostics != 1 {
			t.Fatal("cleanup candidate", err, m.Diagnostics)
		}
	}
	m, err := s.Maintain(ctx, time.Now(), false)
	if err != nil || m.Diagnostics != 0 {
		t.Fatal("not cleaned")
	}
	id = call("POST", login.Token, body, 201)
	call("POST", login.Token, body, 429)
	if err = s.DeleteAccount(ctx, user.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Diagnostic(ctx, id); err == nil {
		t.Fatal("report retained after deletion")
	}
}
