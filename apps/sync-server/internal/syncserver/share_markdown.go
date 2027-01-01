package syncserver

import (
	"bytes"
	"net/url"

	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/renderer/html"
	"github.com/yuin/goldmark/text"
)

var readerParser = goldmark.New(
	goldmark.WithExtensions(extension.Table, extension.Strikethrough),
	goldmark.WithRendererOptions(html.WithHardWraps()),
)

// Goldmark's safe renderer omits raw HTML. Strip remote embeds and allow only
// explicit HTTP(S) links, keeping labels for internal references.
func readerMarkdown(source string) (string, error) {
	src := []byte(source)
	doc := readerParser.Parser().Parse(text.NewReader(src))
	var remove []ast.Node
	err := ast.Walk(doc, func(node ast.Node, enter bool) (ast.WalkStatus, error) {
		if !enter {
			return ast.WalkContinue, nil
		}
		switch n := node.(type) {
		case *ast.Image:
			remove = append(remove, n)
			return ast.WalkSkipChildren, nil
		case *ast.Link:
			if !publicLink(n.Destination) {
				remove = append(remove, n)
			}
		case *ast.AutoLink:
			if !publicLink(n.URL(src)) {
				remove = append(remove, n)
			}
		}
		return ast.WalkContinue, nil
	})
	if err != nil {
		return "", err
	}
	for _, n := range remove {
		parent := n.Parent()
		if n.Kind() == ast.KindLink {
			for n.FirstChild() != nil {
				parent.InsertBefore(parent, n, n.FirstChild())
			}
		}
		parent.RemoveChild(parent, n)
	}
	var buf bytes.Buffer
	err = readerParser.Renderer().Render(&buf, src, doc)
	return buf.String(), err
}

func publicLink(raw []byte) bool {
	u, err := url.Parse(string(raw))
	return err == nil && (u.Scheme == "https" || u.Scheme == "http") && u.Hostname() != "" && u.User == nil
}
