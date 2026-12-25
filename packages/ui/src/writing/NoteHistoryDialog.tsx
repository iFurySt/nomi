import { useEffect, useMemo, useState } from "react";
import { History, RefreshCw } from "../components/icons";
import type {
  NoteChange,
  NoteHistoryPage,
} from "../../../core/src/sync/settings";
import { Modal } from "../components/primitives";
import { useLanguage } from "../i18n/language";
import "./note-history.css";

const types: Record<string, string> = {
  title: "Note title",
  order: "Block order",
  image: "Image",
  file: "Attachment",
  interactive: "Interactive block",
  drawing: "Drawing",
  canvas: "Canvas",
  shape: "Shape",
  "note-reference": "Note link",
  markdown: "Text",
};
const actions = {
  add: "Added",
  remove: "Removed",
  edit: "Edited",
  replace: "Replaced",
  move: "Reordered",
};

function DiffLine({
  parts,
  added = false,
}: {
  parts: string[];
  added?: boolean;
}) {
  const Mark = added ? "ins" : "del";
  if (!parts.length) return null;
  return (
    <div className={added ? "history-added" : "history-removed"}>
      <span aria-hidden>{added ? "+" : "−"}</span>
      <div dir="auto">
        {parts.map((part, i) =>
          i % 2 && part ? <Mark key={i}>{part}</Mark> : part,
        )}
      </div>
    </div>
  );
}

function Change({ change }: { change: NoteChange }) {
  const { t } = useLanguage();
  return (
    <section className="history-change">
      <h4>
        {t(types[change.type] ?? "Block")}
        {change.position && <span> · {t("Block {0}", change.position)}</span>}
        <span> · {t(actions[change.action])}</span>
      </h4>
      {change.hunks.map((h) => (
        <div key={h.line} className="history-hunk">
          {change.type === "markdown" && <small>{t("Line {0}", h.line)}</small>}
          <DiffLine parts={h.before} />
          <DiffLine parts={h.after} added />
        </div>
      ))}
    </section>
  );
}

export function NoteHistoryDialog({
  id,
  title,
  onClose,
}: {
  id: string;
  title: string;
  onClose: () => void;
}) {
  const { t, language } = useLanguage();
  const [page, setPage] = useState<NoteHistoryPage>();
  const [selected, select] = useState<string>();
  const [query, setQuery] = useState<{ offset: number; cursor?: number }>({
    offset: 0,
  });
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    window.nomiDesktop!.requestSync!("noteHistory", { id, ...query })
      .then((raw) => {
        if (!active) return;
        const next = raw as NoteHistoryPage;
        setPage((old) =>
          query.offset && old && !next.unavailable
            ? {
                ...next,
                limited: old.limited || next.limited,
                changes: old.changes.concat(next.changes),
              }
            : next,
        );
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, query]);
  const groups = useMemo(() => {
    const map = new Map<string, NoteChange[]>();
    for (const c of page?.changes ?? []) {
      if (!map.has(c.at)) map.set(c.at, []);
      map.get(c.at)!.push(c);
    }
    for (const list of map.values())
      list.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    return [...map].sort(
      ([a], [b]) => Date.parse(b) - Date.parse(a) || b.localeCompare(a),
    );
  }, [page]);
  const [at, changes] =
    groups.find(([key]) => key === selected) ?? groups[0] ?? [];
  const date = new Intl.DateTimeFormat(language, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  const time = new Intl.DateTimeFormat(language, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const refresh = () => {
    select(undefined);
    setPage(undefined);
    setQuery({ offset: 0 });
  };
  const more = page?.next !== undefined && !error && (
    <button
      disabled={loading}
      onClick={() => {
        select(at);
        setQuery({ offset: page.next!, cursor: page.cursor });
      }}
    >
      {t(loading ? "Loading…" : "Load more changes")}
    </button>
  );
  const message = error
    ? "Could not load version history."
    : loading
      ? "Loading…"
      : page?.unavailable === "account"
        ? "Sign in and connect this library to view version history."
        : page?.unavailable === "unsynced"
          ? "This note hasn’t synced yet."
          : "No changes to show yet.";
  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("Version history")}
      description={title}
      className="note-history"
    >
      {!changes ? (
        <div className="history-state" role="status">
          <History size={26} />
          {t(message)}
          {error && !page && <button onClick={refresh}>{t("Retry")}</button>}
          {more}
        </div>
      ) : (
        <div className="history-layout">
          <nav aria-label={t("Version history")}>
            {groups.map(([key, items]) => {
              const when = new Date(key);
              const first = items[0];
              const hunk = first.hunks[0];
              const preview =
                hunk &&
                (hunk.after.join("").trim() || hunk.before.join("").trim());
              return (
                <button
                  key={key}
                  aria-current={key === at ? "true" : undefined}
                  onClick={() => select(key)}
                >
                  <time dateTime={key}>
                    {date.format(when)} · {time.format(when)}
                  </time>
                  <span>
                    {items.length > 1
                      ? t("{0} changes", items.length)
                      : preview ||
                        [
                          t(types[first.type] ?? "Block"),
                          t(actions[first.action]),
                        ].join(" · ")}
                  </span>
                </button>
              );
            })}
            {more}
          </nav>
          <div className="history-body" key={at} tabIndex={0}>
            <h3>
              {date.format(new Date(at))} · {time.format(new Date(at))}
            </h3>
            {changes.map((change, i) => (
              <Change key={i} change={change} />
            ))}
          </div>
        </div>
      )}
      {page && !page.unavailable && (
        <footer>
          <span role="status">
            {t(
              error
                ? "Could not load version history."
                : page.limited || page.next !== undefined
                  ? "Showing recent synced changes only"
                  : "Synced changes",
            )}
          </span>
          <button disabled={loading} onClick={refresh}>
            <RefreshCw size={13} />
            {t(error ? "Retry" : "Refresh")}
          </button>
        </footer>
      )}
    </Modal>
  );
}
