import { useEffect, useState } from "react";
import type { CanvasAsset } from "@nomi/core";
import { observeTableViewport } from "../writing/tableViewport";
import { useLanguage } from "../i18n/language";
import {
  readTableSample,
  type DelimitedFormat,
  type TableSample,
} from "./tableSample";

const attachTable = (element: HTMLDivElement | null) =>
  element ? observeTableViewport(element) : undefined;

export function DelimitedPreview({
  blob,
  meta,
  format,
  url,
  onError,
}: {
  blob: Blob;
  meta: CanvasAsset;
  format: DelimitedFormat;
  url: string;
  onError: (url: string) => void;
}) {
  const { t } = useLanguage();
  const [sample, setSample] = useState<TableSample>();
  useEffect(() => {
    let active = true;
    readTableSample(blob, format).then(
      (value) => {
        if (active) setSample(value);
      },
      () => {
        if (active) onError(url);
      },
    );
    return () => {
      active = false;
    };
  }, [blob, format, url, onError]);

  return (
    <div className="asset-table-preview" aria-busy={!sample}>
      {sample && (
        <>
          <div
            ref={attachTable}
            className="asset-table-scroll"
            data-canvas-scroll
            tabIndex={0}
            role="region"
            aria-label={meta.name}
          >
            <table aria-label={meta.name}>
              <thead>
                <tr>
                  {Array.from({ length: sample.columns }, (_, col) => (
                    <th key={col} scope="col">
                      {sample.rows[0][col]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sample.rows.slice(1).map((row, index) => (
                  <tr key={index}>
                    {Array.from({ length: sample.columns }, (_, col) => (
                      <td key={col}>{row[col]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {sample.partial && (
            <div className="asset-table-limit">
              {t("仅显示部分数据，下载原件可查看全部内容。")}
            </div>
          )}
        </>
      )}
    </div>
  );
}
