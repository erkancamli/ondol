import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/bricolage-grotesque/standard.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "./styles.css";
import { registerApp } from "./lib/install";
import { loadLang } from "./lib/i18n";

try {
  const t = JSON.parse(localStorage.getItem("ondol.theme") ?? "\"dark\"");
  document.documentElement.dataset.theme = t === "light" ? "light" : "dark";
} catch {
  document.documentElement.dataset.theme = "dark";
}

const root = document.getElementById("root")!;
let framed = false;
try { framed = window.top !== window.self; } catch { framed = true; }
if (framed) {
  // Ondol never runs inside another site's frame, so a hidden overlay cannot trick clicks.
  root.innerHTML = '<div class="framed"><h1>Ondol</h1><p>For your safety Ondol does not run inside other websites. Open <a href="https://ondol.fun" target="_blank" rel="noopener noreferrer">ondol.fun</a> directly.</p></div>';
} else {
  registerApp();
  // On narrow screens ".table.stack" rows become cards; each cell needs its column name.
  const label = () => {
    for (const table of document.querySelectorAll<HTMLTableElement>("table.stack")) {
      const heads = [...table.querySelectorAll("thead th")].map((th) => th.textContent?.trim() ?? "");
      for (const tr of table.querySelectorAll("tbody tr")) {
        [...tr.children].forEach((td, i) => { if (heads[i] && td.getAttribute("data-label") !== heads[i]) td.setAttribute("data-label", heads[i]!); });
      }
    }
  };
  let queued = false;
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; label(); }); } }).observe(root, { childList: true, subtree: true });
  // The dictionary loads before the app modules so text built at import time is translated.
  loadLang().catch(() => {}).then(() => import("./App")).then(({ default: App }) => {
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
}
