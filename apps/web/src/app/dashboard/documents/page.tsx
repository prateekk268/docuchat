import type { Metadata } from "next";

import { DocumentsPanel } from "@/components/workspace/documents-panel";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = {
  title: `Documents — ${siteConfig.name}`,
};

export default function DocumentsPage() {
  return <DocumentsPanel />;
}
