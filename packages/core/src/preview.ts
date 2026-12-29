export interface PreviewProvider<Input, Result> {
  resolve(input: Input): Result | undefined;
}

export type LinkPreview = {
  url: string;
  title: string;
  site: string;
  detail?: string;
  coords?: [number, number];
  embed?: string;
  api?: string;
  poster?: string;
  label?: string;
  kind:
    | "web"
    | "map"
    | "video"
    | "audio"
    | "design"
    | "document"
    | "github"
    | "gist"
    | "social"
    | "image"
    | "pdf";
};
export function standaloneLink(source: string) {
  const line = source.trim();
  if (line.length > 4096 || line.includes("\n")) return;
  const m =
    line.match(/^\[([^\]]+)\]\((https?:\/\/\S+)\)$/i) ??
    line.match(/^()<?(https?:\/\/[^\s<>]+)>?$/i);
  if (!m) return;
  const preview = linkProvider.resolve(m[2].replaceAll("&amp;", "&"));
  if (preview)
    return {
      ...preview,
      label: m[1] || undefined,
      title: m[1] || preview.title,
    };
}

export const linkProvider: PreviewProvider<string, LinkPreview> = {
  resolve(raw) {
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      return;
    }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port)
      return;
    const host = u.hostname.replace(/^www\./, ""),
      p = u.pathname.split("/").filter(Boolean),
      q = u.searchParams;
    const result: LinkPreview = {
      url: u.href,
      site: host,
      title: p.at(-1) || host,
      kind: "web",
    };
    const is = (...hosts: string[]) => hosts.includes(host);
    if (
      (is("google.com", "google.cn") && p[0] === "maps") ||
      is(
        "maps.google.com",
        "maps.app.goo.gl",
        "maps.apple.com",
        "uri.amap.com",
        "amap.com",
        "surl.amap.com",
      )
    ) {
      const apple = is("maps.apple.com"),
        amap = host.endsWith("amap.com");
      const route = [
        q.get("origin") || q.get("saddr") || q.get("from"),
        q.get("destination") || q.get("daddr") || q.get("to"),
      ]
        .filter(Boolean)
        .join(" → ");
      let name = q.get("name") || q.get("query") || q.get("q") || "";
      if (!name && p[1] === "place" && p[2])
        try {
          name = decodeURIComponent(p[2]).replaceAll("+", " ");
        } catch {}
      const pair = (
        q.get("position") ||
        q.get("ll") ||
        q.get("center") ||
        u.pathname.split("@")[1] ||
        name
      ).match(/^(-?[\d.]+),\s*(-?[\d.]+)/);
      if (pair) {
        const lat = Number(pair[amap ? 2 : 1]),
          lon = Number(pair[amap ? 1 : 2]);
        if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180)
          result.coords = [lat, lon];
      }
      const site = apple ? "Apple Maps" : amap ? "高德地图" : "Google Maps";
      if (result.coords) {
        const [lat, lon] = result.coords;
        const bounds = [
          Math.max(-180, lon - 0.018),
          Math.max(-90, lat - 0.012),
          Math.min(180, lon + 0.018),
          Math.min(90, lat + 0.012),
        ];
        const embed =
          "https://www.openstreetmap.org/export/embed.html?bbox=" +
          bounds.join(",") +
          "&layer=mapnik&marker=" +
          lat +
          "," +
          lon;
        return {
          ...result,
          kind: "map",
          site,
          title: route || name || site,
          detail: route || (!pair?.[0] || pair[0] !== name ? name : undefined),
          embed,
        };
      }
      const query = name;
      return {
        ...result,
        kind: "map",
        site,
        title: route || name || site,
        detail: route || name,
        embed:
          !apple && !amap && query
            ? "https://maps.google.com/maps?output=embed&q=" +
              encodeURIComponent(query)
            : undefined,
      };
    }
    if (
      is("youtu.be", "youtube.com", "m.youtube.com", "youtube-nocookie.com")
    ) {
      const id = is("youtu.be")
        ? p[0]
        : p[0] === "watch"
          ? q.get("v")
          : ["embed", "shorts", "live", "v"].includes(p[0])
            ? p[1]
            : undefined;
      if (id && /^[\w-]{11}$/.test(id)) {
        const time =
          q.get("t") ||
          q.get("start") ||
          new URLSearchParams(u.hash.slice(1)).get("t") ||
          "";
        const parts = time.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i);
        const start = parts
          ? Number(parts[1] || 0) * 3600 +
            Number(parts[2] || 0) * 60 +
            Number(parts[3] || 0)
          : 0;
        return {
          ...result,
          kind: "video",
          site: "YouTube",
          title: "YouTube",
          poster: "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg",
          embed:
            "https://www.youtube-nocookie.com/embed/" +
            id +
            (start > 0 && Number.isSafeInteger(start) ? "?start=" + start : ""),
        };
      }
    }
    if (is("bilibili.com", "m.bilibili.com", "b23.tv")) {
      const id = p.find((s) => /^BV[\w]{10}$/.test(s));
      return {
        ...result,
        kind: "video",
        site: "Bilibili",
        embed: id
          ? "https://player.bilibili.com/player.html?autoplay=0&bvid=" + id
          : undefined,
      };
    }
    if (is("open.spotify.com")) {
      const path = u.pathname.match(
        /\/(album|track|episode|show|playlist|artist)\/[a-zA-Z0-9]+/,
      );
      return {
        ...result,
        kind: "audio",
        site: "Spotify",
        embed: path ? "https://open.spotify.com/embed" + path[0] : undefined,
      };
    }
    if (is("music.apple.com", "podcasts.apple.com"))
      return {
        ...result,
        kind: "audio",
        site: is("music.apple.com") ? "Apple Music" : "Apple Podcasts",
        embed: "https://embed." + host + u.pathname + u.search,
      };
    if (
      is("github.com") &&
      p.length === 2 &&
      p.every((s) => /^[\w.-]+$/.test(s))
    )
      return {
        ...result,
        site: "GitHub",
        title: p.join("/"),
        kind: "github",
        api: "https://api.github.com/repos/" + p.join("/"),
      };
    if (is("gist.github.com") && /^[a-f\d]{5,}$/i.test(p.at(-1) ?? ""))
      return {
        ...result,
        site: "Gist",
        kind: "gist",
        api: "https://api.github.com/gists/" + p.at(-1),
      };
    if (is("x.com", "twitter.com", "weibo.com", "m.weibo.cn"))
      return {
        ...result,
        site: host.includes("weibo") ? "微博" : "X",
        kind: "social",
        title: "@" + p[0],
        detail: p[0],
      };
    if (is("figma.com") && ["file", "design", "proto"].includes(p[0]) && p[1])
      return {
        ...result,
        site: "Figma",
        kind: "design",
        embed:
          "https://embed.figma.com" +
          u.pathname +
          "?embed-host=nomi" +
          (q.has("node-id")
            ? "&node-id=" + encodeURIComponent(q.get("node-id")!)
            : ""),
      };
    if (
      is("docs.google.com") &&
      ["document", "spreadsheets", "presentation"].includes(p[0]) &&
      p[1] === "d" &&
      /^[\w-]+$/.test(p[2] ?? "")
    ) {
      const site =
        p[0] === "document"
          ? "Google Docs"
          : p[0] === "spreadsheets"
            ? "Google Sheets"
            : "Google Slides";
      return {
        ...result,
        kind: "document",
        site,
        title: site,
        embed: "https://docs.google.com/" + p[0] + "/d/" + p[2] + "/preview",
      };
    }
    if (/\.(png|jpe?g|webp|gif|avif)$/i.test(u.pathname)) result.kind = "image";
    if (/\.pdf$/i.test(u.pathname)) result.kind = "pdf";
    return result;
  },
};
