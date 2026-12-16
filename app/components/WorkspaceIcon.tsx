const iconByRoute: Record<string, string> = {
  "/": "overview",
  "/merge": "merge",
  "/convert": "convert",
  "/edit": "edit",
  "/text-cleaner": "text-cleaner",
  "/metadata-cleaner": "metadata-cleaner",
  "/ocr": "ocr",
  "/rag": "rag",
  "/splitter": "splitter",
  "/inspector": "inspector",
  "/renamer": "renamer",
  "/compare": "compare",
  "/data": "data",
  "/images": "images",
  "/gif": "gif",
  "/tokens": "tokens",
  "/markdown": "convert",
};

export default function WorkspaceIcon({ href }: { href: string }) {
  const name = iconByRoute[href] ?? "overview";
  return (
    <span className="workspace-icon" aria-hidden="true">
      <img className="workspace-icon-light" src={`/branding/${name}-light.png`} alt="" width={64} height={64} draggable={false} />
      <img className="workspace-icon-dark" src={`/branding/${name}-dark.png`} alt="" width={64} height={64} draggable={false} />
    </span>
  );
}
