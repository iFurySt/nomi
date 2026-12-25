import { HintButton } from "../components/Tooltip";
import { useLanguage } from "../i18n/language";
import { useEffect, useState } from "react";
import { Copy, Check } from "../components/icons";
export function CodeCopy({ source }: { source: string }) {
  const { t } = useLanguage();
  const [status, setStatus] = useState<"copied" | "error">();
  useEffect(() => setStatus(undefined), [source]);
  useEffect(() => {
    if (status !== "copied") return;
    const timer = setTimeout(() => setStatus(undefined), 1800);
    return () => clearTimeout(timer);
  }, [status]);
  return (
    <HintButton
      type="button"
      className="code-copy"
      contentEditable={false}
      aria-label={t("复制代码")}
      title={
        status === "copied"
          ? t("已复制")
          : status === "error"
            ? t("复制失败，请重试")
            : t("复制代码")
      }
      data-copied={status === "copied" || undefined}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        void navigator.clipboard
          .writeText(source)
          .then(() => setStatus("copied"))
          .catch(() => setStatus("error"));
      }}
    >
      {status === "copied" ? <Check size={15} /> : <Copy size={15} />}
    </HintButton>
  );
}
