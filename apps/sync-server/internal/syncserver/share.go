package syncserver

import (
	"context"
	"crypto/rand"
	"embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io/fs"
	"mime"
	"net/http"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

type shareState struct {
	Token string `json:"token"`
	Full  bool   `json:"full"`
}

func (s *Server) manageShare(w http.ResponseWriter, r *http.Request, user, space, note string) {
	var cursor int64
	var full bool
	switch r.Method {
	case "GET", "DELETE":
	case "PUT":
		var in struct {
			Cursor int64 `json:"cursor"`
			Full   bool  `json:"full"`
		}
		if !decodeLimited(w, r, &in, 256) {
			return
		}
		cursor, full = in.Cursor, in.Full
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	result, err := s.Store.noteShare(r.Context(), user, space, note, r.Method, cursor, full)
	reply(w, result, err)
}

// Serialize with sync commits. A stale client must never publish an unseen version.
func (s *Store) noteShare(ctx context.Context, user, space, note, method string, cursor int64, full bool) (shareState, error) {
	var state shareState
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return state, err
	}
	defer tx.Rollback(ctx)
	seq, _, err := owned(ctx, tx, user, space, method != "GET")
	if err != nil {
		return state, err
	}
	switch method {
	case "DELETE":
		_, err = tx.Exec(ctx, "DELETE FROM sync_note_shares WHERE space_id=$1 AND note_id=$2", space, note)
	case "PUT":
		if cursor != seq || cursor <= 0 {
			return state, problem(409, "sync_required", "Sync before sharing")
		}
		var randBytes [16]byte
		rand.Read(randBytes[:])
		_, err = tx.Exec(ctx, `INSERT INTO sync_note_shares(space_id,note_id,token,full_content)
   SELECT space_id,id,$3,$4 FROM sync_entities WHERE space_id=$1 AND kind='note' AND id=$2 AND NOT deleted
   ON CONFLICT(space_id,note_id) DO NOTHING`, space, note, base64.RawURLEncoding.EncodeToString(randBytes[:]), full)
	}
	if err != nil {
		return state, err
	}
	if method != "DELETE" {
		err = tx.QueryRow(ctx, "SELECT token,full_content FROM sync_note_shares WHERE space_id=$1 AND note_id=$2", space, note).Scan(&state.Token, &state.Full)
		if errors.Is(err, pgx.ErrNoRows) {
			if method == "PUT" {
				return state, problem(409, "sync_required", "Sync before sharing")
			}
		} else if err != nil {
			return state, err
		}
	}
	return state, tx.Commit(ctx)
}

//go:embed reader-logo.png
var readerLogo []byte

//go:embed reader.html
var readerHTML []byte

//go:embed reader
var readerFiles embed.FS

var shareToken = regexp.MustCompile(`^(?:[A-Za-z0-9_-]{22}|share\.[a-f0-9]{48})$`)

func (s *Server) shareRoutes(mux *http.ServeMux) {
	// Limit concurrent decodes independently of the private sync endpoints.
	images := make(chan struct{}, 2)
	pages := make(chan struct{}, 4)
	serve := func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' blob:; media-src blob:; font-src 'self' data:; worker-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'")
		h.Set("X-Robots-Tag", "noindex, nofollow, noarchive")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cross-Origin-Resource-Policy", "same-origin")
		path := r.PathValue("path")
		switch path {
		case "":
			h.Set("Content-Type", "text/html; charset=utf-8")
			w.Write(readerHTML)
			return
		case "logo.png":
			h.Set("Content-Type", "image/png")
			w.Write(readerLogo)
			return
		}
		if fs.ValidPath(path) && (path == "reader.js" || strings.HasPrefix(path, "dist/") || strings.HasPrefix(path, "pdfjs/")) {
			name := path
			if strings.HasPrefix(name, "pdfjs/") {
				name = "dist/" + name
			}
			data, err := readerFiles.ReadFile("reader/" + name)
			if err != nil {
				http.NotFound(w, r)
				return
			}
			typ := mime.TypeByExtension(filepath.Ext(name))
			if strings.HasSuffix(name, ".mjs") || strings.HasSuffix(name, ".js") {
				typ = "text/javascript; charset=utf-8"
			}
			if typ == "" {
				typ = "application/octet-stream"
			}
			h.Set("Content-Type", typ)
			w.Write(data)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/s/") {
			http.NotFound(w, r)
			return
		}
		token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Share ")
		imageKey, isImage := strings.CutPrefix(path, "image/")
		fileKey, isFile := strings.CutPrefix(path, "file/")
		if !ok || !shareToken.MatchString(token) || (path != "content" && !(isFile && validHash.MatchString(fileKey)) && !(isImage && validHash.MatchString(imageKey))) {
			http.NotFound(w, r)
			return
		}
		slots := pages
		if isImage || isFile {
			slots = images
		}
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		case <-r.Context().Done():
			return
		case <-time.After(5 * time.Second):
			h.Set("Retry-After", "5")
			writeError(w, problem(503, "busy", "Retry later"))
			return
		}
		page, err := s.Store.sharedNote(r.Context(), token, isImage || isFile)
		if err == nil && isImage {
			if err := s.sharedImage(w, r, page, imageKey); err != nil {
				writeError(w, err)
			}
			return
		}
		if err == nil && isFile {
			err = s.sharedFile(w, r, page, fileKey)
			if err == nil {
				return
			}
		}
		reply(w, page, err)
	}
	mux.HandleFunc("GET /s/{path...}", serve)
	mux.HandleFunc("GET /share/{path...}", serve)
}

