package wechat

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/iFurySt/nomi/apps/sync-server/internal/publishing"
)

func TestWeChatDraftAndSubmit(t *testing.T) {
	var drafts, tokens, uploads, submits int
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "" {
			t.Error("forwarded Nomi bearer")
		}
		switch r.URL.Path {
		case "/token":
			tokens++
			io.WriteString(w, `{"access_token":"internal","expires_in":7200}`)
		case "/media/uploadimg":
			uploads++
			io.WriteString(w, `{"url":"https://example.org/a"}`)
		case "/draft/add":
			drafts++
			raw, _ := io.ReadAll(r.Body)
			if !bytes.Contains(raw, []byte("https://example.org/a")) || !bytes.Contains(raw, []byte("cover")) {
				t.Error("missing image")
			}
			io.WriteString(w, `{"media_id":"media"}`)
		case "/draft/get":
			io.WriteString(w, `{"news_item":[{"title":"title","content":"body"}]}`)
		case "/freepublish/submit":
			submits++
			if submits == 1 {
				io.WriteString(w, `{"errcode":40007,"errmsg":"private"}`)
			} else {
				io.WriteString(w, `{"publish_id":"published"}`)
			}
		default:
			t.Error("unexpected call")
			w.WriteHeader(400)
		}
	}))
	defer upstream.Close()

	s := client{cfg: Config{AppID: "wx", Secret: "secret", ThumbMediaID: "cover"}, api: upstream.URL + "/", client: upstream.Client()}
	picture := []byte("GIF89a0000")
	hash := digest(picture)
	in := publishing.Article{Title: "title", Content: `<img src="nomi-image:` + hash + `">`, Images: map[string][]byte{hash: picture}}
	job := publishing.Receipt{Action: "draft"}
	checkpoint := func() error {
		if job.RemoteID != "media" || job.Status != "unknown" {
			t.Fatal("draft not checkpointed")
		}
		return nil
	}
	s.send(t.Context(), in, &job, checkpoint)
	if !job.Checked || job.Status != "draft" || drafts != 1 || submits != 0 {
		t.Fatal(job)
	}
	job = publishing.Receipt{Action: "publish"}
	s.send(t.Context(), in, &job, checkpoint)
	if job.Status != "failed" || job.Code != 40007 || job.RemoteID != "media" {
		t.Fatal(job)
	}
	s.token = ""
	job = publishing.Receipt{Action: "publish", RemoteID: job.RemoteID}
	s.send(t.Context(), in, &job, checkpoint)
	if job.Status != "submitted" || uploads != 2 || drafts != 2 || submits != 2 || tokens != 2 {
		t.Fatal(job)
	}
	in.Images[hash] = []byte("corrupt")
	job = publishing.Receipt{Action: "draft"}
	s.send(t.Context(), in, &job, checkpoint)
	if job.Status != "failed" || drafts != 2 || uploads != 2 {
		t.Fatal("corrupt image delivered")
	}
}

func TestLargeArticle(t *testing.T) {
	var running, peak, uploads, drafts atomic.Int32
	var reject atomic.Bool
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/media/uploadimg":
			n := running.Add(1)
			defer running.Add(-1)
			for previous := peak.Load(); n > previous && !peak.CompareAndSwap(previous, n); previous = peak.Load() {
			}
			uploads.Add(1)
			if reject.Load() {
				io.WriteString(w, `{"errcode":42001}`)
				return
			}
			file, _, err := r.FormFile("media")
			if err != nil {
				t.Error(err)
				return
			}
			defer file.Close()
			raw, _ := io.ReadAll(file)
			time.Sleep(5 * time.Millisecond)
			fmt.Fprintf(w, `{"url":"https://example.org/%s"}`, raw[6:])
		case "/draft/add":
			drafts.Add(1)
			raw, _ := io.ReadAll(r.Body)
			body := string(raw)
			for i := range 52 {
				_, rest, ok := strings.Cut(body, fmt.Sprintf("https://example.org/%02d", i))
				if !ok {
					t.Error("wrong image order")
					break
				}
				body = rest
			}
			io.WriteString(w, `{"media_id":"test"}`)
		case "/draft/get":
			io.WriteString(w, `{"news_item":[{"title":"test","content":"body"}]}`)
		default:
			t.Error("unexpected call")
		}
	}))
	defer upstream.Close()
	s := client{api: upstream.URL + "/", client: upstream.Client(), token: "local", until: time.Now().Add(time.Minute)}
	in := publishing.Article{Title: "test", Images: map[string][]byte{}}
	for i := range 52 {
		img := fmt.Appendf(nil, "GIF89a%02d", i)
		hash := digest(img)
		in.Images[hash] = img
		in.Content += `<img src="nomi-image:` + hash + `">`
	}
	deliver := func(ctx context.Context) publishing.Receipt {
		job := publishing.Receipt{Action: "draft"}
		s.send(ctx, in, &job, func() error { return nil })
		return job
	}
	job := deliver(t.Context())
	if !job.Checked || job.Status != "draft" || job.Stage != "" || peak.Load() < 2 || peak.Load() > 4 || uploads.Load() != 52 || drafts.Load() != 1 {
		t.Fatal(job, peak.Load(), uploads.Load(), drafts.Load())
	}
	ctx, cancel := context.WithTimeout(t.Context(), 0)
	defer cancel()
	if job = deliver(ctx); job.Status != "failed" || job.Stage != "timeout" {
		t.Fatal(job)
	}
	reject.Store(true)
	if job = deliver(t.Context()); job.Status != "failed" || job.Code != 42001 || job.Stage != "images" || drafts.Load() != 1 || s.token != "" {
		t.Fatal(job)
	}
}
