import { expect, it } from "vitest";
import {
  APPLE_SIGN_IN_HELP_URL,
  NOMI_REPOSITORY_URL,
  NOMI_SUPPORT_URL,
  NOMI_PRIVACY_URL,
  isAppExternalURL,
} from "./app-links";

it("opens only the exact app-owned links without broad host permissions", () => {
  expect(isAppExternalURL(NOMI_REPOSITORY_URL)).toBe(true);
  expect(isAppExternalURL("https://www.sec.gov/Archives/filing.htm")).toBe(
    false,
  );
  expect(isAppExternalURL(APPLE_SIGN_IN_HELP_URL)).toBe(true);
  expect(isAppExternalURL(NOMI_SUPPORT_URL)).toBe(true);
  expect(isAppExternalURL(NOMI_PRIVACY_URL)).toBe(true);
  for (const url of [
    NOMI_SUPPORT_URL + "?next=https://example.org",
    NOMI_PRIVACY_URL + "other",
    APPLE_SIGN_IN_HELP_URL + "/other",
    "http://github.com/iFurySt/nomi",
    "https://github.com/other/repo",
    NOMI_REPOSITORY_URL + "?redirect=https://example.com",
    NOMI_REPOSITORY_URL + "/issues",
    "https://github.com.evil.example/iFurySt/nomi",
    "https://user:pass@github.com/iFurySt/nomi",
    "javascript:alert(1)",
    "file:///private/file",
    "https://example.com/",
  ])
    expect(isAppExternalURL(url)).toBe(false);
});
