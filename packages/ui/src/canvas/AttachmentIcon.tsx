import {
  FileSpreadsheet,
  FileArchive,
  FileAudio,
  FileCode,
  FileVideo,
  FileText,
  FileImage,
  Presentation,
  MapPin,
} from "lucide-react";
import "./attachment-icon.css";

function fileIcon(kind: string) {
  switch (kind) {
    case "CSV":
    case "TSV":
    case "xlsx":
      return [FileSpreadsheet, "green"] as const;
    case "pdf":
      return [FileText, "red"] as const;
    case "pptx":
      return [Presentation, "orange"] as const;
    case "zip":
    case "7z":
      return [FileArchive, "orange"] as const;
    case "audio":
      return [FileAudio, "purple"] as const;
    case "video":
      return [FileVideo, "purple"] as const;
    case "image":
      return [FileImage, "purple"] as const;
    case "geo":
      return [MapPin, "green"] as const;
    case "json":
    case "code":
      return [FileCode, "blue"] as const;
    default:
      return [FileText, kind ? "blue" : "neutral"] as const;
  }
}

export function AttachmentIcon({
  kind,
  small,
}: {
  kind?: string;
  small?: boolean;
}) {
  const [Icon, color] = fileIcon(kind ?? "");
  return (
    <span className="attachment-icon" data-tone={color} aria-hidden="true">
      <Icon size={small ? 16 : 22} strokeWidth={1.8} />
    </span>
  );
}
