"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import OverviewScreen from "../screens/OverviewScreen";
import { workspaceRoute, type WorkspaceRoute } from "../lib/routes";

// Every Next.js entry delegates to the same dispatcher. The visible tool and
// the sidebar use the same path, rather than a route-specific children slot.
const screens = {
  "/": OverviewScreen,
  "/merge": dynamic(() => import("../screens/MergeScreen")),
  "/edit": dynamic(() => import("../screens/EditScreen")),
  "/markdown": dynamic(() => import("../screens/ConvertScreen")),
  "/convert": dynamic(() => import("../screens/ConvertScreen")),
  "/text-cleaner": dynamic(() => import("../screens/TextCleanerScreen")),
  "/metadata-cleaner": dynamic(() => import("../screens/MetadataCleanerScreen")),
  "/renamer": dynamic(() => import("../screens/RenamerScreen")),
  "/compare": dynamic(() => import("../screens/CompareScreen")),
  "/data": dynamic(() => import("../screens/DataScreen")),
  "/splitter": dynamic(() => import("../screens/SplitterScreen")),
  "/rag": dynamic(() => import("../screens/RagScreen")),
  "/ocr": dynamic(() => import("../screens/OcrScreen")),
  "/images": dynamic(() => import("../screens/ImageScreen")),
  "/inspector": dynamic(() => import("../screens/InspectorScreen")),
  "/gif": dynamic(() => import("../screens/GifScreen")),
  "/tokens": dynamic(() => import("../screens/TokenScreen")), 
} satisfies Record<WorkspaceRoute, React.ComponentType>;

export default function WorkspaceRouter() {
  const route = workspaceRoute(usePathname());
  if (!route) return <main className="app-shell" data-route="not-found"><section className="page-workspace"><div><h1>Tool not found</h1><a href="/">Return to overview</a></div></section></main>;
  const Screen = screens[route];
  return <Screen key={route} />;
}
