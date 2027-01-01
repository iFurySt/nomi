import type { ReactElement } from "react";
import type { StudyState } from "../../../core/src/dil/program.mjs";
export function Document(props: {
  program: unknown;
  id: string;
  host: Record<string, (value: string) => void>;
  state?: StudyState;
  onChange?: (next: (old: StudyState) => StudyState) => void;
}): ReactElement;
