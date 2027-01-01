package wechat

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"html"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/iFurySt/nomi/apps/sync-server/internal/publishing"
)

type Config struct{ Owner, AppID, Secret, ThumbMediaID string }

type client struct {
	cfg    Config
	api    string
	client *http.Client
	mu     sync.Mutex
	token  string
	until  time.Time
}

func New(c Config) (publishing.Channel, error) {
	if c.Owner == "" || c.AppID == "" || c.Secret == "" || c.ThumbMediaID == "" {
		return publishing.Channel{}, errors.New("incomplete WeChat publishing configuration")
	}
	s := &client{cfg: c, api: "https://api.weixin.qq.com/cgi-bin/", client: &http.Client{Timeout: 20 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	return publishing.Channel{Owner: c.Owner, Destination: c.AppID, Actions: []string{"draft", "publish"}, Deliver: s.send}, nil
}

func digest(b []byte) string { sum := sha256.Sum256(b); return hex.EncodeToString(sum[:]) }

type response struct {
	Code      int                               `json:"errcode"`
	Token     string                            `json:"access_token"`
	Seconds   int                               `json:"expires_in"`
	URL       string                            `json:"url"`
	MediaID   string                            `json:"media_id"`
	PublishID string                            `json:"publish_id"`
	News      []struct{ Title, Content string } `json:"news_item"`
}

func (s *client) call(ctx context.Context, path, kind string, data []byte, job *publishing.Receipt) response {
	method := "POST"
	if kind == "" {
		method = "GET"
	}
	req, err := http.NewRequestWithContext(ctx, method, s.api+path, bytes.NewReader(data))
	if err != nil {
		return response{}
	}
	if kind != "" {
		req.Header.Set("Content-Type", kind)
	}
	res, err := s.client.Do(req)
	if err != nil {
		return response{}
	}
	defer res.Body.Close()
	var result response
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 12<<20)).Decode(&result) != nil {
		return response{}
	}
	if result.Code != 0 {
		job.Code = result.Code
		job.Status = "failed"
		switch result.Code {
		case 40001, 40014, 42001:
			s.token = ""
		}
		return response{}
	}
	return result
}

func (s *client) ensureToken(ctx context.Context, job *publishing.Receipt) bool {
	if s.token != "" && time.Now().Before(s.until) {
		return true
	}
	q := url.Values{"grant_type": {"client_credential"}, "appid": {s.cfg.AppID}, "secret": {s.cfg.Secret}}
	res := s.call(ctx, "token?"+q.Encode(), "", nil, job)
	s.token = res.Token
	s.until = time.Now().Add(time.Duration(res.Seconds-120) * time.Second)
	return s.token != ""
}

func (s *client) post(ctx context.Context, path string, body any, job *publishing.Receipt) response {
	data, err := json.Marshal(body)
	if err != nil {
		return response{}
	}
	return s.call(ctx, path+"?access_token="+url.QueryEscape(s.token), "application/json", data, job)
}

func (s *client) images(ctx context.Context, in publishing.Article, job *publishing.Receipt) (string, bool) {
	content := in.Content
	total := 0
	for hash, image := range in.Images {
		total += len(image)
		marker := "nomi-image:" + hash
		if total > 20<<20 || digest(image) != hash || !strings.Contains(content, `src="`+marker+`"`) {
			return "", false
		}
		kind := http.DetectContentType(image)
		if kind != "image/png" && kind != "image/jpeg" && kind != "image/gif" {
			return "", false
		}
		var buf bytes.Buffer
		form := multipart.NewWriter(&buf)
		part, err := form.CreateFormFile("media", "article."+strings.TrimPrefix(kind, "image/"))
		if err != nil {
			return "", false
		}
		if _, err = part.Write(image); err != nil {
			return "", false
		}
		if form.Close() != nil {
			return "", false
		}
		res := s.call(ctx, "media/uploadimg?access_token="+url.QueryEscape(s.token), form.FormDataContentType(), buf.Bytes(), job)
		if !strings.HasPrefix(res.URL, "https://") && !strings.HasPrefix(res.URL, "http://") {
			return "", false
		}
		content = strings.ReplaceAll(content, `src="`+marker+`"`, `src="`+html.EscapeString(res.URL)+`"`)
	}
	return content, !strings.Contains(content, `src="nomi-image:`)
}

func (s *client) send(ctx context.Context, in publishing.Article, job *publishing.Receipt, save func() error) {
	// Upload and token failures precede draft creation, so they can be retried.
	job.Status = "failed"
	s.mu.Lock()
	defer s.mu.Unlock()
	if ctx.Err() != nil || !s.ensureToken(ctx, job) {
		return
	}
	if job.RemoteID == "" {
		content, ok := s.images(ctx, in, job)
		if !ok {
			return
		}
		body := map[string]any{"articles": []any{map[string]string{"title": in.Title, "content": content, "thumb_media_id": s.cfg.ThumbMediaID}}}
		job.Status = "unknown"
		created := s.post(ctx, "draft/add", body, job)
		if created.MediaID == "" {
			return
		}
		job.RemoteID = created.MediaID
		if save() != nil {
			return
		}
		if job.Action == "draft" {
			job.Status = "draft"
			// Only compare this draft, never enumerate or return other articles.
			var check publishing.Receipt
			got := s.post(ctx, "draft/get", map[string]string{"media_id": job.RemoteID}, &check)
			job.Checked = len(got.News) == 1 && got.News[0].Title == in.Title && got.News[0].Content != ""
			return
		}
	}
	job.Status = "unknown"
	result := s.post(ctx, "freepublish/submit", map[string]string{"media_id": job.RemoteID}, job)
	if result.PublishID != "" {
		job.Status = "submitted"
		job.RemoteID = result.PublishID
	}
}
