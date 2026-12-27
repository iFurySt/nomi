import { it, expect } from "vitest";
import { previewAddress, previewRequest, archiveList } from "./previewNetwork";
it("blocks non-public endpoints before opening a connection", async () => {
  for (const raw of [
    "http://example.com",
    "https://127.0.0.1",
    "https://[::1]",
    "https://0x7f000001",
    "https://user@host.example",
    "https://localhost",
    "https://localhost.local",
    "https://example.net:8888",
  ])
    await expect(previewRequest(raw)).rejects.toThrow();
  for (const address of [
    "0.0.0.0",
    "10.9.8.7",
    "127.0.0.1",
    "100.64.1.2",
    "192.168.2.5",
    "172.16.0.1",
    "169.254.169.254",
    "224.0.0.1",
    "::1",
  ])
    expect(previewAddress("example.com", address)).toBe(false);
  expect(previewAddress("untrusted.example", "198.18.1.2")).toBe(false);
  expect(previewAddress("api.github.com", "198.18.1.2")).toBe(true);
  expect(previewAddress("api.github.com.evil.example", "198.18.1.2")).toBe(
    false,
  );
  expect(previewAddress("example.com", "1.1.1.1")).toBe(true);
});
it("does not send other input to the archive tool", () => {
  expect(() => archiveList(new ArrayBuffer(200))).toThrow();
});
