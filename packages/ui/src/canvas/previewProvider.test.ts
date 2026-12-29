import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { fileProvider } from "./previewProvider";
import { linkProvider, standaloneLink } from "../../../core/src/preview";
import { tracks } from "./tracks";
import { zipDirectory } from "./publication";

describe("preview providers", () => {
  it("recognizes local files even with a generic MIME and limits text", () => {
    for (const [kind, list] of Object.entries({
      text: "log txt",
      audio: "mp3 wav m4a",
      video: "mp4 webm mov",
      code: "ts js py sql yaml xml",
      geo: "gpx kml geojson",
      markdown: "md",
      pdf: "pdf",
      xlsx: "xlsx",
      pptx: "pptx",
      docx: "docx",
      epub: "epub",
      zip: "zip",
      "7z": "7z",
      json: "json",
      CSV: "csv",
      TSV: "tsv",
      image: "png jpg gif webp avif",
    })) {
      for (const ext of list.split(" "))
        expect(
          fileProvider.resolve({
            name: "a." + ext.toUpperCase(),
            mime: "application/octet-stream",
            bytes: 5,
          }),
        ).toBe(kind);
    }
    for (const name of [
      "binary.bin",
      "index.html",
      "unsafe.js",
      "huge.log",
      "large.json",
      "zip",
    ])
      expect(
        fileProvider.resolve({
          name,
          mime: "application/octet-stream",
          bytes: 1024 * 1024,
        }),
      ).toBeUndefined();
    expect(
      fileProvider.resolve({ name: "demo.ts", mime: "video/mp2t", bytes: 120 }),
    ).toBe("code");
  });
  it("previews AVIF attachments by MIME and direct links by path", () => {
    expect(
      fileProvider.resolve({
        name: "image.bin",
        mime: "image/avif",
        bytes: 300,
      }),
    ).toBe("image");
    expect(standaloneLink("https://example.org/photo.AVIF?w=90")?.kind).toBe(
      "image",
    );
  });
  it("lists archives without extraction and refuses excessive or damaged XML parts", async () => {
    const good = zipSync(
      {
        "../bad": strToU8("no write"),
        "word/document.xml": strToU8("<p>text</p>"),
      },
      { level: 0 },
    );
    const directory = zipDirectory(new Uint8Array(good).buffer);
    expect(await directory.get("word/document.xml")!.read()).toBe(
      "<p>text</p>",
    );
    expect(() => zipDirectory(good.slice(0, -5).buffer)).toThrow();
    const oversized = zipSync({ huge: new Uint8Array(4 * 1024 * 1024) });
    await expect(
      zipDirectory(new Uint8Array(oversized).buffer).get("huge")!.read(),
    ).rejects.toThrow();
  });
  it("keeps distinct track segments and validates longitudes, latitudes and budgets", () => {
    const path = (coordinates: unknown) =>
      tracks(JSON.stringify({ type: "MultiLineString", coordinates }));
    const data = path([
      [
        [0, 0],
        [1, 2],
      ],
      [[3, 4]],
    ]);
    expect(data.paths).toHaveLength(2);
    expect(data.count).toBe(3);
    expect(() => path([[[120, 95]]])).toThrow();
    expect(() => path([Array(10001).fill([0, 0])])).toThrow();
  });
  it("recognizes independent links without interpreting prose, images or credentials", () => {
    expect(
      standaloneLink("[Project](https://github.com/openai/apps-sdk-ui)")?.api,
    ).toBe("https://api.github.com/repos/openai/apps-sdk-ui");
    for (const s of [
      "See https://example.com",
      "![img](https://example.com/a.png)",
      "https://user:pw@example.com",
      "https://example.com:8000/",
      "javascript:alert(1)",
      "a\nhttps://example.com",
    ])
      expect(standaloneLink(s)).toBeUndefined();
    for (const host of [
      "youtube.com.fake.com",
      "evilfigma.com",
      "docs.google.com.example.com",
    ])
      expect(
        linkProvider.resolve("https://" + host + "/design/foo?v=12345678901")
          ?.embed,
      ).toBeUndefined();
  });
  it("uses the provider's coordinate order and sends no other map parameters to the map viewer", () => {
    for (const u of [
      "maps.apple.com/?ll=30.25,120.15",
      "uri.amap.com/marker?position=120.15,30.25",
      "www.google.com/maps/search/?query=30.25,120.15",
    ]) {
      const info = linkProvider.resolve("https://" + u + "&token=private");
      expect(info?.coords).toEqual([30.25, 120.15]);
      expect(info?.embed).toContain("marker=30.25,120.15");
      expect(info?.embed).not.toContain("private");
    }
  });
  it("derives viewer endpoints from known services only", () => {
    for (const [input, host] of [
      ["youtu.be/jNQXAC9IVRw", "www.youtube-nocookie.com"],
      ["www.bilibili.com/video/BV1xx411c7mD/", "player.bilibili.com"],
      ["open.spotify.com/show/abc", "open.spotify.com"],
      ["music.apple.com/us/album/abc/123", "embed.music.apple.com"],
      ["www.figma.com/design/xyz/Title", "embed.figma.com"],
      ...["document", "spreadsheets", "presentation"].map((path) => [
        "docs.google.com/" + path + "/d/abc/edit",
        "docs.google.com",
      ]),
    ]) {
      const url = new URL(linkProvider.resolve("https://" + input)!.embed!);
      expect(url.origin).toBe("https://" + host);
    }
  });
});

it("keeps YouTube start time and only passes the video ID to the poster", () => {
  for (const address of [
    "youtu.be/owfR2IAV-dk?t=386s",
    "youtube.com/watch?v=owfR2IAV-dk&t=6m26s&list=secret",
    "youtube.com/shorts/owfR2IAV-dk#t=386",
    "www.youtube-nocookie.com/embed/owfR2IAV-dk?start=386",
  ]) {
    const info = standaloneLink("https://" + address);
    expect(info?.poster).toBe(
      "https://i.ytimg.com/vi/owfR2IAV-dk/hqdefault.jpg",
    );
    expect(info?.embed).toBe(
      "https://www.youtube-nocookie.com/embed/owfR2IAV-dk?start=386",
    );
  }
  expect(
    standaloneLink("https://youtube.com/channel/abcdefghijk")?.embed,
  ).toBeUndefined();
});
