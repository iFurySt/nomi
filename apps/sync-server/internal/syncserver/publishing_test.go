package syncserver

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/iFurySt/nomi/apps/sync-server/internal/publishing"
)

func TestPublishing(t *testing.T) {
	s := testStore(t)
	owner, _ := fixture(t, s)
	other, err := s.Provision(t.Context(), "other@example.invalid", "another-test-password")
	if err != nil {
		t.Fatal(err)
	}
	login := func(email, pw string) string {
		session, err := s.Login(t.Context(), Login{Email: email, Password: pw, DeviceID: "device.publish"})
		if err != nil {
			t.Fatal(err)
		}
		return session.Token
	}
	token := login(owner.Email, "a-long-test-password")
	outsider := login(other.Email, "another-test-password")
	var calls atomic.Int32
	first := make(chan struct{})
	resume := make(chan struct{})
	channel := publishing.Channel{Owner: owner.ID, Destination: "wx", Actions: []string{"draft"}, Deliver: func(ctx context.Context, article publishing.Article, job *publishing.Receipt, save func() error) {
		if article.Title != "private-title" {
			t.Error("missing article")
		}
		switch calls.Add(1) {
		case 1:
			close(first)
			<-resume
			job.RemoteID = "checkpoint"
			if err := save(); err != nil {
				t.Error(err)
			}
			job.Status = "failed"
			job.Code = 40164
		case 2:
			if job.RemoteID != "checkpoint" {
				t.Error("lost checkpoint")
			}
			job.Status = "draft"
		default:
			t.Error("unexpected delivery")
		}
	}}
	newServer := func() *Server {
		return &Server{Store: s, Publishing: publishing.New(s.DB, map[string]publishing.Channel{"wechat": channel})}
	}
	server := newServer()
	for auth, want := range map[string]string{token: `{"wechat":{"destination":"wx","actions":["draft"]}}`, outsider: "{}"} {
		req := httptest.NewRequest("GET", "/v1/publishing/channels", nil)
		req.Header.Set("Authorization", "Bearer "+auth)
		w := httptest.NewRecorder()
		server.Handler().ServeHTTP(w, req)
		if strings.TrimSpace(w.Body.String()) != want {
			t.Fatal("unexpected channel discovery", w.Body.String())
		}
	}
	in := map[string]string{"appId": "wx", "note": strings.Repeat("a", 64), "op": "send", "id": "00000000-1111-4222-8333-444444444444", "action": "draft", "title": "private-title", "content": "private-body", "version": strings.Repeat("b", 64)}
	call := func(h *Server, auth, name string, want int) string {
		b, _ := json.Marshal(in)
		req := httptest.NewRequest("POST", "/api/v1/publishing/"+name, bytes.NewReader(b))
		if auth != "" {
			req.Header.Set("Authorization", "Bearer "+auth)
		}
		w := httptest.NewRecorder()
		h.Handler().ServeHTTP(w, req)
		if w.Code != want {
			t.Errorf("want %d got %d", want, w.Code)
		}
		return w.Body.String()
	}
	call(server, "", "wechat", 401)
	call(server, outsider, "wechat", 403)
	call(server, token, "other", 404)
	in["appId"] = "another"
	call(server, token, "wechat", 400)
	in["appId"] = "wx"
	in["action"] = "push"
	call(server, token, "wechat", 400)
	in["action"] = "draft"
	done := make(chan string, 1)
	go func() { done <- call(server, token, "wechat", 200) }()
	select {
	case <-first:
	case <-done:
		t.Fatal("request did not reach adapter")
	}
	if pending := call(newServer(), token, "wechat", 200); !strings.Contains(pending, `"unknown"`) || !strings.Contains(pending, `"pendingUntil"`) {
		t.Error("missing in-flight state")
	}
	close(resume)
	result := <-done
	if strings.Contains(result, "pendingUntil") || !strings.Contains(result, `"failed"`) || call(newServer(), token, "wechat", 200) != result {
		t.Fatal(result)
	}
	previous := in["id"]
	in["id"] = "10000000-1111-4222-8333-444444444444"
	call(server, token, "wechat", 409)
	in["retryOf"] = previous
	if !strings.Contains(call(newServer(), token, "wechat", 200), `"status":"draft"`) {
		t.Fatal("retry failed")
	}
	in["id"] = "20000000-1111-4222-8333-444444444444"
	call(server, token, "wechat", 409)
	in = map[string]string{"op": "history", "note": in["note"], "destination": "wx"}
	got := call(newServer(), token, "wechat", 200)
	if strings.Count(got, `"status"`) != 2 || strings.Contains(got, "private") || calls.Load() != 2 {
		t.Fatal(got)
	}
	in["note"] = strings.Repeat("d", 64)
	if call(server, token, "wechat", 200) != "[]\n" {
		t.Error("note leak")
	}

	if err := s.DeleteAccount(t.Context(), owner.ID); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := s.DB.QueryRow(t.Context(), "SELECT count(*) FROM publishing_attempts").Scan(&count); err != nil || count != 0 {
		t.Fatal("retained attempts after deletion")
	}
}
