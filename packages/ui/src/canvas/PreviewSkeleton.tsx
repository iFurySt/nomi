import { Skeleton, SkeletonGroup } from "../components/Skeleton";
import { useLanguage } from "../i18n/language";
import "./preview.css";

export function PreviewSkeleton({ code = false }: { code?: boolean }) {
  const { t } = useLanguage();
  return (
    <SkeletonGroup className="canvas-asset-loading" label={t("Loading…")}>
      <div className="pv-loading-lines">
        <Skeleton width="36%" height={12} />
        <Skeleton width="62%" height={10} />
      </div>
      {code && (
        <div className="pv-loading-lines pv-loading-code">
          <Skeleton width="45%" height={10} />
          <Skeleton width="68%" height={10} />
          <Skeleton width="52%" height={10} />
        </div>
      )}
    </SkeletonGroup>
  );
}
