package syncserver

import (
	"image"
	_ "image/gif"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"

	_ "golang.org/x/image/webp"
)

// Decode only supported, uncropped images. Re-encoding drops EXIF, original
// filenames, animation and other payloads that are not part of the page.
func (s *Server) sharedImage(w http.ResponseWriter, r *http.Request, page readerPage, key string) error {
	hash, ok := page.images[key]
	if !ok || s.Objects == nil {
		return missingShare
	}
	f, err := s.Objects.Open(r.Context(), page.space, hash)
	if err != nil {
		return missingShare
	}
	defer f.Close()
	cfg, _, err := image.DecodeConfig(io.LimitReader(f, MaxObjectBytes))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width)*int64(cfg.Height) > 16_000_000 {
		return missingShare
	}
	if _, err = f.Seek(0, io.SeekStart); err != nil {
		return err
	}
	img, format, err := image.Decode(io.LimitReader(f, MaxObjectBytes))
	if err != nil {
		return missingShare
	}
	if format == "jpeg" {
		w.Header().Set("Content-Type", "image/jpeg")
		_ = jpeg.Encode(w, img, &jpeg.Options{Quality: 90})
		return nil
	}
	w.Header().Set("Content-Type", "image/png")
	_ = png.Encode(w, img)
	return nil
}
