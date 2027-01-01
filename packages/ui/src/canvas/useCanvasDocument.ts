import { assetPreview, clearAssetPreviews } from "./assetPreview";
import { sameSyncSnapshot } from "./sameSyncSnapshot";
import { stableJSON } from "../../../core/src/sync/protocol";
import { automationContext, openAutomationNote } from "./automation-context";
import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  applyCanvasCommands,
  validateInteractiveEdits,
  imageTargets,
  replaceImages,
  MarkdownEdits,
  stampNoteEdits,
  type MarkdownChange,
  parseCanvasDocument,
  createCanvasDocument,
  type CanvasDocument,
  type NoteTitleChange,
  type CanvasCommand,
} from "@nomi/core";
import { createCanvasRepository, type CanvasAssetWrite } from "@nomi/platform";
import { createDebouncedFlush } from "./debouncedFlush";
import { documentIssue, type DocumentIssue } from "./documentIssue";

interface PendingSave {
  before?: CanvasDocument;
  document: CanvasDocument;
  text: Map<string, MarkdownChange> | null;
  rename?: NoteTitleChange;
  trashBoundary: boolean;
}

function useCanvasDocumentState(profile: string) {
  const repository = useMemo(() => createCanvasRepository(profile), [profile]);
  const [document, setDocument] = useState<CanvasDocument>();
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState<DocumentIssue>();
  const [checkFailed, setCheckFailed] = useState(false);
  const checkDisk = useRef<() => void>(() => {});
  const [recovery, setRecovery] = useState<"loading" | "failed" | "restored">();
  useEffect(() => {
    if (recovery !== "restored") return;
    const timer = setTimeout(() => setRecovery(undefined), 5000);
    return () => clearTimeout(timer);
  }, [recovery]);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [, renderHistory] = useState(0);
  const current = useRef<CanvasDocument | undefined>(undefined);
  const alive = useRef(false),
    base = useRef<number | null>(null),
    running = useRef(false);
  const textEdits = useRef<MarkdownEdits | undefined>(undefined);
  const pending = useRef<PendingSave[]>([]);
  const composing = useRef(false);
  const originals = useRef(new Map<string, CanvasAssetWrite>());
  const history = useRef<{
    undo: CanvasDocument[];
    redo: CanvasDocument[];
    group?: string;
  }>({ undo: [], redo: [] });
  const persistRef = useRef<(mode?: "scheduled" | "drain") => Promise<boolean>>(
    async () => true,
  );
  const requestedRevision = useRef(-1);
  const inFlight = useRef<Promise<boolean> | undefined>(undefined);
  const delayed = useMemo(
    () =>
      createDebouncedFlush(() => {
        void persistRef.current("scheduled");
      }),
    [repository],
  );
  const persist = (mode: "scheduled" | "drain" = "drain"): Promise<boolean> => {
    delayed.cancel();
    if (!pending.current.length) return Promise.resolve(true);
    // An automatic write owns only the revisions due when its timer fired.
    // Edits during I/O have their own debounce. A deadline or explicit flush
    // can extend the same writer, including while it is awaiting the host.
    requestedRevision.current =
      mode === "scheduled"
        ? Math.max(
            requestedRevision.current,
            pending.current.at(-1)!.document.revision,
          )
        : Infinity;
    if (inFlight.current) return inFlight.current;
    const operation = async () => {
      running.current = true;
      if (alive.current) setSaving(true);
      let retried = false;
      try {
        while (pending.current.length) {
          const {
            document: snapshot,
            text,
            rename,
            before,
          } = pending.current[0];
          const assets = [...originals.current.values()].filter((item) =>
            snapshot.assets.some((meta) => meta.id === item.asset.id),
          );
          try {
            await repository.save(
              snapshot,
              assets,
              base.current,
              text && text.size ? Array.from(text.values()) : undefined,
              text ? rename : undefined,
              before,
            );
            pending.current.shift();
            base.current = snapshot.revision;
            retried = false;
            if (alive.current) {
              setSaveError(undefined);
              setCheckFailed(false);
            }
            for (const a of assets) originals.current.delete(a.asset.id);
            if (snapshot.revision >= requestedRevision.current) break;
          } catch (error) {
            const issue = documentIssue(error);
            if (issue === "busy" && !retried) {
              retried = true;
              await new Promise((resolve) => setTimeout(resolve, 500));
              continue;
            }
            if (alive.current) setSaveError(issue);
            break;
          }
        }
      } finally {
        requestedRevision.current = -1;
        running.current = false;
        if (alive.current) {
          setSaving(false);
          setDirty(!!pending.current.length);
        }
      }
      return !pending.current.length;
    };
    inFlight.current = operation().finally(() => {
      inFlight.current = undefined;
    });
    return inFlight.current;
  };
  persistRef.current = persist;
  const queue = (
    doc: CanvasDocument,
    debounce = false,
    commands?: CanvasCommand[],
    before?: CanvasDocument,
  ) => {
    // Trash receipts are derived from consecutive durable snapshots. Keep both
    // sides of a deletion or restoration even when the writer is still busy.
    const trashBoundary = !!commands?.some(
      (c) =>
        c.type === "delete_note" ||
        c.type === "restore_note" ||
        c.type === "replace_image",
    );
    const writes = pending.current;
    const tail = writes[writes.length - 1];
    const merge =
      tail &&
      !tail.trashBoundary &&
      !trashBoundary &&
      !(running.current && writes.length === 1);
    const write: PendingSave = merge
      ? tail
      : {
          document: doc,
          before,
          text: new Map<string, MarkdownChange>(),
          trashBoundary,
        };
    // Once a structural change joins the queue we need a whole snapshot.
    if (!before) write.before = undefined;
    write.document = doc;
    if (commands?.length && commands.every((c) => c.type === "set_markdown")) {
      for (const c of commands)
        write.text?.set(c.id, {
          id: c.id,
          source: c.source,
          editedAt: c.editedAt,
        });
    } else if (
      commands?.length === 1 &&
      commands[0].type === "rename_note" &&
      (!write.rename || write.rename.id === commands[0].id)
    ) {
      const { id, title } = commands[0];
      write.rename = {
        id,
        title,
        editedAt: doc.notes.find((n) => n.id === id)?.editedAt,
      };
    } else write.text = null;
    if (!merge) writes.push(write);
    setDirty(true);
    if (debounce) delayed.schedule();
    else void persist("scheduled");
  };
  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    // StrictMode can dispose this subscription before its first microtask.
    void Promise.resolve()
      .then(() => (cancelled ? undefined : repository.load(undefined, true)))
      .then((saved) => {
        if (cancelled) return;
        const doc = saved ?? createCanvasDocument();
        base.current = saved?.revision ?? null;
        current.current = doc;
        setDocument(doc);
        if (!saved) queue(doc);
      })
      .catch((error) => {
        if (!cancelled) setLoadError((error as Error).message);
      });
    return () => {
      cancelled = true;
      alive.current = false;
      void persistRef.current();
    };
  }, [repository]);
  useEffect(() => {
    const flush = () => {
      void persistRef.current();
    };
    const visibility = () => {
      if (window.document.visibilityState === "hidden") flush();
    };
    const hostFlush = (event: Event) => {
      (
        event as CustomEvent<{ waitUntil: (p: Promise<boolean>) => void }>
      ).detail.waitUntil(persistRef.current());
    };
    const beforeAutoUpdate = (event: Event) => {
      if (composing.current || pending.current.length || running.current)
        event.preventDefault();
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (pending.current.length || running.current) {
        flush();
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("hashchange", flush);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("nomi-flush-documents", hostFlush);
    window.addEventListener("nomi-before-auto-update", beforeAutoUpdate);
    window.document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("hashchange", flush);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener("nomi-flush-documents", hostFlush);
      window.removeEventListener("nomi-before-auto-update", beforeAutoUpdate);
      window.document.removeEventListener("visibilitychange", visibility);
      delayed.cancel();
    };
  }, [delayed]);
  const acceptExternal = (saved: CanvasDocument) => {
    base.current = saved.revision;
    current.current = saved;
    setDocument(saved);
    history.current = { undo: [], redo: [] };
    renderHistory((n) => n + 1);
  };
  const ready = !!document;
  useEffect(() => {
    if (!repository.externalChanges || !ready) return;
    let cancelled = false,
      checking = false,
      failures = 0,
      nextCheck = 0;
    const refresh = async () => {
      if (
        checking ||
        composing.current ||
        !current.current ||
        pending.current.length ||
        running.current
      )
        return;
      checking = true;
      const before = current.current;
      const stillIdle = () =>
        !cancelled &&
        !composing.current &&
        current.current === before &&
        !pending.current.length &&
        !running.current;
      try {
        const saved = await repository.load(base.current ?? undefined);
        if (stillIdle()) {
          failures = nextCheck = 0;
          setCheckFailed(false);
          if (saved && saved.revision !== base.current) {
            acceptExternal(saved);
          }
        }
      } catch {
        // A failed poll is not a failed write. Never replace a newer edit's
        // status, and allow brief file replacements to settle silently.
        if (stillIdle() && ++failures >= 2) {
          setCheckFailed(true);
          nextCheck = Date.now() + Math.min(30000, 3000 * 2 ** (failures - 2));
        }
      } finally {
        checking = false;
      }
    };
    const onFocus = () => {
      void refresh();
    };
    checkDisk.current = onFocus;
    // Compare the first paint with the actual packages. The same guard as
    // focus/poll protects edits made while this background read is pending.
    void refresh();
    const timer = setInterval(() => {
      if (
        window.document.visibilityState === "visible" &&
        Date.now() >= nextCheck
      )
        void refresh();
    }, 1500);
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      checkDisk.current = () => {};
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [repository, ready]);
  const reloadFromDisk = async () => {
    if (!repository.backup || recovery === "loading" || running.current) return;
    delayed.cancel();
    if (inFlight.current) await inFlight.current;
    const before = current.current;
    if (!before || !pending.current.length) return;
    setRecovery("loading");
    try {
      // A queued pre-deletion draft can contain text absent from the latest view.
      const drafts = new Set([
        ...pending.current.map((write) => write.document),
        before,
      ]);
      const assets = [...originals.current.values()];
      for (const draft of drafts) await repository.backup(draft, assets);
      const saved = await repository.load();
      if (!saved) throw Error("磁盘文稿不存在，当前编辑已保留。");
      if (
        current.current !== before ||
        running.current ||
        !pending.current.length
      )
        throw Error("正在继续编辑，请暂停输入后重新读取。");
      pending.current = [];
      originals.current.clear();
      acceptExternal(saved);
      setDirty(false);
      setSaveError(undefined);
      setCheckFailed(false);
      setRecovery("restored");
    } catch {
      setRecovery(pending.current.length ? "failed" : undefined);
    }
  };
  const install = (
    doc: CanvasDocument,
    debounce = false,
    commands?: CanvasCommand[],
  ) => {
    const before =
      textEdits.current?.document === doc ? current.current : undefined;
    current.current = doc;
    setDocument(doc);
    queue(doc, debounce, commands, before);
    window.nomiDesktop?.notifySyncActivity?.();
  };
  const installEdit = (
    before: CanvasDocument,
    after: CanvasDocument,
    assets: CanvasAssetWrite[],
    commands?: CanvasCommand[],
    group?: string,
    debounce = false,
  ) => {
    if (commands?.length && commands.every((c) => c.type === "replace_image")) {
      const live = new Set(after.assets.map((a) => a.id));
      const retired = new Set(
        commands.map((c) => c.previous).filter((id) => !live.has(id)),
      );
      for (const { asset, blob } of assets) {
        if (asset.width && asset.height)
          assetPreview(viewRepository, after.id, asset).prime(blob, {
            width: asset.width,
            height: asset.height,
          });
      }
      for (const asset of before.assets) {
        if (retired.has(asset.id))
          assetPreview(viewRepository, before.id, asset).retire();
      }
      const undo = history.current.undo;
      const changes = imageTargets(commands);
      for (let i = undo.length - 1; i >= 0; i--) {
        const doc = undo[i];
        const applicable = doc.blocks.flatMap((block) => {
          const change = changes.get(block.id);
          return change &&
            (block.type === "image" || block.type === "file") &&
            block.asset === change.previous
            ? [change]
            : [];
        });
        if (applicable.length) undo[i] = replaceImages(doc, applicable);
        // A historical shared reference cannot be restored once its bytes go.
        if (undo[i].assets.some((a) => retired.has(a.id))) {
          undo.splice(0, i + 1);
          break;
        }
      }
    } else if (!group || history.current.group !== group) {
      history.current.undo.push(before);
      if (history.current.undo.length > 40) history.current.undo.shift();
    }
    history.current.group = group;
    history.current.redo = [];
    for (const asset of assets) originals.current.set(asset.asset.id, asset);
    install(after, debounce, commands);
    renderHistory((n) => n + 1);
    return after;
  };
  const edit = (
    commands: CanvasCommand[],
    group?: string,
    assets: CanvasAssetWrite[] = [],
    options: { debounce?: boolean } = {},
  ) => {
    const before = current.current;
    if (!before) throw Error("画布尚未载入。");
    const now = new Date().toISOString();
    let after: CanvasDocument;
    const textSession = () => {
      if (textEdits.current?.document !== before)
        textEdits.current = new MarkdownEdits(before, {
          reuseValidatedSize: true,
        });
      return textEdits.current;
    };
    if (commands.length === 1 && commands[0].type === "rename_note") {
      const { id, title } = commands[0];
      after = textSession().rename(id, title, now);
    } else if (
      commands.length === 1 &&
      commands[0].type === "set_image_caption"
    ) {
      const { id, caption } = commands[0];
      after = textSession().imageCaption(id, caption, now);
    } else if (
      commands.length === 1 &&
      commands[0].type === "set_connector_label"
    ) {
      after = textSession().connectorLabel(commands[0].id, commands[0].label);
    } else if (
      options.debounce &&
      !assets.length &&
      commands.length === 1 &&
      commands[0].type === "set_canvas"
    ) {
      after = textSession().sceneText(commands[0].block, now);
    } else if (commands.length === 1 && commands[0].type === "set_shape_text") {
      const { id, text } = commands[0];
      after = textSession().shapeText(id, text, now);
    } else if (
      group &&
      commands.length === 1 &&
      commands[0].type === "set_note_properties"
    ) {
      const { id, properties } = commands[0];
      after = textSession().properties(id, properties, now);
    } else if (
      commands.length === 1 &&
      commands[0].type === "set_record_text"
    ) {
      after = textSession().recordText(commands[0]);
    } else if (
      commands.length &&
      commands.length <= 600 &&
      commands.every((c) => c.type === "set_markdown")
    ) {
      const changes = commands.map((c) => ({ ...c, editedAt: now }));
      commands = changes;
      after = textSession().apply(before.revision + 1, changes);
    } else {
      textEdits.current = undefined;
      after = applyCanvasCommands(before, before.revision, commands);
      if (!commands.some((c) => c.type === "restore_note"))
        after = stampNoteEdits(before, after, now);
    }
    if (after === before) return before;
    return installEdit(
      before,
      after,
      assets,
      commands,
      group,
      options.debounce,
    );
  };
  const replace = (doc: CanvasDocument, expectedRevision: number) => {
    const before = current.current;
    if (!before || before.revision !== expectedRevision)
      throw Error("文档已改变，请重新打开 DSL 后再编辑。");
    if (doc.id !== before.id)
      throw Error("此处只能编辑当前文档，不能改变文档 ID。");
    validateInteractiveEdits(before, doc);
    for (const asset of doc.assets) {
      const previous = before.assets.find((a) => a.id === asset.id);
      if (
        !previous ||
        previous.sha256 !== asset.sha256 ||
        previous.bytes !== asset.bytes ||
        previous.mime !== asset.mime
      )
        throw Error("请先在画布中添加附件原件，再引用它。");
    }
    history.current.undo.push(before);
    history.current.redo = [];
    history.current.group = undefined;
    install({ ...doc, revision: before.revision + 1 });
    renderHistory((n) => n + 1);
  };
  const travel = (direction: "undo" | "redo") => {
    const doc = current.current,
      stack = history.current[direction];
    if (!doc || !stack.length) return;
    const next = stack.pop()!;
    history.current[direction === "undo" ? "redo" : "undo"].push(doc);
    history.current.group = undefined;
    const restored = { ...next, revision: doc.revision + 1 };
    // Markdown edits share all structure with the history entry, including extension fields.
    const sameStructure =
      (Object.keys(doc) as (keyof CanvasDocument)[]).every(
        (k) =>
          k === "revision" ||
          k === "blocks" ||
          (Object.hasOwn(next, k) && doc[k] === next[k]),
      ) &&
      Object.keys(doc).length === Object.keys(next).length &&
      doc.blocks.length === next.blocks.length;
    let commands: CanvasCommand[] | undefined;
    if (sameStructure) {
      commands = [];
      for (const [i, block] of next.blocks.entries()) {
        const previous = doc.blocks[i];
        if (block === previous) continue;
        if (
          block.type !== "markdown" ||
          previous.type !== "markdown" ||
          stableJSON({ ...block, source: "" }) !==
            stableJSON({ ...previous, source: "" })
        ) {
          commands = undefined;
          break;
        }
        commands.push({
          type: "set_markdown",
          id: block.id,
          source: block.source,
        });
      }
    }
    install(restored, false, commands);
    renderHistory((n) => n + 1);
  };
  // Host requests join the same live session and Undo stack as local editing.
  const automationSnapshot = useRef<
    { id: string; document: CanvasDocument } | undefined
  >(undefined);
  const automationHandler = useRef<
    (method: string, params: any) => Promise<unknown>
  >(async () => {});
  automationHandler.current = async (method, params) => {
    if (method === "snapshot") {
      if (composing.current)
        throw Error("EDITOR_BUSY: Finish the current input composition first.");
      if (!(await persistRef.current()))
        throw Error("SAVE_PENDING: Resolve the current save error first.");
      const doc = current.current;
      if (!doc) throw Error("SESSION_UNAVAILABLE: Document is still loading.");
      const id = crypto.randomUUID();
      automationSnapshot.current = { id, document: doc };
      return {
        document: doc,
        snapshotId: id,
        context: automationContext(
          doc,
          params.includeSelection,
          params.surroundingCharacters,
        ),
      };
    }
    if (method === "sync-ready" || method === "sync-apply") {
      const before = current.current;
      if (
        composing.current ||
        pending.current.length ||
        running.current ||
        !before ||
        before.revision !==
          (method === "sync-ready"
            ? params.revision
            : params.before?.revision) ||
        (method === "sync-apply" && !sameSyncSnapshot(before, params.before))
      )
        throw Error("EDITOR_BUSY: 正在编辑，稍后合并云端内容。");
      if (method === "sync-ready") return true;
      const commands: CanvasCommand[] | undefined = params.markdown?.map(
        ({ id, source }: { id: string; source: string }) => ({
          type: "set_markdown",
          id,
          source,
        }),
      );
      let after: CanvasDocument;
      if (params.markdown) {
        const edits =
          textEdits.current?.document === before
            ? textEdits.current
            : new MarkdownEdits(before, { reuseValidatedSize: true });
        after = edits.apply(before.revision + 1, params.markdown);
        textEdits.current = edits;
      } else {
        after = parseCanvasDocument(params.document);
      }
      if (after.id !== before.id || after.revision !== before.revision + 1)
        throw Error("云端文稿身份或本地版本无效。");
      // Whole-document Undo snapshots predate remote changes and cannot safely replay them.
      history.current = { undo: [], redo: [] };
      automationSnapshot.current = undefined;
      install(after, false, commands);
      renderHistory((n) => n + 1);
      if (!(await persistRef.current()))
        throw Error("云端内容尚未保存到本机，将保留同步队列重试。");
      return { revision: after.revision };
    }
    if (method === "decode-image") {
      // Validate with the same decoder used for editing. Electron nativeImage
      // can reject valid WebP bytes produced by Chromium itself.
      const blob = new Blob([params.bytes], { type: params.mime });
      try {
        const bitmap = await createImageBitmap(blob);
        bitmap.close();
        return true;
      } catch (error) {
        if (error instanceof DOMException && error.name === "InvalidStateError")
          return false;
        throw error;
      }
    }
    if (method === "encode-image") {
      const { encodeAutomationImage } = await import("./automation-image");
      return encodeAutomationImage(params.meta, params.bytes, params.operation);
    }
    if (method === "commit") {
      const before = current.current;
      if (
        composing.current ||
        !before ||
        before.revision !== params.expectedRevision ||
        automationSnapshot.current?.id !== params.snapshotId ||
        automationSnapshot.current?.document !== before
      )
        throw Error(
          "REVISION_CONFLICT: Editor changed since the MCP snapshot.",
        );
      const after = parseCanvasDocument(params.document);
      if (after.id !== before.id || after.revision !== before.revision + 1)
        throw Error("INVALID_COMMIT: Document identity or revision mismatch.");
      const assets: CanvasAssetWrite[] = [];
      for (const item of params.assets)
        assets.push({
          asset: item.asset,
          blob: new Blob([new Uint8Array(item.bytes)], {
            type: item.asset.mime,
          }),
        });
      installEdit(before, after, assets, params.compression);
      if (!(await persistRef.current()))
        throw Error(
          "SAVE_PENDING: Change is in the editor but not durably saved. Retry the SAME request after resolving the save error.",
        );
      return { revision: after.revision };
    }
    if (method === "open")
      return openAutomationNote(params.noteId, params.blockId);
    throw Error("Unknown automation session method.");
  };
  useEffect(() => {
    const bridge = window.nomiDesktop;

    const start = () => {
      composing.current = true;
      bridge?.notifySyncActivity?.();
    };
    const end = () => {
      composing.current = false;
    };
    window.addEventListener("compositionstart", start, true);
    window.addEventListener("compositionend", end, true);
    const unsubscribe =
      bridge?.replyAutomation &&
      bridge.onAutomationRequest?.(async (request) => {
        try {
          const value = await automationHandler.current(
            request.method,
            request.params,
          );
          bridge.replyAutomation!({ id: request.id, ok: true, value });
        } catch (error) {
          bridge.replyAutomation!({
            id: request.id,
            ok: false,
            error: error instanceof Error ? error.message : "Session failed",
          });
        }
      });
    return () => {
      unsubscribe?.();
      window.removeEventListener("compositionstart", start, true);
      window.removeEventListener("compositionend", end, true);
    };
  }, []);
  const viewRepository = useMemo(
    () => ({
      ...repository,
      asset: async (id: string, expectedHash?: string) =>
        originals.current.get(id)?.blob ?? repository.asset(id, expectedHash),
    }),
    [repository],
  );
  useEffect(() => () => clearAssetPreviews(viewRepository), [viewRepository]);
  return {
    document,
    current,
    repository: viewRepository,
    async restoreTrash(id: string) {
      if (!(await persistRef.current())) throw Error("请先保存当前改动。");
      const entry = await repository.readTrash(id);
      edit([{ type: "restore_note", entry }]);
      if (!(await persistRef.current()))
        throw Error("文稿尚未恢复到磁盘，请重试保存。");
    },
    async purgeTrash(id: string, deletedAt: number) {
      if (!(await persistRef.current())) throw Error("请先保存当前改动。");
      const purged = new Set(await repository.purgeTrash(id, deletedAt));
      // Undo/redo holds whole-library snapshots. Keep newer independent edits undoable.
      for (const stack of [history.current.undo, history.current.redo]) {
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i].notes.some((note) => purged.has(note.id))) {
            stack.splice(0, i + 1);
            break;
          }
        }
      }
      renderHistory((n) => n + 1);
    },
    loadError,
    saveError,
    checkFailed: checkFailed && !dirty && !saving,
    retryCheck: () => checkDisk.current(),
    recovery,
    canReloadFromDisk: !!repository.backup && saveError === "conflict",
    reloadFromDisk,
    saving,
    dirty,
    flush: () => persistRef.current("scheduled"),
    edit,
    replace,
    undo: () => travel("undo"),
    redo: () => travel("redo"),
    canUndo: !!history.current.undo.length,
    canRedo: !!history.current.redo.length,
    endGroup: () => {
      history.current.group = undefined;
    },
    retry: () => {
      void persistRef.current();
    },
  };
}

const CanvasDocumentContext = createContext<ReturnType<
  typeof useCanvasDocumentState
> | null>(null);
export type CanvasDocumentData = ReturnType<typeof useCanvasDocumentState>;
export function CanvasDocumentScope({
  value,
  children,
}: {
  value: CanvasDocumentData;
  children: ReactNode;
}) {
  return createElement(CanvasDocumentContext.Provider, { value }, children);
}
export function CanvasDocumentProvider({
  profile,
  children,
}: {
  profile: string;
  children: ReactNode;
}) {
  const data = useCanvasDocumentState(profile);
  return createElement(
    CanvasDocumentContext.Provider,
    { value: data },
    children,
  );
}
export function useCanvasDocument(_profile: string) {
  const data = useContext(CanvasDocumentContext);
  if (!data) throw Error("CanvasDocumentProvider is required.");
  return data;
}
