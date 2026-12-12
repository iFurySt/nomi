import React, { useState } from "react";

// Keep SVGs in WebKit's image context. Never inject their markup into the page.
export function ImageSection({ asset, caption }) {
  const src = `nomi-image://asset/${encodeURIComponent(asset.id)}/${asset.sha256}`;
  const [failed, setFailed] = useState(null);
  return (
    <figure className="canvas-reader-image">
      {failed === src ? (
        <button type="button" onClick={() => setFailed(null)}>
          {asset.name} · {document.documentElement.lang === "en" ? "Retry" : "重试"}
        </button>
      ) : (
        <img
          src={src}
          alt={asset.name}
          width={asset.width}
          height={asset.height}
          draggable={false}
          decoding="async"
          onError={() => setFailed(src)}
        />
      )}
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}
