import { createContext } from "react";

export const OpenNoteSearch = createContext<
  ((scope: "notes" | "workspace") => void) | undefined
>(undefined);
