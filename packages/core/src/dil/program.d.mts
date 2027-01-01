export interface InteractiveProgram {
  source: string;
}
export type StudyState = Record<string, unknown>;
export interface DilNode {
  name: string;
  props: Record<string, unknown>;
  children: (string | DilNode)[];
  raw?: string;
}
export function parseInteractiveProgram(input: unknown): InteractiveProgram;
export function prepareDil(program: InteractiveProgram): unknown;
export function initialDilNodes(
  program: InteractiveProgram,
): (string | DilNode)[];
export function hasInteraction(program: InteractiveProgram): boolean;
