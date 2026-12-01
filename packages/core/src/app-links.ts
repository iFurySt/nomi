export const NOMI_REPOSITORY_URL = "https://github.com/iFurySt/nomi";
export const NOMI_SUPPORT_URL = "https://nomi.ifuryst.com/support/";
export const NOMI_PRIVACY_URL = "https://nomi.ifuryst.com/privacy/";
export const APPLE_SIGN_IN_HELP_URL = "https://support.apple.com/102571";
/** Only explicit web and email links from document content reach the OS. */
export function contentLinkURL(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^(?:https?:\/\/|mailto:)/i.test(value))
    return;
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return;
  try {
    const url = new URL(value);
    if (url.username || url.password) return;
    return url.href;
  } catch {
    return;
  }
}

/** Exact destinations for links owned by the app. */
export function isAppExternalURL(value: string): boolean {
  return [
    NOMI_REPOSITORY_URL,
    NOMI_SUPPORT_URL,
    NOMI_PRIVACY_URL,
    APPLE_SIGN_IN_HELP_URL,
  ].includes(value);
}

/** App links only wake a window; they never carry OAuth credentials or navigate content. */
export function isAuthReturnURL(value: string): boolean {
  return (
    value === "nomi://auth/complete" || value === "nomi-dev://auth/complete"
  );
}
