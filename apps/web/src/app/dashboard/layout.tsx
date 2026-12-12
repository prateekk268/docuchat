import type { ReactNode } from "react";

import { WorkspaceShell } from "@/components/workspace/workspace-shell";

/**
 * Shared by the chat (/dashboard) and documents (/dashboard/documents) pages, so
 * the workspace state survives moving between them. The proxy redirects
 * signed-out visitors to /login. Content is demo data for now.
 */
export default function DashboardLayout({ children }: { children: ReactNode }) {
  return <WorkspaceShell>{children}</WorkspaceShell>;
}
