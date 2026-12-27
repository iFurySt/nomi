import { useLayoutEffect, useState } from "react";

export function useBlobUrl(blob?: Blob) {
  const [url, setUrl] = useState("");
  useLayoutEffect(() => {
    if (!blob) {
      setUrl("");
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}
