import { useLanguage } from "../i18n/language";
import { useEffect, useState } from "react";
import { Check, Copy } from "../components/icons";
import { Button } from "../components/primitives";

export function MCPSettings() {
  const { t } = useLanguage();
  const request = window.nomiDesktop?.requestAutomationSettings;
  const [status, setStatus] =
    useState<Awaited<ReturnType<NonNullable<typeof request>>>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let active = true;
    request?.("status").then(
      (value) => {
        if (active) setStatus(value);
      },
      () => {
        if (active) setError(t("无法读取 MCP 设置，请重新打开此页面。"));
      },
    );
    return () => {
      active = false;
    };
  }, [request]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  async function action(
    method: "enabled" | "readOnly" | "copyConfig",
    value?: boolean,
  ) {
    if (!request || busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await request(method, value);
      setStatus(next);
      if (method === "copyConfig") setCopied(!next.cli?.problem);
    } catch {
      setError(
        method === "copyConfig"
          ? t("复制失败，请重试。")
          : t("设置未能更新，请重试。"),
      );
      try {
        setStatus(await request("status"));
      } catch {
        /* Keep the last known state. */
      }
    } finally {
      setBusy(false);
    }
  }
  if (!request) return <p>{t("请在桌面版 Nomi 中设置 MCP。")}</p>;
  return (
    <div aria-busy={busy}>
      <div className="setting-card">
        <div className="setting-row">
          <div>
            <strong>{t("启用 MCP")}</strong>
            <p>{t("允许本机 AI 工具访问 Nomi 文稿。")}</p>
          </div>
          <button
            className={`setting-switch ${status?.enabled ? "on" : ""}`}
            role="switch"
            aria-label={t("启用 MCP")}
            aria-checked={!!status?.enabled}
            disabled={!status || busy}
            onClick={() => void action("enabled", !status?.enabled)}
          >
            <span />
          </button>
        </div>
        <div className="setting-row">
          <div>
            <strong>{t("仅允许读取")}</strong>
            <p>{t("允许查看和搜索，不允许修改文稿。")}</p>
          </div>
          <button
            className={`setting-switch ${status?.readOnly ? "on" : ""}`}
            role="switch"
            aria-label={t("仅允许读取")}
            aria-checked={!!status?.readOnly}
            disabled={!status || busy}
            onClick={() => void action("readOnly", !status?.readOnly)}
          >
            <span />
          </button>
        </div>
        <div className="setting-row">
          <div>
            <strong>{t("连接配置")}</strong>
            <p>
              {status?.cli
                ? t(
                    "使用 {0} mcp，客户端的 PATH 需包含 ~/.local/bin。",
                    status.cli.command,
                  )
                : t("添加到支持 MCP 的客户端，使用时保持 Nomi 打开。")}
            </p>
          </div>
          <div className="setting-control">
            <Button
              disabled={busy || !status}
              onClick={() => void action("copyConfig")}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              <span aria-live="polite">
                {copied ? t("已复制") : t("复制配置")}
              </span>
            </Button>
          </div>
        </div>
      </div>
      {status?.cli?.problem && (
        <p role="alert">
          {status.cli.problem === "conflict"
            ? t(
                "~/.local/bin/{0} 已被占用。请移开同名文件后再复制。",
                status.cli.command,
              )
            : t(
                "无法安装 {0}。请检查 ~/.local/bin 的写入权限后再复制。",
                status.cli.command,
              )}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
