import { LanguageProvider, useLanguage } from "./i18n/language";
import {
  initialWorkspaceRoute,
  lastRouteKey,
  validWorkspaceRoute,
} from "./components/workspace-route";
import { UpdateProvider } from "./update-context";
import {
  lazy,
  startTransition,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  createDemoWorkspace,
  decodeWorkspace,
  workspacePages,
  parseSettingsSection,
} from "@nomi/core";
import type { Workspace, WorkspacePage } from "@nomi/core";
import { getRuntimeInfo, readWorkspace, writeWorkspace } from "@nomi/platform";
import type { StoragePort } from "@nomi/platform";
import { WorkspaceContext } from "./workspace-context";
import { ChatGPTProvider } from "./chatgpt-context";
import { CanvasDocumentSession } from "./canvas/CanvasDocumentSession";
import { Shell } from "./components/Shell";
import { NotesWorkspace } from "./pages/NotesWorkspace";
import { useResolvedTheme } from "./use-resolved-theme";
const Settings = lazy(() =>
  import("./pages/Settings").then((m) => ({ default: m.Settings })),
);
const storage: StoragePort = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
  removeItem: (key) => window.localStorage.removeItem(key),
};
function currentPage(): WorkspacePage {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(lastRouteKey);
  } catch {
    /* Optional view preference. */
  }
  const route = initialWorkspaceRoute(location.hash, saved);
  if (location.hash !== route) history.replaceState(history.state, "", route);
  const candidate = location.hash
    .replace(/^#\/?/, "")
    .split("?")[0]
    ?.split("/")[0];
  return workspacePages.includes(candidate as WorkspacePage)
    ? (candidate as WorkspacePage)
    : "notes";
}
export function App() {
  return (
    <LanguageProvider>
      <Workbench />
    </LanguageProvider>
  );
}
function Workbench() {
  const { t } = useLanguage();
  const [loaded] = useState(() =>
    readWorkspace(storage, createDemoWorkspace, decodeWorkspace),
  );
  const [workspace, setWorkspace] = useState(loaded.value);
  const resolvedTheme = useResolvedTheme(workspace.theme);
  const [storageError, setStorageError] = useState(loaded.error);
  const dirty = useRef(false);
  const [page, setPage] = useState(currentPage);
  const [settingsSection, setSettingsSection] = useState(() =>
    parseSettingsSection(location.hash),
  );
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const navigate = useCallback((target: WorkspacePage) => {
    location.hash = `/${target}`;
  }, []);
  const notify = useCallback((message: string) => {
    clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = setTimeout(() => setToast(""), 6500);
  }, []);
  const update = useCallback((change: (current: Workspace) => Workspace) => {
    dirty.current = true;
    setWorkspace(change);
  }, []);
  useEffect(() => {
    const change = () => {
      const nextPage = currentPage();
      const route = validWorkspaceRoute(location.hash);
      try {
        if (route) localStorage.setItem(lastRouteKey, route);
      } catch {
        /* Optional view preference. */
      }
      // Keep the workspace visible while a lazy sidebar destination loads.
      if (nextPage === "canvas") startTransition(() => setPage(nextPage));
      else setPage(nextPage);
      setSettingsSection(parseSettingsSection(location.hash));
    };
    change();
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
  }, [resolvedTheme]);
  useEffect(() => {
    if (dirty.current && !loaded.error)
      setStorageError(writeWorkspace(storage, workspace));
  }, [workspace, loaded.error]);
  useEffect(() => {
    void getRuntimeInfo()
      .then((info) => {
        document.documentElement.dataset.runtime = info.kind;
        document.documentElement.dataset.platform = info.platform;
      })
      .catch(() => notify("Window controls may be limited."));
    return () => clearTimeout(toastTimer.current);
  }, [notify]);
  return (
    <UpdateProvider>
      <ChatGPTProvider>
        <CanvasDocumentSession>
          <WorkspaceContext.Provider
            value={{
              workspace,
              update,
              page,
              navigate,
              settingsSection,
              notify,
              storageError,
            }}
          >
            <a
              className="skip-link"
              href="#main-content"
              onClick={(event) => {
                event.preventDefault();
                document.getElementById("main-content")?.focus();
              }}
            >
              {t("Skip to content")}
            </a>
            <Shell>
              {(page === "canvas" || page === "notes") && (
                <NotesWorkspace page={page} />
              )}
              {page === "settings" && (
                <Suspense
                  fallback={
                    <div className="settings-content" aria-busy="true" />
                  }
                >
                  <Settings />
                </Suspense>
              )}
            </Shell>
            <div
              className={`toast ${toast ? "visible" : ""}`}
              role="status"
              aria-live="polite"
            >
              {toast}
            </div>
          </WorkspaceContext.Provider>
        </CanvasDocumentSession>
      </ChatGPTProvider>
    </UpdateProvider>
  );
}
