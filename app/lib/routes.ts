export const routes = ["/", "/merge", "/edit", "/markdown", "/convert", "/text-cleaner", "/metadata-cleaner", "/renamer", "/compare", "/data", "/splitter", "/rag", "/ocr", "/images", "/inspector", "/gif"] as const;
export type WorkspaceRoute = (typeof routes)[number];
export function workspaceRoute(pathname: string | null): WorkspaceRoute | null {
  const normalized = (pathname || "/").replace(/\/+$/, "") || "/";
  return routes.find(route => route === normalized) ?? null;
}
