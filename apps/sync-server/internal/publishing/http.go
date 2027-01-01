package publishing

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"slices"
)

type target struct {
	Destination string   `json:"destination"`
	Actions     []string `json:"actions"`
}

// Clients discover their own destinations without receiving channel credentials.
func (s *Service) Channels(w http.ResponseWriter, owner string) {
	out := map[string]target{}
	if s != nil && owner != "" {
		for name, c := range s.channels {
			if c.Owner == owner {
				out[name] = target{Destination: c.Destination, Actions: c.Actions}
			}
		}
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(out)
}

var hashPattern = regexp.MustCompile("^[a-f0-9]{64}$")
var uuidPattern = regexp.MustCompile("^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$")

// Serve is reached only after authentication by the main API.
func (s *Service) Serve(w http.ResponseWriter, r *http.Request, owner, name string) {
	adapter, ok := s.channels[name]
	if !ok {
		w.WriteHeader(404)
		return
	}
	if owner == "" || owner != adapter.Owner {
		w.WriteHeader(403)
		return
	}
	var in request
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 40<<20))
	d.DisallowUnknownFields()
	if d.Decode(&in) != nil || d.Decode(&struct{}{}) != io.EOF || r.URL.RawQuery != "" || !hashPattern.MatchString(in.Note) {
		w.WriteHeader(400)
		return
	}
	// The original desktop client calls the destination appId.
	if name == "wechat" && in.Destination == "" {
		in.Destination = in.AppID
	} else if in.AppID != "" {
		w.WriteHeader(400)
		return
	}
	if in.Destination != adapter.Destination {
		w.WriteHeader(400)
		return
	}
	// Compatible with existing on-disk receipt keys. Channel is a separate SQL scope.
	key := sha256.Sum256([]byte(owner + "\x00" + in.Destination + "\x00" + in.Note))
	scope := history{db: s.db, owner: owner, channel: name, key: hex.EncodeToString(key[:])}
	w.Header().Set("Content-Type", "application/json")
	if in.Op == "history" {
		rows, err := scope.list(r.Context())
		if err != nil {
			w.WriteHeader(500)
			return
		}
		json.NewEncoder(w).Encode(rows)
		return
	}
	if in.Op != "send" || !uuidPattern.MatchString(in.ID) ||
		(in.RetryOf != "" && (!uuidPattern.MatchString(in.RetryOf) || in.RetryOf == in.ID)) ||
		!hashPattern.MatchString(in.Version) || !slices.Contains(adapter.Actions, in.Action) ||
		in.Title == "" || in.Content == "" || len(in.Content) > 10<<20 || len(in.Images) > 200 {
		w.WriteHeader(400)
		return
	}
	job, err := scope.send(r.Context(), adapter, in)
	if err == errConflict {
		w.WriteHeader(409)
		return
	}
	if err != nil {
		w.WriteHeader(500)
		return
	}
	json.NewEncoder(w).Encode(job)
}
