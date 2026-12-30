import { useLanguage } from "../i18n/language";
import { useCanvasDocument } from "../canvas/useCanvasDocument";
import { LOCAL_WORKSPACE_PROFILE } from "../canvas/workspaceIdentity";
import { createManuscript, focusNewNoteBody } from "../writing/create-note";
import { SearchResults, type SearchResult } from "./SearchResults";
import { NoteSearchIndex, type NoteMatch } from "../writing/note-search";
import { normalizeQuery, searchHistory } from "../writing/search-history";
import { openSearchMatch, afterReading } from "../writing/reveal-search";
import { recentNoteIds } from "../writing/recent-notes";
import { OpenNoteSearch } from "./note-search-context";
import { WorkspaceTitleTarget } from "./WorkspaceTitle";
import { Tooltip } from "./Tooltip";
import { UpdateIndicator } from "./UpdateIndicator";
import {
  Sidebar,
  NewNoteIcon,
  CanvasIcon,
  FileText,
  Search,
  Menu,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Settings,
} from "./icons";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  canSegmentQuery,
  workspacePages,
  type WorkspacePage,
} from "@nomi/core";
import {
  useWorkspace,
  pageLabels,
  SetSidebarCollapsed,
} from "../workspace-context";
import { IconButton, Modal } from "./primitives";
import type { ReactNode, KeyboardEvent as ReactKeyboardEvent } from "react";
import { useSidebarPeek } from "./useSidebarPeek";
import { useWorkspaceHistory } from "./useWorkspaceHistory";
import { ProfileMenu } from "./ProfileMenu";
import { SettingsSidebar } from "./SettingsSidebar";
import {
  workspaceShortcut,
  useShortcuts,
  watchShortcuts,
  visibleShortcuts,
  formatShortcut,
  shortcutAria,
} from "./workspace-shortcuts";
const destinations = [
  { page: "notes", icon: FileText },
  { page: "canvas", icon: CanvasIcon },
] as const;
function AppNavigation({ onNavigate }: { onNavigate: () => void }) {
  const { t } = useLanguage();
  const { page } = useWorkspace();
  return (
    <nav className="mobile-app-navigation" aria-label={t("Main navigation")}>
      {destinations.map(({ page: target, icon: Icon }) => (
        <a
          key={target}
          href={`#/${target}`}
          className={`rail-button ${page === target ? "selected" : ""}`}
          aria-current={page === target ? "page" : undefined}
          onClick={onNavigate}
        >
          <Icon size={21} />
          <span>{t(pageLabels[target])}</span>
        </a>
      ))}
    </nav>
  );
}
function WorkspaceSearch({
  searchIndex,
  notesOnly,
  onChoosePage,
  onCreate,
  onClose,
}: {
  searchIndex: NoteSearchIndex;
  notesOnly: boolean;
  onChoosePage: (page: WorkspacePage) => void;
  onCreate: () => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const { document: library, repository } = useCanvasDocument(
    LOCAL_WORKSPACE_PROFILE,
  );
  const { bindings } = useShortcuts();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const needle = normalizeQuery(query);
  const [segmented, setSegmented] = useState<{
    query: string;
    words: string[];
  }>();
  useEffect(() => {
    const tokenize = window.nomiDesktop?.searchWords;
    if (!tokenize || !canSegmentQuery(needle)) return;
    let current = true;
    void tokenize(needle)
      .then((words) => {
        if (current) setSegmented({ query: needle, words });
      })
      .catch(() => {
        /* Literal results remain available. */
      });
    return () => {
      current = false;
    };
  }, [needle]);
  const noteById = useMemo(
    () => new Map(library?.notes.map((note) => [note.id, note])),
    [library?.notes],
  );
  const history = useMemo(
    () => library && searchHistory(LOCAL_WORKSPACE_PROFILE, library.id),
    [library?.id],
  );
  const indexed = useMemo(() => {
    if (library) searchIndex.update(library);
    return searchIndex;
  }, [library, searchIndex]);
  const noteMatches = useMemo<NoteMatch[]>(() => {
    if (!library || !history) return [];
    if (!needle)
      return recentNoteIds(LOCAL_WORKSPACE_PROFILE, library.id, 5).flatMap(
        (id) => {
          const note = noteById.get(id);
          return note ? [{ note, score: 0, terms: [] }] : [];
        },
      );
    return indexed.search(library.notes, needle, history.boosts(needle));
  }, [library, history, needle, noteById, indexed]);
  const related = useMemo(() => {
    if (!library || !history || segmented?.query !== needle) return [];
    return indexed.related(
      library.notes,
      needle,
      segmented.words,
      noteMatches,
      history.boosts(needle),
    );
  }, [library, history, indexed, needle, noteMatches, segmented]);
  const { groups, matches } = useMemo(() => {
    const asResult = (match: NoteMatch): SearchResult => ({
      id: "note-" + match.note.id,
      title: match.note.title || t("未命名文稿"),
      detail: match.note.parentId
        ? noteById.get(match.note.parentId)?.title
        : undefined,
      Icon: FileText,
      match,
      choose: () => openSearchMatch(match),
    });
    const actions = {
      label: t("Quick actions"),
      items:
        library && "新文稿 新建文稿 new note".includes(needle)
          ? [
              {
                id: "action-new-note",
                title: t("新文稿"),
                Icon: NewNoteIcon,
                shortcut: formatShortcut(bindings["new-note"]),
                choose: onCreate,
              },
            ]
          : [],
    };
    const noteGroups = [
      {
        label: t("文稿"),
        items: noteMatches
          .filter((m) => !m.passage || m.preferred)
          .map(asResult),
      },
      {
        label: t("Body text"),
        items: noteMatches
          .filter((m) => m.passage && !m.preferred)
          .map(asResult),
      },
    ];
    const groups: { label: string; items: SearchResult[] }[] = [
      ...(needle ? [...noteGroups, actions] : [actions, ...noteGroups]),
      {
        label: t("Pages"),
        items: notesOnly
          ? []
          : workspacePages
              .filter((page) =>
                t(pageLabels[page]).toLocaleLowerCase().includes(needle),
              )
              .map((page) => ({
                id: page,
                title: t(pageLabels[page]),
                Icon:
                  destinations.find((item) => item.page === page)?.icon ??
                  Settings,
                choose: () => onChoosePage(page),
              })),
      },
      { label: t("Related notes"), items: related.map(asResult) },
    ];
    const matches = groups.flatMap(({ items }) => items);
    return { groups, matches };
  }, [
    library,
    bindings,
    needle,
    noteById,
    noteMatches,
    related,
    notesOnly,
    onChoosePage,
    onCreate,
    t,
  ]);
  const active = Math.min(index, matches.length - 1);
  const selected = matches[active];
  const keyboardMove = useRef(false);
  useLayoutEffect(() => {
    if (!keyboardMove.current) return;
    keyboardMove.current = false;
    if (selected)
      document
        .getElementById("workspace-result-" + selected.id)
        ?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const choose = useCallback(
    (position: number) => {
      const result = matches[position];
      if (needle && library && result.match) {
        const documentId = library.id;
        const id = result.match.note.id;
        searchHistory(LOCAL_WORKSPACE_PROFILE, documentId).choose(
          id,
          needle,
          position,
        );
        afterReading(id, () =>
          searchHistory(LOCAL_WORKSPACE_PROFILE, documentId).read(id, needle),
        );
      }
      result.choose();
      onClose();
    },
    [library, matches, needle, onClose],
  );
  function handleKey(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (
      !selected ||
      event.nativeEvent.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    if (event.key === "Enter") {
      event.preventDefault();
      choose(active);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next =
        (active + (event.key === "ArrowDown" ? 1 : -1) + matches.length) %
        matches.length;
      if (next === active) return;
      keyboardMove.current = true;
      setIndex(next);
    }
  }
  return (
    <>
      <input
        className="workspace-search-input"
        role="combobox"
        aria-expanded={true}
        aria-controls="workspace-search-results"
        aria-autocomplete="list"
        aria-activedescendant={
          selected ? "workspace-result-" + selected.id : undefined
        }
        aria-label={notesOnly ? t("搜索文稿") : t("Search workspace content")}
        placeholder={notesOnly ? t("搜索文稿…") : t("Search Nomi")}
        value={query}
        onKeyDown={handleKey}
        onChange={(event) => {
          setQuery(event.target.value);
          setIndex(0);
        }}
      />
      <SearchResults
        key={needle}
        groups={groups}
        active={active}
        repository={repository}
        onHighlight={setIndex}
        onChoose={choose}
        emptyLabel={notesOnly ? t("没有找到文稿") : t("No matches.")}
      />
    </>
  );
}
export function Shell({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  const { notify, page, navigate, storageError, settingsSection } = useWorkspace();
  const desktop = !!window.nomiDesktop;
  const [actionTarget, setActionTarget] = useState<HTMLDivElement | null>(null);
  const [titleTarget, setTitleTarget] = useState<HTMLDivElement | null>(null);
  const drawerQuery = "(max-width: 600px)";
  const returnPage = useRef<"canvas" | "notes">("notes");
  useLayoutEffect(() => {
    if (page !== "settings") returnPage.current = page;
  }, [page]);
  const PageIcon =
    destinations.find((destination) => destination.page === page)?.icon ??
    Settings;
  useLayoutEffect(() => {
    document
      .getElementById("main-content")
      ?.scrollTo({ top: 0, behavior: "instant" });
  }, [page, settingsSection]);
  const [manuallyCollapsed, setManuallyCollapsed] = useState(() => {
    try {
      return localStorage.getItem("nomi.sidebar-collapsed") === "true";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("nomi.sidebar-collapsed", String(manuallyCollapsed));
    } catch {
      /* Session-only when storage is unavailable. */
    }
  }, [manuallyCollapsed]);
  // A narrow window must not overwrite the user's saved choice. Opening the
  // library by hand overrides this fold until the next crossing into narrow.
  const [narrowWindow] = useState(() =>
    desktop ? matchMedia("(max-width: 720px)") : null,
  );
  const [autoCollapsed, setAutoCollapsed] = useState(!!narrowWindow?.matches);
  useLayoutEffect(() => {
    if (!narrowWindow) return;
    const resize = () => setAutoCollapsed(narrowWindow.matches);
    resize();
    narrowWindow.addEventListener("change", resize);
    return () => narrowWindow.removeEventListener("change", resize);
  }, [narrowWindow]);
  const sidebarCollapsed = manuallyCollapsed || autoCollapsed;
  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    setAutoCollapsed(false);
    setManuallyCollapsed(collapsed);
  }, []);
  const toggleSidebar = useCallback(
    () => setSidebarCollapsed(!sidebarCollapsed),
    [setSidebarCollapsed, sidebarCollapsed],
  );
  const routeHistory = useWorkspaceHistory();
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => {
    if (desktop) return;
    const query = matchMedia(drawerQuery);
    const closeWideDrawer = () => {
      if (!query.matches) setMobileOpen(false);
    };
    closeWideDrawer();
    query.addEventListener("change", closeWideDrawer);
    return () => query.removeEventListener("change", closeWideDrawer);
  }, [desktop, drawerQuery]);
  const [searchIndex] = useState(() => new NoteSearchIndex());
  const [search, setSearch] = useState<"workspace" | "notes" | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const sidebarPeek = useSidebarPeek(
    desktop && sidebarCollapsed && page !== "settings" && !search && !shortcutsOpen,
  );
  const data = useCanvasDocument(LOCAL_WORKSPACE_PROFILE);
  // Warm the first snapshot when idle. Subsequent edits are reconciled on open.
  useEffect(() => {
    const library = data.document;
    if (
      !library?.notes.length ||
      !searchIndex.empty ||
      !window.requestIdleCallback
    )
      return;
    const idle = window.requestIdleCallback(() => {
      if (searchIndex.empty) searchIndex.update(library);
    });
    return () => window.cancelIdleCallback(idle);
  }, [data.document, searchIndex]);
  const newNote = () => {
    try {
      const id = createManuscript(data, t("未命名文稿"));
      location.hash = "/notes?note=" + encodeURIComponent(id);
      focusNewNoteBody(id);
    } catch (error) {
      notify((error as Error).message);
    }
  };
  useEffect(watchShortcuts, []);
  const { bindings } = useShortcuts();
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      const action = workspaceShortcut(event, bindings);
      if (!action || (action === "sidebar" && page === "settings")) return;
      const editing =
        event.target instanceof HTMLElement &&
        !!event.target.closest(
          "input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox]",
        );
      // Preserve editor formatting and avoid changing a form behind a dialog.
      if (
        (action === "sidebar" && editing) ||
        (action === "sidebar" &&
          !mobileOpen &&
          document.querySelector('[role="dialog"],[role="alertdialog"]'))
      )
        return;
      if (
        action === "new-note" &&
        !search &&
        document.querySelector('[role="dialog"],[role="alertdialog"]')
      )
        return;
      event.preventDefault();
      if (event.repeat) return;
      setSearch(action === "search" && !search ? "workspace" : null);
      setShortcutsOpen(action === "help" ? !shortcutsOpen : false);
      setMobileOpen(false);
      switch (action) {
        case "new-note":
          newNote();
          break;
        case "settings":
          navigate("settings");
          break;
        case "back":
          routeHistory.back();
          break;
        case "forward":
          routeHistory.forward();
          break;
        case "sidebar":
          if (!desktop && matchMedia(drawerQuery).matches)
            setMobileOpen(!mobileOpen);
          else toggleSidebar();
          break;
      }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [
    bindings,
    page,
    desktop,
    drawerQuery,
    toggleSidebar,
    newNote,
    navigate,
    routeHistory,
    search,
    shortcutsOpen,
    mobileOpen,
  ]);
  const toolbarActions = (
    <div className="topbar-actions">
      <button
        className="search-trigger"
        onClick={() => {
          setSearch("workspace");
        }}
        aria-label={t("Search workspace")}
        aria-keyshortcuts={shortcutAria(bindings.search)}
      >
        <Search size={17} />
        <span>{t("Search")}</span>
        {bindings.search && <kbd>{formatShortcut(bindings.search)}</kbd>}
      </button>
      <UpdateIndicator />
      <ProfileMenu mobile />
      <div className="workspace-actions-slot" ref={setActionTarget} />
    </div>
  );
  const navigationToggle =
    page === "settings" ? null : (
      <>
        <span className="sidebar-toggle">
          <IconButton
            label={
              sidebarCollapsed ? t("Expand sidebar") : t("Collapse sidebar")
            }
            shortcut={bindings.sidebar}
            aria-expanded={!sidebarCollapsed}
            aria-controls="notes-library"
            onClick={toggleSidebar}
          >
            <Sidebar size={16} />
          </IconButton>
        </span>
        <span className="mobile-menu">
          <IconButton
            label={t("Open navigation")}
            shortcut={bindings.sidebar}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(true)}
          >
            <Menu size={19} />
          </IconButton>
        </span>
      </>
    );
  return (
    <WorkspaceTitleTarget.Provider
      value={{ title: titleTarget, actions: actionTarget }}
    >
      <div
        data-sidebar-peek={sidebarPeek || undefined}
        data-library-collapsed={sidebarCollapsed || undefined}
        className={`app-shell ${sidebarCollapsed && page !== "settings" ? "sidebar-collapsed" : ""} ${desktop ? "desktop-shell" : "web-shell"} ${page === "notes" ? "notes-shell" : page === "canvas" ? "canvas-shell" : "settings-shell"}`}
      >
        {desktop && (
          <header className="window-toolbar">
            <div className="window-navigation">
              <span className="native-window-space" aria-hidden="true" />
              {navigationToggle}
              <IconButton
                label={t("Go back")}
                shortcut={bindings.back}
                disabled={!routeHistory.canGoBack}
                onClick={routeHistory.back}
              >
                <ChevronLeft size={18} />
              </IconButton>
              <IconButton
                label={t("Go forward")}
                shortcut={bindings.forward}
                disabled={!routeHistory.canGoForward}
                onClick={routeHistory.forward}
              >
                <ChevronRight size={18} />
              </IconButton>
              {sidebarCollapsed && page !== "settings" && (
                <IconButton
                  className="icon-button window-new-note"
                  inert={sidebarPeek}
                  label={t("New note")}
                  shortcut={bindings["new-note"]}
                  onClick={newNote}
                >
                  <NewNoteIcon size={16} />
                </IconButton>
              )}
            </div>
            <span className="window-toolbar-divider" aria-hidden="true" />
            <div className="workspace-title-slot" ref={setTitleTarget} />
            <div className="window-title workspace-title-fallback">
              {page !== "notes" && <PageIcon size={18} />}
              <span>Nomi</span>
              <span className="breadcrumb-divider">/</span>
              <span>{t(pageLabels[page])}</span>
            </div>
            {toolbarActions}
          </header>
        )}
        <div className="workspace-body">
          <div className="sidebar-footer">
            <ProfileMenu />
            {page !== "settings" && window.nomiDesktop?.platform !== "darwin" && (
              <Tooltip
                label={t("Settings")}
                shortcut={
                  bindings.settings
                    ? formatShortcut(bindings.settings)
                    : undefined
                }
              >
                <a
                  href="#/settings"
                  aria-label={t("Settings")}
                  className="icon-button"
                >
                  <Settings size={17} />
                </a>
              </Tooltip>
            )}
          </div>
          <div className="workspace-panel">
            <aside className="sidebar" id="workspace-sidebar">
              {page === "settings" && (
                <>
                  <a
                    className="settings-return"
                    href={`#/${returnPage.current}`}
                  >
                    <ArrowLeft size={16} />
                    {t("Back to app")}
                  </a>
                  <SettingsSidebar />
                </>
              )}
            </aside>
            <div className="main-shell">
              {!desktop && (
                <header className="topbar">
                  <div className="topbar-left">
                    {navigationToggle}
                    <span
                      className="window-toolbar-divider"
                      aria-hidden="true"
                    />
                    <div
                      className="workspace-title-slot"
                      ref={setTitleTarget}
                    />
                    <div className="window-title workspace-title-fallback">
                      {page !== "notes" && (
                        <PageIcon size={18} />
                      )}
                      <span className="page-label">{t(pageLabels[page])}</span>
                    </div>
                  </div>
                  {toolbarActions}
                </header>
              )}
              {storageError && (
                <div className="storage-warning" role="alert">
                  {storageError}
                  <button onClick={() => navigate("settings")}>
                    {t("Open Settings")}
                  </button>
                </div>
              )}
              <main
                tabIndex={-1}
                id="main-content"
                className={`main-content ${page === "settings" ? "settings-main" : ""}`}
              >
                <OpenNoteSearch.Provider value={setSearch}>
                  <SetSidebarCollapsed.Provider value={setSidebarCollapsed}>
                    {children}
                  </SetSidebarCollapsed.Provider>
                </OpenNoteSearch.Provider>
              </main>
            </div>
          </div>
        </div>
        <Modal
          open={mobileOpen}
          onOpenChange={setMobileOpen}
          title={t("Navigation")}
          sheet
        >
          <AppNavigation onNavigate={() => setMobileOpen(false)} />
          {page === "settings" && (
            <SettingsSidebar onSelect={() => setMobileOpen(false)} />
          )}
        </Modal>
        <Modal
          open={!!search}
          onOpenChange={(open) => {
            if (!open) setSearch(null);
          }}
          title={search === "notes" ? t("搜索文稿") : t("Search")}
          className="workspace-search-dialog"
          overlayClassName="workspace-search-overlay"
          hideHeader
          initialFocus="input"
        >
          <WorkspaceSearch
            searchIndex={searchIndex}
            notesOnly={search === "notes"}
            onCreate={newNote}
            onChoosePage={navigate}
            onClose={() => setSearch(null)}
          />
          <footer className="search-footer">
            <button
              onClick={() => {
                setSearch(null);
                setShortcutsOpen(true);
              }}
            >
              {t("Shortcuts")}{" "}
              {bindings.help && <kbd>{formatShortcut(bindings.help)}</kbd>}
            </button>
          </footer>
        </Modal>
        <Modal
          open={shortcutsOpen}
          onOpenChange={setShortcutsOpen}
          title={t("Keyboard shortcuts")}
        >
          <dl className="shortcut-list">
            {visibleShortcuts()
              .filter(
                ({ action }) =>
                  bindings[action] &&
                  (page !== "settings" || action !== "sidebar"),
              )
              .map(({ action, label }) => (
                <div key={action}>
                  <dt>{t(label)}</dt>
                  <dd>
                    <kbd>{formatShortcut(bindings[action])}</kbd>
                  </dd>
                </div>
              ))}
            <div>
              <dt>{t("Close dialog or menu")}</dt>
              <dd>
                <kbd>Esc</kbd>
              </dd>
            </div>
          </dl>
          <a
            className="shortcut-settings-link"
            href="#/settings/shortcuts"
            onClick={() => setShortcutsOpen(false)}
          >
            {t("Edit shortcuts")}
          </a>
        </Modal>
      </div>
    </WorkspaceTitleTarget.Provider>
  );
}
