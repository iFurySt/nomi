import { createContext } from "react";

export const OpenNoteSearch = createContext<(() => void) | undefined>(
  undefined,
);