type readerBlock struct {
	Type    string      `json:"type,omitempty"`
	Source  string      `json:"source,omitempty"`
	Program any         `json:"program,omitempty"`
	Scene   any         `json:"scene,omitempty"`
	Preview any         `json:"preview,omitempty"`
	File    *publicFile `json:"file,omitempty"`
	Width   float64     `json:"width,omitempty"`
	Align   string      `json:"align,omitempty"`
	HTML    string      `json:"html,omitempty"`
	Image   string      `json:"image,omitempty"`
	Caption string      `json:"caption,omitempty"`
}
type readerPage struct {
	space  string
	files  map[string]string
	images map[string]string
	Title  string        `json:"title"`
	Blocks []readerBlock `json:"blocks"`
}

var missingShare = problem(404, "unavailable", "Link unavailable")

// Always traverse the current order, including on image requests. The browser
// never receives a space ID, a block ID, a content digest or an object URL.
const shareFrom = `
 FROM sync_note_shares s
 JOIN sync_entities n ON n.space_id=s.space_id AND n.kind='note' AND n.id=s.note_id AND NOT n.deleted
 JOIN sync_entities o ON o.space_id=s.space_id AND o.kind='order' AND o.id=s.note_id AND NOT o.deleted
 LEFT JOIN LATERAL jsonb_array_elements_text(o.data->'blocks') WITH ORDINALITY AS pos(id,idx) ON true
 LEFT JOIN sync_entities b ON b.space_id=s.space_id AND b.kind='block' AND b.id=pos.id AND NOT b.deleted
 LEFT JOIN sync_entities a ON b.data->>'type'='image' AND NOT (b.data ? 'imageCrop')
    AND a.space_id=s.space_id AND a.kind='asset' AND a.id=b.data->>'asset' AND NOT a.deleted
    AND a.data->>'mime' IN ('image/png','image/jpeg','image/gif','image/webp')
 LEFT JOIN sync_entities f ON s.full_content AND b.data->>'type'='file' AND NOT (b.data ? 'imageCrop')
    AND f.space_id=s.space_id AND f.kind='asset' AND f.id=b.data->>'asset' AND NOT f.deleted
 WHERE s.token=$1`

func (s *Store) sharedNote(ctx context.Context, token string, assetsOnly bool) (readerPage, error) {
	page := readerPage{Blocks: []readerBlock{}, files: make(map[string]string), images: make(map[string]string)}
	rows, err := s.DB.Query(ctx, `SELECT CASE WHEN pos.idx IS NULL OR pos.idx=1 THEN COALESCE(n.data->>'title','') ELSE '' END,
  CASE WHEN b.data->>'type'='markdown' AND NOT (b.data ?| array['collection','records']) THEN b.source END,
  a.data->>'sha256', CASE WHEN a.id IS NOT NULL THEN COALESCE(b.data->>'caption','') ELSE '' END,
  s.space_id,s.full_content, CASE WHEN s.full_content THEN b.data END, CASE WHEN s.full_content THEN CASE b.data->>'type'
  WHEN 'file' THEN f.data WHEN 'image' THEN a.data
  WHEN 'canvas' THEN (SELECT jsonb_object_agg(c.id,c.data)
    FROM sync_entities c JOIN jsonb_array_elements(CASE WHEN jsonb_typeof(b.data->'scene'->'assets')='array' THEN b.data->'scene'->'assets' ELSE '[]'::jsonb END) ref
    ON c.id=ref->>'id' AND c.data->>'sha256'=ref->>'sha256'
    WHERE c.space_id=s.space_id AND c.kind='asset' AND NOT c.deleted)
  END END`+shareFrom+`
  AND (NOT $2 OR b.data->>'type' IN ('image','file','canvas')) ORDER BY pos.idx`, token, assetsOnly)
	if err != nil {
		return page, err
	}
	defer rows.Close()
	found := false
	for rows.Next() {
		var title, caption string
		var source, hash *string
		var full bool
		var data, asset json.RawMessage
		if err = rows.Scan(&title, &source, &hash, &caption, &page.space, &full, &data, &asset); err != nil {
			return page, err
		}
		if !found {
			page.Title = title
			found = true
		}
		if full {
			var b, meta map[string]any
			if json.Unmarshal(data, &b) != nil {
				continue
			}
			if source != nil {
				b["source"] = *source
			}
			if len(asset) > 0 {
				if json.Unmarshal(asset, &meta) != nil {
					continue
				}
			}
			if block := page.project(token, b, meta, true); block != nil {
				page.Blocks = append(page.Blocks, *block)
			}
		} else if source != nil {
			rendered, err := readerMarkdown(*source)
			if err != nil {
				return page, err
			}
			if rendered != "" {
				page.Blocks = append(page.Blocks, readerBlock{HTML: rendered})
			}
		} else if hash != nil {
			page.images[digest([]byte(token+*hash))] = *hash
			page.Blocks = append(page.Blocks, readerBlock{Image: digest([]byte(token + *hash)), Caption: caption})
		}
	}
	if err = rows.Err(); err != nil {
		return page, err
	}
	if !found {
		return page, missingShare
	}
	return page, nil
}
