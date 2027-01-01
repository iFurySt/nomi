package syncserver

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestReaderMarkdown(t *testing.T) {
	out, err := readerMarkdown("# Heading\n\n**bold** [link](https://example.invalid/) [internal](nomi://private) [bad](javascript:alert) ![pixel](https://pixel.invalid)\n\n<script>alert(1)</script>")
	if err != nil || !strings.Contains(out, "<strong>bold</strong>") || !strings.Contains(out, `href="https://example.invalid/"`) || !strings.Contains(out, "internal") {
		t.Fatal(out, err)
	}
	for _, forbidden := range []string{"<script", "javascript:", "nomi:", "pixel.invalid", "<img"} {
		if strings.Contains(out, forbidden) {
			t.Fatal(out)
		}
	}
}

func TestReadOnlyShare(t *testing.T) {
	ctx := context.Background()
	db := testStore(t)
	u, sp := fixture(t, db)
	seed(t, db, u, sp)
	disk, err := NewDiskObjects(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer disk.Close()
	server := (&Server{Store: db, Objects: disk}).Handler()
	login, err := db.Login(ctx, Login{Email: u.Email, Password: "a-long-test-password", DeviceID: "device.test"})
	if err != nil {
		t.Fatal(err)
	}
	owner := "Bearer " + login.Token
	foreign, err := db.Provision(ctx, "other@example.invalid", "other-password-aaa")
	if err != nil {
		t.Fatal(err)
	}
	other, err := db.Login(ctx, Login{Email: foreign.Email, Password: "other-password-aaa", DeviceID: "device.b"})
	if err != nil {
		t.Fatal(err)
	}
	root := "/api/v1/spaces/" + sp.ID
	manage := root + "/shares/note.a"
	content := "/api/share/content"
	req := func(method, path, auth, body string, want int) []byte {
		t.Helper()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Header.Set("Authorization", auth)
		w := httptest.NewRecorder()
		server.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %s: expected %d got %d", method, path, want, w.Code)
		}
		if w.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("cache enabled")
		}
		if strings.HasPrefix(path, "/api/share/") && method == "GET" && (w.Header().Get("Referrer-Policy") != "no-referrer" || w.Header().Get("Content-Security-Policy") == "" || !strings.Contains(w.Header().Get("X-Robots-Tag"), "noindex")) {
			t.Fatal("missing headers")
		}
		return w.Body.Bytes()
	}
	save := func(ms ...Mutation) {
		t.Helper()
		if _, err := db.Commit(ctx, u.ID, sp.ID, commit(ms...)); err != nil {
			t.Fatal(err)
		}
	}
	grant := func(cursor int) string {
		t.Helper()
		var v shareState
		if json.Unmarshal(req("PUT", manage, owner, fmt.Sprintf(`{"cursor":%d}`, cursor), 200), &v) != nil || !shareToken.MatchString(v.Token) {
			t.Fatal("invalid grant")
		}
		return "Share " + v.Token
	}
	req("GET", "/api/share/", "", "", 200)
	req("GET", "/s/", "", "", 200)
	req("GET", "/s/reader.js", "", "", 200)
	req("GET", "/s/logo.png", "", "", 200)
	req("GET", content, "", "", 404)
	req("GET", manage, "", "", 401)
	for _, method := range []string{"GET", "PUT", "DELETE"} {
		req(method, manage, "Bearer "+other.Token, `{"cursor":1}`, 404)
	}
	req("PUT", manage, owner, `{"cursor":2}`, 409)
	req("PUT", root+"/shares/note.missing", owner, `{"cursor":1}`, 409)
	auth := grant(1)
	if len(auth) != len("Share ")+22 {
		t.Fatal("wrong short code length")
	}
	req("GET", "/s/content", auth, "", 404)
	if auth != grant(1) {
		t.Fatal("link rotated on retry")
	}
	second, err := db.CreateSpace(ctx, u.ID, "Different library")
	if err != nil {
		t.Fatal(err)
	}
	seed(t, db, u, second)
	var unshared shareState
	if json.Unmarshal(req("GET", "/api/v1/spaces/"+second.ID+"/shares/note.a", owner, "", 200), &unshared) != nil || unshared.Token != "" {
		t.Fatal("share crossed library boundary")
	}
	if _, err := db.Commit(ctx, u.ID, second.ID, commit(block("text.a", 1, "HIDDEN other library"))); err != nil {
		t.Fatal(err)
	}
	req("GET", manage, auth, "", 401)
	req("POST", root+"/commit", auth, "{}", 401)
	req("GET", root+"/snapshot", "Bearer "+strings.TrimPrefix(auth, "Share "), "", 401)
	req("POST", content, auth, "", 405)
	if !bytes.Contains(req("GET", content, auth, "", 200), []byte("original A")) {
		t.Fatal("missing initial text")
	}
	var img bytes.Buffer
	if err := png.Encode(&img, image.NewRGBA(image.Rect(0, 0, 5, 6))); err != nil {
		t.Fatal(err)
	}
	img.WriteString("HIDDEN")
	hash := digest(img.Bytes())
	req("PUT", root+"/objects/"+hash, owner, img.String(), 200)
	save(mutation("note", "note.a", 1, `{"id":"note.a","title":"Updated","properties":["HIDDEN"]}`),
		block("text.a", 1, "Fresh **text**"),
		mutation("block", "secret", 0, `{"id":"secret","type":"markdown","collection":{},"source":"HIDDEN collection"}`),
		mutation("block", "private", 0, `{"id":"private","type":"note-reference","title":"HIDDEN page"}`),
		mutation("asset", "photo", 0, fmt.Sprintf(`{"id":"photo","name":"HIDDEN.png","mime":"image/png","bytes":%d,"sha256":"%s"}`, img.Len(), hash)),
		mutation("block", "pic", 0, `{"id":"pic","type":"image","asset":"photo","caption":"Sunrise"}`),
		mutation("order", "note.a", 1, `{"id":"note.a","blocks":["text.a","private","secret","pic"]}`))
	raw := req("GET", content, auth, "", 200)
	var page readerPage
	if json.Unmarshal(raw, &page) != nil || page.Title != "Updated" || len(page.Blocks) != 2 || !strings.Contains(page.Blocks[0].HTML, "Fresh") || page.Blocks[1].Caption != "Sunrise" {
		t.Fatal("wrong projection")
	}
	for _, secret := range []string{"HIDDEN", "original B", hash, "note.a", sp.ID} {
		if bytes.Contains(raw, []byte(secret)) {
			t.Fatal("private data in response")
		}
	}
	photo := "/api/share/image/" + page.Blocks[1].Image
	req("GET", photo, "", "", 404)
	req("GET", "/api/share/image/"+hash, auth, "", 404)
	imageBytes := req("GET", photo, auth, "", 200)
	if _, err = png.Decode(bytes.NewReader(imageBytes)); err != nil || bytes.Contains(imageBytes, []byte("HIDDEN")) {
		t.Fatal("unexpected image payload")
	}
	req("DELETE", manage, owner, "", 200)
	req("GET", content, auth, "", 404)
	req("GET", photo, auth, "", 404)
	next := grant(2)
	if next == auth {
		t.Fatal("reused grant")
	}
	req("GET", photo, next, "", 404)
	save(mutation("block", "pic", 1, `{"id":"pic","type":"image","asset":"photo","imageCrop":{"left":0.25}}`))
	req("GET", "/api/share/image/"+digest([]byte(strings.TrimPrefix(next, "Share ")+hash)), next, "", 404)
	save(mutation("document", "document.home", 1, `{"id":"document.home","schema":"nomi-document-ir/draft-1","noteOrder":["note.b"]}`),
		Mutation{Kind: "note", ID: "note.a", BaseVersion: 2, Deleted: true}, Mutation{Kind: "order", ID: "note.a", BaseVersion: 2, Deleted: true})
	save(mutation("document", "document.home", 2, `{"id":"document.home","schema":"nomi-document-ir/draft-1","noteOrder":["note.a","note.b"]}`),
		mutation("note", "note.a", 3, `{"id":"note.a","title":"Restored"}`), mutation("order", "note.a", 3, `{"id":"note.a","blocks":[]}`))
	req("GET", content, next, "", 404)
	last := grant(5)
	req("GET", content, last, "", 200)
	// Only a fresh, explicit opt-in may expand the projection.
	var state shareState
	if json.Unmarshal(req("PUT", manage, owner, `{"cursor":5,"full":true}`, 200), &state) != nil || state.Full || last != "Share "+state.Token {
		t.Fatal("silently expanded a legacy grant")
	}
	req("DELETE", manage, owner, "", 200)
	save(mutation("block", "file.one", 0, `{"id":"file.one","type":"file","asset":"photo"}`),
		mutation("block", "test.lab", 0, `{"id":"test.lab","type":"interactive","program":{"schema":"interactive"},"progress":"FORBIDDEN"}`),
		mutation("block", "test.scene", 0, fmt.Sprintf(`{"id":"test.scene","type":"canvas","scene":{"assets":[{"id":"photo","sha256":"%s"}],
 "blocks":[{"id":"block.placed","type":"file","asset":"photo"},{"id":"unused","type":"markdown","source":"FORBIDDEN"}],
 "notes":[{"id":"card","title":"visible","blocks":["block.placed"],"properties":["FORBIDDEN"]}],"board":{"placements":[{"id":"object","content":"card","x":1,"y":1,"width":200}]}}}`, hash)),
		mutation("order", "note.a", 4, `{"id":"note.a","blocks":["text.a","file.one","test.scene","test.lab","secret","private","pic"]}`))
	if json.Unmarshal(req("PUT", manage, owner, `{"cursor":6,"full":true}`, 200), &state) != nil || !state.Full {
		t.Fatal("new grant")
	}
	rich := "Share " + state.Token
	raw = req("GET", content, rich, "", 200)
	for _, secret := range []string{"FORBIDDEN", "HIDDEN collection", "HIDDEN page", "block.placed", hash, sp.ID, "file.one", "test.scene"} {
		if bytes.Contains(raw, []byte(secret)) {
			t.Fatal("leak:", secret)
		}
	}
	var fullPage readerPage
	if json.Unmarshal(raw, &fullPage) != nil || len(fullPage.Blocks) != 4 || fullPage.Blocks[0].Source != "Fresh **text**" || fullPage.Blocks[1].File == nil || fullPage.Blocks[2].Scene == nil || fullPage.Blocks[3].Program == nil {
		t.Fatal("missing rich content")
	}
	fileURL := "/api/share/file/" + fullPage.Blocks[1].File.Key
	req("GET", fileURL, last, "", 404)
	req("GET", fileURL, owner, "", 404)
	req("GET", "/api/share/file/"+hash, rich, "", 404)
	if !bytes.Equal(req("GET", fileURL, rich, "", 200), img.Bytes()) {
		t.Fatal("file mismatch")
	}
	save(mutation("order", "note.a", 5, `{"id":"note.a","blocks":["test.scene"]}`))
	req("GET", fileURL, rich, "", 200)
	save(mutation("order", "note.a", 6, `{"id":"note.a","blocks":["text.a"]}`))
	req("GET", fileURL, rich, "", 404)
	if err = db.DeleteAccount(ctx, u.ID); err != nil {
		t.Fatal(err)
	}
	req("GET", content, rich, "", 404)
}
