package syncserver

import (
	"io"
	"net/http"
	"strconv"
	"strings"
)

// Keys are scoped to a grant and a representation. A rendered image never
// authorizes its original. Internal object identities stay on the server.
type publicFile struct {
	Key   string `json:"key"`
	Name  string `json:"name"`
	Mime  string `json:"mime"`
	Bytes int64  `json:"bytes"`
}

func (s *Server) sharedFile(w http.ResponseWriter, r *http.Request, page readerPage, key string) error {
	hash, ok := page.files[key]
	if !ok || s.Objects == nil {
		return missingShare
	}
	f, err := s.Objects.Open(r.Context(), page.space, hash)
	if err != nil {
		return missingShare
	}
	defer f.Close()
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", "attachment")
	_, _ = io.Copy(w, io.LimitReader(f, MaxObjectBytes))
	return nil
}

type fields = map[string]any

func pick(o fields, keys string) fields {
	m := fields{}
	for _, key := range strings.Fields(keys) {
		if v, ok := o[key]; ok {
			m[key] = v
		}
	}
	return m
}
func items(o fields, key string) []any { a, _ := o[key].([]any); return a }
func asFields(v any) fields            { m, _ := v.(fields); return m }
func (page *readerPage) project(token string, b, meta fields, top bool) *readerBlock {
	kind := stringField(b, "type")
	out := &readerBlock{Type: kind}
	switch kind {
	case "markdown":
		if _, ok := b["collection"]; ok {
			return nil
		}
		if _, ok := b["records"]; ok {
			return nil
		}
		out.Source = stringField(b, "source")
		if strings.TrimSpace(out.Source) == "" {
			return nil
		}
	case "interactive":
		out.Program = asFields(b["program"])
	case "canvas":
		if !top {
			return nil
		}
		out.Scene = page.scene(token, asFields(b["scene"]), meta)
		if p := asFields(b["preview"]); p != nil {
			out.Preview = pick(p, "width height")
		}
	case "file", "image":
		if _, cropped := b["imageCrop"]; cropped {
			return nil
		}
		hash := stringField(meta, "sha256")
		if !validHash.MatchString(hash) {
			return nil
		}
		if kind == "image" {
			switch stringField(meta, "mime") {
			case "image/jpeg", "image/png", "image/gif", "image/webp":
			default:
				return nil
			}
			out.Image = digest([]byte(token + hash))
			page.images[out.Image] = hash
			out.Caption = stringField(b, "caption")
			out.Width, _ = b["imageWidth"].(float64)
			out.Align = stringField(b, "imageAlign")
		} else {
			key := digest([]byte(token + ":file:" + hash))
			page.files[key] = hash
			size, _ := meta["bytes"].(float64)
			out.File = &publicFile{key, stringField(meta, "name"), stringField(meta, "mime"), int64(size)}
		}
	default:
		return nil
	}
	return out
}

// A scene is its own document. Only placed objects and the visible blocks of
// placed cards belong to this page. Re-key the local graph before serializing.
func (page *readerPage) scene(token string, scene, assets fields) fields {
	board := asFields(scene["board"])
	ids := map[string]string{}
	id := func(key string) string {
		if ids[key] == "" {
			ids[key] = "v" + strconv.Itoa(len(ids)+1)
		}
		return ids[key]
	}
	blocks, notes := map[string]fields{}, map[string]fields{}
	for _, item := range items(scene, "blocks") {
		b := asFields(item)
		blocks[stringField(b, "id")] = b
	}
	for _, item := range items(scene, "notes") {
		n := asFields(item)
		notes[stringField(n, "id")] = n
	}
	visible := map[string]bool{}
	contents, cards, places, lines := []any{}, []any{}, []any{}, []any{}
	add := func(key string) bool {
		if visible[key] {
			return true
		}
		b := blocks[key]
		if b == nil {
			return false
		}
		if stringField(b, "type") == "shape" {
			shape := pick(b, "type shape text tone shapeStyle")
			shape["id"] = id(key)
			contents = append(contents, shape)
		} else {
			body := page.project(token, b, asFields(assets[stringField(b, "asset")]), false)
			if body == nil {
				return false
			}
			contents = append(contents, fields{"id": id(key), "type": body.Type, "body": body})
		}
		visible[key] = true
		return true
	}
	placed := map[string]bool{}
	for _, item := range items(board, "placements") {
		place := asFields(item)
		key := stringField(place, "content")
		if card := notes[key]; card != nil {
			if !visible[key] {
				refs := []string{}
				for _, ref := range items(card, "blocks") {
					if k, ok := ref.(string); ok && add(k) {
						refs = append(refs, id(k))
					}
				}
				cards = append(cards, fields{"id": id(key), "title": stringField(card, "title"), "blocks": refs})
				visible[key] = true
			}
		} else if !add(key) {
			continue
		}
		p := pick(place, "x y width height")
		original := stringField(place, "id")
		placed[original] = true
		p["id"], p["content"] = id(original), id(key)
		places = append(places, p)
	}
connectors:
	for _, item := range items(board, "connectors") {
		c := asFields(item)
		line := pick(c, "routing style startArrow endArrow label startHead endHead color opacity width aboveShapes lineJumps waypoints labelStyle")
		line["id"] = id(stringField(c, "id"))
		for _, side := range []string{"from", "to"} {
			end := asFields(c[side])
			e := pick(end, "side point anchor")
			if key := stringField(end, "placement"); key != "" {
				if !placed[key] {
					continue connectors
				}
				e["placement"] = id(key)
			}
			line[side] = e
		}
		lines = append(lines, line)
	}
	return fields{"blocks": contents, "notes": cards, "board": fields{"id": "board", "placements": places, "connectors": lines}}
}
