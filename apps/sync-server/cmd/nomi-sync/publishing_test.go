package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestPublishingConfig(t *testing.T) {
	if svc, err := publishingService(nil, ""); svc != nil || err != nil {
		t.Fatal("unexpected publishing default")
	}
	path := filepath.Join(t.TempDir(), "publishing.json")
	for data, valid := range map[string]bool{
		`{"wechat":{"appId":"wx","secret":"private"}}`: false,
		`{"unsupported":{}}`:                           false,
		`{"wechat":{"appId":"wx","secret":"private","owner":"u","thumbMediaId":"cover"}}`: true,
	} {
		if err := os.WriteFile(path, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
		svc, err := publishingService(nil, path)
		if (err == nil) != valid || (svc != nil) != valid {
			t.Fatal("unexpected config result")
		}
	}
}
