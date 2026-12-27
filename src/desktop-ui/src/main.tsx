import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "@/lib/i18n";
import App from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>
);

// Fade out the static HTML splash after 800ms minimum so the split-Z intro completes smoothly
const splash = document.getElementById("splash");
if (splash) {
  const elapsed = performance.now();
  const remaining = Math.max(0, 800 - elapsed);
  setTimeout(() => {
    splash.classList.add("hidden");
    setTimeout(() => splash.remove(), 380);
  }, remaining);
}
