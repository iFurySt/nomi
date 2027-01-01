package wechat

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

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
