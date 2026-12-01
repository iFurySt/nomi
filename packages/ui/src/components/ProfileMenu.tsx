import { useLanguage } from "../i18n/language";
import { SyncActions } from "../pages/SyncActions";
import { HelpMenu } from "./HelpMenu";
import { Tooltip } from "./Tooltip";
import { useEffect, useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ArrowUpRight, GitFork, Settings, LogOut } from "lucide-react";
import { NOMI_REPOSITORY_URL } from "@nomi/core";
import { useWorkspace } from "../workspace-context";
import type { CloudSyncStatus } from "../../../core/src/sync/settings";
import { workspaceShortcut, shortcutModifier } from "./workspace-shortcuts";

export function ProfileMenu({ mobile = false }: { mobile?: boolean }) {
  const { t } = useLanguage();
  const { navigate, notify } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [syncAction, setSyncAction] = useState<"connect" | "conflict">();
  const [loggingOut, setLoggingOut] = useState(false);
  const [status, setStatus] = useState<CloudSyncStatus>();
  const [pendingRequests, setPendingRequests] = useState(0);
  async function signIn() {
    setPendingRequests((count) => count + 1);
    try {
      const next = (await window.nomiDesktop?.requestSync?.("signIn")) as
        CloudSyncStatus | undefined;
      if (next) setStatus(next);
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (/AbortError:|The operation was aborted/i.test(message)) return;
      const current = (await window.nomiDesktop
        ?.requestSync?.("status")
        .catch(() => undefined)) as CloudSyncStatus | undefined;
      if (current?.account && current.phase !== "auth")
        notify(t("Signed in. Sync will retry automatically."));
      else if (/fetch failed|net::ERR_|timed? ?out|timeout/i.test(message))
        notify(
          t(
            "Couldn’t reach the sync server. Check your connection and try again.",
          ),
        );
      else if (/expired/i.test(message))
        notify(t("Sign-in expired. Sign in again from the account menu."));
      else notify(t("Couldn’t sign in. Try again from the account menu."));
    } finally {
      setPendingRequests((count) => count - 1);
      window.dispatchEvent(new Event("nomi-account-changed"));
    }
  }
  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      setStatus(
        (await window.nomiDesktop?.requestSync?.("logout")) as CloudSyncStatus,
      );
      setSyncAction(undefined);
    } catch {
      notify(t("Couldn’t log out. Try again from the account menu."));
    } finally {
      setLoggingOut(false);
      window.dispatchEvent(new Event("nomi-account-changed"));
    }
  }
  useEffect(() => {
    let active = true,
      generation = 0;
    const refresh = () => {
      const current = ++generation;
      window.nomiDesktop?.requestSync?.("status").then(
        (value) => {
          if (active && generation === current)
            setStatus(value as CloudSyncStatus);
        },
        () => {},
      );
    };
    refresh();
    const timer = setInterval(refresh, 2000);
    window.addEventListener("nomi-account-changed", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("nomi-account-changed", refresh);
    };
  }, []);
  const choiceSession = status?.needsLibraryChoice
    ? status.account?.sessionId
    : undefined;
  useEffect(() => {
    // The rail owns the dialog; the compact avatar is mounted in the same shell.
    if (mobile) return;
    if (!choiceSession) {
      setSyncAction((action) => (action === "connect" ? undefined : action));
      return;
    }
    const showChoice = () => setSyncAction("connect");
    showChoice();
    window.addEventListener("nomi-choose-sync-library", showChoice);
    return () =>
      window.removeEventListener("nomi-choose-sync-library", showChoice);
  }, [mobile, choiceSession]);
  const signedIn = !!status?.account && status.phase !== "auth";
  const name = signedIn ? status.account!.email : t("Sign in to Nomi");
  const initials = signedIn ? name.trim().slice(0, 1).toLocaleUpperCase() : "";
  const avatar = (
    <span
      className={`profile-avatar${initials ? "" : " profile-avatar-placeholder"}`}
      aria-hidden="true"
    >
      {initials || (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="8" r="4" />
          <path d="M4.5 20a7.5 7.5 0 0 1 15 0v.5h-15Z" />
        </svg>
      )}
    </span>
  );
  return (
    <>
      <DropdownMenu.Root open={open} onOpenChange={setOpen}>
        <Tooltip
          label={name}
          hoverOnly
          side="right"
          disabled={
            mobile || open || pendingRequests > 0 || !!status?.signingIn
          }
        >
          <DropdownMenu.Trigger asChild>
            <button
              className={`profile-trigger ${mobile ? "mobile-profile" : "rail-profile"}`}
              aria-label={t("Account menu")}
              title={mobile ? name : undefined}
            >
              {avatar}
            </button>
          </DropdownMenu.Trigger>
        </Tooltip>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="dropdown-menu workspace-menu"
            side={mobile ? "bottom" : "right"}
            align="end"
            sideOffset={6}
            collisionPadding={10}
            aria-label={t("Account")}
            onKeyDown={(event) => {
              if (workspaceShortcut(event.nativeEvent, !!window.nomiDesktop))
                setOpen(false);
            }}
          >
            {signedIn ? (
              <div className="workspace-menu-identity">
                {avatar}
                <span className="workspace-menu-name">
                  <strong>{name}</strong>
                </span>
              </div>
            ) : (
              <DropdownMenu.Item
                className="workspace-menu-identity dropdown-item"
                disabled={loggingOut}
                onSelect={() => void signIn()}
              >
                {avatar}
                <span className="workspace-menu-name">
                  <strong>{name}</strong>
                </span>
              </DropdownMenu.Item>
            )}
            {signedIn && status.conflicts > 0 && (
              <DropdownMenu.Item
                className="dropdown-item"
                onSelect={() => setSyncAction("conflict")}
              >
                {t("Review changes")}
              </DropdownMenu.Item>
            )}
            <DropdownMenu.Separator className="workspace-menu-separator" />

            <DropdownMenu.Item
              className="dropdown-item"
              onSelect={() => navigate("settings")}
            >
              <Settings size={17} strokeWidth={1.7} />
              {t("Settings")}
              <kbd className="account-shortcut">{shortcutModifier()} ,</kbd>
            </DropdownMenu.Item>
            <DropdownMenu.Item className="dropdown-item" asChild>
              <a
                href={NOMI_REPOSITORY_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                <GitFork size={17} strokeWidth={1.7} />
                GitHub
                <ArrowUpRight
                  size={14}
                  className="account-shortcut"
                  aria-hidden="true"
                />
              </a>
            </DropdownMenu.Item>
            <HelpMenu />
            {signedIn && (
              <>
                <DropdownMenu.Separator className="workspace-menu-separator" />
                <DropdownMenu.Item
                  className="dropdown-item"
                  disabled={loggingOut}
                  onSelect={() => void logout()}
                >
                  <LogOut size={17} strokeWidth={1.7} />
                  {loggingOut ? t("Logging out…") : t("Log out")}
                </DropdownMenu.Item>
              </>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {syncAction && (
        <SyncActions
          key={status?.account?.sessionId}
          mode={syncAction}
          onClose={() => setSyncAction(undefined)}
        />
      )}
    </>
  );
}
