import { useEffect, useState } from "react";

// Only store the public thumbnail, never a player response or a watch URL.
const name = "nomi.youtube-posters.v1";
const limit = 48;

async function readPoster(url: string) {
  try {
    const cache = await caches.open(name);
    return await (await cache.match(url))?.blob();
  } catch {
    return undefined;
  }
}

async function storePoster(url: string, image: Blob) {
  if (image.size > 512 * 1024) return;
  try {
    const cache = await caches.open(name);
    await cache.put(url, new Response(image));
    const keys = await cache.keys();
    for (const key of keys.slice(0, -limit)) await cache.delete(key);
  } catch {
    // Private browsing or a full quota must not prevent playback.
  }
}

// Reopening a note is local only. A slow or missing thumbnail must never
// block the play button or change the player's loading/error state.
export function useYoutubePoster(url: string | undefined, requested: boolean) {
  const [poster, setPoster] = useState<Blob>();
  useEffect(() => {
    if (!url || poster) return;
    let live = true;
    async function showPoster(target: string) {
      const cached = await readPoster(target);
      if (!live) return;
      if (cached) return setPoster(cached);
      if (!requested || !window.nomiPreview) return;
      const { mime, bytes } = await window.nomiPreview.load(target);
      if (!mime.startsWith("image/")) return;
      const blob = new Blob([new Uint8Array(bytes)], { type: mime });
      if (live) setPoster(blob);
      await storePoster(target, blob);
    }
    void showPoster(url).catch(() => {});
    return () => {
      live = false;
    };
  }, [url, poster, requested]);
  return poster;
}
