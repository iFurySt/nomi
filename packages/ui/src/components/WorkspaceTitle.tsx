import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Pages own their title and actions; Shell owns their toolbar locations. */
export const WorkspaceTitleTarget = createContext<
  | {
      title: HTMLElement | null;
      actions: HTMLElement | null;
    }
  | undefined
>(undefined);

export function WorkspaceTitle({
  children,
  actions,
}: {
  children: ReactNode;
  actions?: ReactNode;
}) {
  const target = useContext(WorkspaceTitleTarget);
  // Standalone page hosts keep a local title; Shell waits for its toolbar refs.
  if (target === undefined)
    return (
      <>
        {children}
        {actions}
      </>
    );
  return (
    <>
      {target.title && createPortal(children, target.title)}
      {actions && target.actions && createPortal(actions, target.actions)}
    </>
  );
}
