import { SettingGroup } from "./SettingGroup";
import { useLanguage } from "../i18n/language";
import { useEffect, useRef, useState } from "react";
import { Search } from "../components/icons";
import type { TrashItem } from "@nomi/core";
import { useCanvasDocument } from "../canvas/useCanvasDocument";
import { LOCAL_WORKSPACE_PROFILE } from "../canvas/workspaceIdentity";
import { Button, Modal } from "../components/primitives";

export function TrashSettings() {
  const { t, language } = useLanguage();
  const data = useCanvasDocument(LOCAL_WORKSPACE_PROFILE);
  const [items, setItems] = useState<TrashItem[]>();
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [confirm, setConfirm] = useState<TrashItem>();
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const repository = data.repository;
  useEffect(() => {
    if (data.saving) return;
    let current = true;
    repository
      .listTrash()
      .then((entries) => {
        if (current)
          setItems(entries.sort((a, b) => b.deletedAt - a.deletedAt));
      })
      .catch((e) => {
        if (current) setError((e as Error).message);
      });
    return () => {
      current = false;
    };
  }, [repository, reload, data.document?.revision, data.saving]);
  async function apply(item: TrashItem, purge: boolean) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    setConfirm(undefined);
    try {
      if (purge) await data.purgeTrash(item.id, item.deletedAt);
      else await data.restoreTrash(item.id);
      setItems((previous) => previous?.filter((row) => row.id !== item.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReload((n) => n + 1);
      setBusy(false);
      working.current = false;
    }
  }
  const matches = items?.filter((item) =>
    (item.title || t("未命名文稿"))
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  );
  return (
    <SettingGroup className="settings-trash" title={t("已删除的文稿")}>
      <label className="search-field trash-search">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          placeholder={t("搜索已删除的文稿")}
          aria-label={t("搜索已删除的文稿")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {error && (
        <div role="alert">
          {error}{" "}
          <Button
            onClick={() => {
              setError("");
              setReload((n) => n + 1);
            }}
          >
            {t("刷新")}
          </Button>
        </div>
      )}
      {matches?.length ? (
        <ul>
          {matches.map((item) => {
            const title = item.title || t("未命名文稿");
            return (
              <li key={item.id}>
                <div className="trash-note">
                  <strong>{title}</strong>
                  <small>
                    {new Date(item.deletedAt).toLocaleString(language, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                    {item.count > 1 && t(" · 含 {0} 篇子文稿", item.count - 1)}
                  </small>
                </div>
                <div className="trash-actions">
                  <Button
                    disabled={busy || !data.document}
                    aria-label={t("恢复「{0}」", title)}
                    onClick={() => void apply(item, false)}
                  >
                    {t("恢复")}
                  </Button>
                  <Button
                    disabled={busy}
                    className="trash-purge"
                    aria-label={t("彻底删除「{0}」", title)}
                    onClick={() => setConfirm(item)}
                  >
                    {t("彻底删除")}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        !error && (
          <p role="status">
            {!items
              ? t("正在读取…")
              : items.length
                ? t("没有匹配的文稿")
                : t("回收站为空")}
          </p>
        )
      )}
      <Modal
        open={!!confirm}
        onOpenChange={(open) => {
          if (!open) setConfirm(undefined);
        }}
        title={t("彻底删除文稿？")}
        initialFocus=".trash-cancel"
      >
        <p>
          「{confirm?.title || t("未命名文稿")}」
          {confirm &&
            confirm.count > 1 &&
            t("及其中的 {0} 篇子文稿", confirm.count - 1)}
          {t("将从回收站移除。此操作无法撤销。")}
        </p>
        <div className="trash-confirm-actions">
          <Button
            className="trash-cancel"
            onClick={() => setConfirm(undefined)}
          >
            {t("取消")}
          </Button>
          <Button
            className="trash-purge"
            onClick={() => confirm && void apply(confirm, true)}
          >
            {t("彻底删除")}
          </Button>
        </div>
      </Modal>
    </SettingGroup>
  );
}
