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
  SquarePen,
  PanelsTopLeft,
  FileText,
  Search,
  Menu,
  Sun,
  Moon,
  ArrowLeft,
  ArrowRight,
  PanelLeft,
  Settings,
} from "lucide-react";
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
import { useWorkspace, pageLabels } from "../workspace-context";
import { IconButton, Logo, Modal } from "./primitives";
import type { ReactNode, KeyboardEvent as ReactKeyboardEvent } from "react";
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
  { page: "canvas", icon: PanelsTopLeft },
] as const;
function AppNavigation({
  mobile = false,
  onNavigate,
}: {
  mobile?: boolean;
  onNavigate?: () => void;
}) {
  const { t } = useLanguage();
  const { page } = useWorkspace();
  return (
    <nav
      className={mobile ? "mobile-app-navigation" : "rail-destinations"}
      aria-label={t("Main navigation")}
    >
      {destinations.map(({ page: target, icon: Icon }) => (
        <Tooltip
          key={target}
          label={t(pageLabels[target])}
          side="right"
          hoverOnly
          disabled={mobile}
        >
          <a
            href={`#/${target}`}
            draggable={false}
            onDragStart={(event) => event.preventDefault()}
            className={`rail-button ${page === target ? "selected" : ""}`}
            aria-label={t(pageLabels[target])}
            aria-current={page === target ? "page" : undefined}
            onClick={onNavigate}
          >
            <Icon size={21} strokeWidth={1.7} />
            {mobile && <span>{t(pageLabels[target])}</span>}
          </a>
        </Tooltip>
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
      return recentNoteIds(LOCAL_WORKSPACE_PROFILE, library.id).flatMap(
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
                Icon: SquarePen,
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
  const {
    notify,
    resolvedTheme,
    update,
    page,
    navigate,
    storageError,
    settingsSection,
  } = useWorkspace();
  const desktop = !!window.nomiDesktop;
  const [actionTarget, setActionTarget] = useState<HTMLDivElement | null>(null);
  const [titleTarget, setTitleTarget] = useState<HTMLDivElement | null>(null);
  const drawerQuery = "(max-width: 899px)";
  const PageIcon =
    destinations.find((destination) => destination.page === page)?.icon ??
    Settings;
  useLayoutEffect(() => {
    document
      .getElementById("main-content")
      ?.scrollTo({ top: 0, behavior: "instant" });
  }, [page, settingsSection]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem("nomi.sidebar-collapsed") === "true";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("nomi.sidebar-collapsed", String(sidebarCollapsed));
    } catch {
      /* Session-only when storage is unavailable. */
    }
  }, [sidebarCollapsed]);
  const routeHistory = useWorkspaceHistory();
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => {
    const query = matchMedia(drawerQuery);
    const closeWideDrawer = () => {
      if (!query.matches) setMobileOpen(false);
    };
    closeWideDrawer();
    query.addEventListener("change", closeWideDrawer);
    return () => query.removeEventListener("change", closeWideDrawer);
  }, [drawerQuery]);
  const [searchIndex] = useState(() => new NoteSearchIndex());
  const [search, setSearch] = useState<"workspace" | "notes" | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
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
  const hint = (label: string, key: string | null) =>
    key ? label + " (" + formatShortcut(key) + ")" : label;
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
          if (matchMedia(drawerQuery).matches) setMobileOpen(!mobileOpen);
          else setSidebarCollapsed((value) => !value);
          break;
      }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [
    bindings,
    page,
    drawerQuery,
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
      <IconButton
        label={
          resolvedTheme === "light"
            ? t("Switch to dark theme")
            : t("Switch to light theme")
        }
        onClick={() =>
          update((w) => ({
            ...w,
            theme: resolvedTheme === "light" ? "dark" : "light",
          }))
        }
      >
        {resolvedTheme === "light" ? <Moon size={18} /> : <Sun size={18} />}
      </IconButton>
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
            title={hint(
              t(sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"),
              bindings.sidebar,
            )}
            aria-keyshortcuts={shortcutAria(bindings.sidebar)}
            aria-expanded={!sidebarCollapsed}
            aria-controls={
              page === "notes" ? "notes-library" : "workspace-sidebar"
            }
            onClick={() => setSidebarCollapsed((value) => !value)}
          >
            <PanelLeft size={18} />
          </IconButton>
        </span>
        <span className="mobile-menu">
          <IconButton
            label={t("Open navigation")}
            title={hint(t("Open navigation"), bindings.sidebar)}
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
        className={`app-shell ${sidebarCollapsed && page !== "settings" ? "sidebar-collapsed" : ""} ${desktop ? "desktop-shell" : "web-shell"} ${page === "notes" ? "notes-shell" : page === "canvas" ? "canvas-shell" : "settings-shell"}`}
      >
        {desktop && (
          <header className="window-toolbar">
            <div className="window-navigation">
              <span className="native-window-space" aria-hidden="true" />
              <IconButton
                label={t("Go back")}
                title={hint(t("Go back"), bindings.back)}
                aria-keyshortcuts={shortcutAria(bindings.back)}
                disabled={!routeHistory.canGoBack}
                onClick={routeHistory.back}
              >
                <ArrowLeft size={18} />
              </IconButton>
              <IconButton
                label={t("Go forward")}
                title={hint(t("Go forward"), bindings.forward)}
                aria-keyshortcuts={shortcutAria(bindings.forward)}
                disabled={!routeHistory.canGoForward}
                onClick={routeHistory.forward}
              >
                <ArrowRight size={18} />
              </IconButton>
              {navigationToggle}
            </div>
            <span className="window-toolbar-divider" aria-hidden="true" />
            <div className="workspace-title-slot" ref={setTitleTarget} />
            <div className="window-title workspace-title-fallback">
              {page !== "notes" && <PageIcon size={18} strokeWidth={1.7} />}
              <span>Nomi</span>
              <span className="breadcrumb-divider">/</span>
              <span>{t(pageLabels[page])}</span>
            </div>
            {toolbarActions}
          </header>
        )}
        <div className="workspace-body">
          <div className="tool-rail" aria-label={t("Workspace tools")}>
            <div className="rail-brand">
              <Logo small />
            </div>
            <AppNavigation />
            <span className="rail-separator" />
            <Tooltip label={t("Search")} side="right" hoverOnly>
              <button
                className="rail-button rail-search"
                aria-label={t("Search the workspace")}
                onClick={() => {
                  setSearch("workspace");
                }}
              >
                <Search size={20} />
              </button>
            </Tooltip>
            <div className="rail-footer">
              <UpdateIndicator />
              <ProfileMenu />
            </div>
          </div>
          <div className="workspace-panel">
            <aside className="sidebar" id="workspace-sidebar">
              {page === "settings" && <SettingsSidebar />}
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
                        <PageIcon size={18} strokeWidth={1.7} />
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
                <OpenNoteSearch.Provider value={() => setSearch("notes")}>
                  {children}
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
          <AppNavigation mobile onNavigate={() => setMobileOpen(false)} />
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
