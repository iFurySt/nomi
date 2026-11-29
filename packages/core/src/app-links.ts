export const NOMI_REPOSITORY_URL = "https://github.com/iFurySt/nomi";
export const NOMI_SUPPORT_URL = "https://nomi.ifuryst.com/support/";
export const NOMI_PRIVACY_URL = "https://nomi.ifuryst.com/privacy/";
export const APPLE_SIGN_IN_HELP_URL = "https://support.apple.com/102571";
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
