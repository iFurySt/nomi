import type { InteractiveProgram, StudyState } from "@nomi/core";
import type { StoragePort } from "./storage";

// Profile, document and block identify a placement-independent progress slot.
// A source edit invalidates old state. Never use document source as a storage key.
function slot(scope: string) {
  return "nomi.learning.dil.v1:" + scope;
}
function revision({ source }: InteractiveProgram) {
  let hash = 2166136261;
  for (let i = 0; i < source.length; i++)
    hash = Math.imul(hash ^ source.charCodeAt(i), 16777619);
  return source.length + "-" + (hash >>> 0);
}
export function readLearningState(
  storage: StoragePort,
  scope: string,
  program: InteractiveProgram,
): { state: StudyState; error: string } {
  try {
    const text = storage.getItem(slot(scope));
    if (text === null) return { state: {}, error: "" };
    const saved = JSON.parse(text);
    if (
      !saved.state ||
      typeof saved.state !== "object" ||
      Array.isArray(saved.state)
    )
      throw Error();
    return {
      state: saved.revision === revision(program) ? saved.state : {},
      error: "",
    };
  } catch {
    return { state: {}, error: "保存的学习进度暂时无法读取，原内容已保留。" };
  }
}
export function saveLearningState(
  storage: StoragePort,
  scope: string,
  program: InteractiveProgram,
  state: StudyState,
) {
  try {
    const text = JSON.stringify({ revision: revision(program), state });
    if (text.length > 200000) throw Error();
    storage.setItem(slot(scope), text);
    return "";
  } catch {
    return "进度未能保存到本机。";
  }
}
