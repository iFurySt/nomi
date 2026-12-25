import { Check, CircleAlert, FolderSync } from "../components/icons";
import { useLanguage } from "../i18n/language";
import type { CanvasDocumentData } from "./useCanvasDocument";
import "./document-notice.css";

export function DocumentNotice({
  data,
  className,
}: {
  data: CanvasDocumentData;
  className: string;
}) {
  const { t } = useLanguage();
  const { saveError, checkFailed, recovery } = data;
  if (!saveError && !checkFailed && recovery !== "restored") return null;
  const Icon = saveError ? CircleAlert : checkFailed ? FolderSync : Check;
  const busy = data.saving || recovery === "loading";
  function label() {
    if (!saveError)
      return checkFailed ? t("暂时无法检查本机更改") : t("原编辑已备份");
    if (recovery === "loading") return t("正在备份草稿…");
    if (data.saving) return t("正在保存…");
    if (recovery === "failed") return t("未能重新读取，草稿仍未保存");
    switch (saveError) {
      case "conflict":
        return t("本机文件已更改，编辑尚未保存");
      case "space":
        return t("空间不足，尚未保存");
      case "permission":
        return t("没有写入权限，尚未保存");
      default:
        return t("更改尚未保存");
    }
  }
  return (
    <div
      className={className + " document-notice"}
      role={saveError ? "alert" : "status"}
    >
      <span>
        <Icon aria-hidden size={15} />
        {label()}
      </span>
      {saveError ? (
        <>
          <button type="button" disabled={busy} onClick={data.retry}>
            {t("重试保存")}
          </button>
          {data.canReloadFromDisk && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void data.reloadFromDisk()}
            >
              {t("备份草稿并重新读取")}
            </button>
          )}
        </>
      ) : (
        checkFailed && (
          <button type="button" onClick={data.retryCheck}>
            {t("重新检查")}
          </button>
        )
      )}
    </div>
  );
}
