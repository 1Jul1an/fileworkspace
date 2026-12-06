"use client";

import { usePathname } from "next/navigation";
import { workspaceRoute } from "../lib/routes";
import { useEffect, useState } from "react";

type Theme = "light" | "dark";
type IconName = "grid" | "files" | "file-edit" | "file-text" | "file-code" | "book-open" | "sun" | "moon" | "shield" | "type" | "shield-check";

function Icon({ name }: { name: IconName }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const
  };

  switch (name) {
    case "grid":
      return <svg {...common}><rect x="3.5" y="3.5" width="7" height="7" /><rect x="13.5" y="3.5" width="7" height="7" /><rect x="3.5" y="13.5" width="7" height="7" /><rect x="13.5" y="13.5" width="7" height="7" /></svg>;
    case "files":
      return <svg {...common}><path d="M8 7.5h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2Z" /><path d="M9 4.5h8a2 2 0 0 1 2 2v1M4 10V6.5a2 2 0 0 1 2-2h3M9 12h7M9 16h7" /></svg>;
    case "file-edit":
      return <svg {...common}><path d="M13.5 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h5" /><path d="M13 3.5v5h5M13 3.5l5 5M9 13h3M9 17h2" /><path d="m15.5 17.5 4.8-4.8 1.5 1.5-4.8 4.8-2.2.7.7-2.2Z" /></svg>;
    case "file-text":
      return <svg {...common}><path d="M13.5 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9Z" /><path d="M13 3.5v5h6M9 13h6M9 17h6" /></svg>;
    case "file-code":
      return <svg {...common}><path d="M13.5 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9Z" /><path d="M13 3.5v5h6M10 13l-2 2 2 2M14 13l2 2-2 2" /></svg>;
    case "book-open":
      return <svg {...common}><path d="M12 7v14M12 7C9 4.5 5.5 4 3 5v14c2.5-1 6-.5 9 2M12 7c3-2.5 6.5-3 9-2v14c-2.5-1-6-.5-9 2" /></svg>;
    case "sun":
      return <svg {...common}><circle cx="12" cy="12" r="3.7" /><path d="M12 2.5v2M12 19.5v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2.5 12h2m15 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></svg>;
    case "moon":
      return <svg {...common}><path d="M20.2 15.3A8.4 8.4 0 0 1 8.7 3.8 8.7 8.7 0 1 0 20.2 15.3Z" /></svg>;
    case "shield":
    case "shield-check":
      return <svg {...common}><path d="M12 3 19 6v5.3c0 4.5-2.8 7.7-7 9.7-4.2-2-7-5.2-7-9.7V6l7-3Z" /><path d="m9 12 2 2 4-4" /></svg>;
    case "type":
      return <svg {...common}><path d="M4 6h16M12 6v14M8 20h8" /><path d="M7 6l1-2h8l1 2" /></svg>;
  }
}

const navigation: { href: string; label: string; icon: IconName }[] = [
  { href: "/", label: "Overview", icon: "grid" },
  { href: "/merge", label: "File Merger", icon: "files" },
  { href: "/edit", label: "PDF Editor", icon: "file-edit" },
  { href: "/markdown", label: "PDF to Markdown", icon: "file-text" },
  { href: "/convert", label: "File Converter", icon: "file-code" },
  { href: "/text-cleaner", label: "Text Cleaner", icon: "type" },
  { href: "/metadata-cleaner", label: "Metadata Cleaner", icon: "shield-check" },
  { href: "/renamer", label: "Batch File Renamer", icon: "type" },
  { href: "/compare", label: "Document Compare", icon: "file-text" },
  { href: "/data", label: "Data Converter", icon: "grid" },
  { href: "/splitter", label: "File Splitter", icon: "files" },
  { href: "/rag", label: "RAG Preprocessor", icon: "book-open" },
  { href: "/ocr", label: "OCR Studio", icon: "file-text" },
  { href: "/images", label: "Image Studio", icon: "file-edit" },
  { href: "/inspector", label: "File Inspector", icon: "shield-check" }
];

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = workspaceRoute(usePathname());
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    const stored = window.localStorage.getItem("file-workspace-theme") || window.localStorage.getItem("pdf-editor-theme");
    const initial: Theme = stored === "dark" ? "dark" : "light";
    setTheme(initial);
    document.documentElement.dataset.theme = initial;
  }, []);

  function toggleTheme() {
    const next: Theme = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem("file-workspace-theme", next);
  }

  return (
    <div className="app-frame" data-workspace-version="2.3.1">
      <aside className="app-sidebar">
        <a className="sidebar-brand" href="/" aria-label="FileWorkspace home">
          <span className="brand-mark"><Icon name="files" /></span>
          <span className="brand-copy"><strong>FILEWORKSPACE</strong><small>DOCUMENT TOOLS</small></span>
        </a>

        <div className="sidebar-section-label">WORKSPACE</div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {navigation.map((item) => {
            const active = pathname === item.href;
            return (
              <a key={item.href} href={item.href} className={`nav-link ${active ? "active" : ""}`} aria-current={active ? "page" : undefined}>
                <Icon name={item.icon} />
                <span>{item.label}</span>
              </a>
            );
          })}
        </nav>

        <div className="sidebar-spacer" />
        <div className="sidebar-local-note">
          <Icon name="shield" />
          <span><strong>Private by design</strong><small>Files stay on this device</small></span>
        </div>
        <button className="theme-toggle" type="button" onClick={toggleTheme} aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}>
          <Icon name={theme === "light" ? "moon" : "sun"} />
          <span>{theme === "light" ? "Dark appearance" : "Light appearance"}</span>
          <kbd>{theme === "light" ? "D" : "L"}</kbd>
        </button>
        <div className="sidebar-footer">FileWorkspace <span>·</span> v2.3.1</div>
      </aside>

      <div className="app-main">{children}</div>
    </div>
  );
}
