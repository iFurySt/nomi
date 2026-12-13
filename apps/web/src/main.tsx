import React from "react";
import ReactDOM from "react-dom/client";
import { App, TranslationPanel } from "@nomi/ui";
import "@nomi/ui/styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {window.nomiTranslation ? (
      <TranslationPanel bridge={window.nomiTranslation} />
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
