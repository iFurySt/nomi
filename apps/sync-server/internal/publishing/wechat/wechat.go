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

func (s *client) upload(ctx context.Context, image []byte) (string, int) {
	var buf bytes.Buffer
	form := multipart.NewWriter(&buf)
	part, err := form.CreateFormFile("media", "article."+strings.TrimPrefix(http.DetectContentType(image), "image/"))
	if err != nil {
		return "", 0
	}
	if _, err = part.Write(image); err != nil || form.Close() != nil {
		return "", 0
	}
	var receipt publishing.Receipt
	res := s.call(ctx, "media/uploadimg?access_token="+url.QueryEscape(s.token), form.FormDataContentType(), buf.Bytes(), &receipt)
	if !strings.HasPrefix(res.URL, "https://") && !strings.HasPrefix(res.URL, "http://") {
		return "", receipt.Code
	}
	return res.URL, 0
}

func (s *client) images(ctx context.Context, in publishing.Article, job *publishing.Receipt) (string, bool) {
	// Validate every original before the first upload. Only the coordinator
	// changes the receipt and HTML, regardless of completion order.
	total := 0
	for hash, image := range in.Images {
		total += len(image)
		if total > 20<<20 || digest(image) != hash || !strings.Contains(in.Content, `src="nomi-image:`+hash+`"`) {
			return "", false
		}
		switch http.DetectContentType(image) {
		case "image/png", "image/jpeg", "image/gif":
		default:
			return "", false
		}
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	type result struct {
		hash, url string
		code      int
	}
	queue := make(chan string, len(in.Images))
	for hash := range in.Images {
		queue <- hash
	}
	close(queue)
	out := make(chan result)
	var workers sync.WaitGroup
	for range min(4, len(in.Images)) {
		workers.Go(func() {
			for hash := range queue {
				if ctx.Err() != nil {
					return
				}
				link, code := s.upload(ctx, in.Images[hash])
				out <- result{hash, link, code}
			}
		})
	}
	go func() { workers.Wait(); close(out) }()
	content := in.Content
	for r := range out {
		if r.url == "" {
			if job.Code == 0 {
				job.Code = r.code
			}
			cancel()
			continue
		}
		content = strings.ReplaceAll(content, `src="nomi-image:`+r.hash+`"`, `src="`+html.EscapeString(r.url)+`"`)
	}
	return content, ctx.Err() == nil && !strings.Contains(content, `src="nomi-image:`)
}

func (s *client) send(ctx context.Context, in publishing.Article, job *publishing.Receipt, save func() error) {
	// Upload and token failures precede draft creation, so they can be retried.
	job.Status = "failed"
	s.mu.Lock()
	defer s.mu.Unlock()
	defer func() {
		// Invalidate only once all upload workers have stopped reading the token.
		switch job.Code {
		case 40001, 40014, 42001:
			s.token = ""
		}
		if errors.Is(ctx.Err(), context.DeadlineExceeded) && job.Status == "failed" && job.Code == 0 {
			job.Stage = "timeout"
		}
	}()
	job.Stage = "token"
	if ctx.Err() != nil || !s.ensureToken(ctx, job) {
		return
	}
	if job.RemoteID == "" {
		job.Stage = "images"
		content, ok := s.images(ctx, in, job)
		if !ok {
			return
		}
		body := map[string]any{"articles": []any{map[string]string{"title": in.Title, "content": content, "thumb_media_id": s.cfg.ThumbMediaID}}}
		job.Status = "unknown"
		job.Stage = "draft"
		created := s.post(ctx, "draft/add", body, job)
		if created.MediaID == "" {
			return
		}
		job.RemoteID = created.MediaID
		if save() != nil {
			return
		}
		if job.Action == "draft" {
			job.Stage = ""
			job.Status = "draft"
			// Only compare this draft, never enumerate or return other articles.
			var check publishing.Receipt
			got := s.post(ctx, "draft/get", map[string]string{"media_id": job.RemoteID}, &check)
			job.Checked = len(got.News) == 1 && got.News[0].Title == in.Title && got.News[0].Content != ""
			return
		}
	}
	job.Status = "unknown"
	job.Stage = "submit"
	result := s.post(ctx, "freepublish/submit", map[string]string{"media_id": job.RemoteID}, job)
	if result.PublishID != "" {
		job.Stage = ""
		job.Status = "submitted"
		job.RemoteID = result.PublishID
	}
}
