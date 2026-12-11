"use client";

import { Menu } from "lucide-react";
import { useLayoutEffect, useState, type ReactNode } from "react";

import { Logo } from "@/components/landing/logo";
import { siteConfig } from "@/config/site";

import { Sidebar } from "./sidebar";
import { WorkspaceProvider } from "./workspace-provider";

/** Layout for every /dashboard page: chats sidebar on the left, the page on the right. */
export function WorkspaceShell({ children }: { children: ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Close the mobile drawer when Next.js hides the dashboard.
  useLayoutEffect(() => {
    return () => setSidebarOpen(false);
  }, []);

  return (
    <WorkspaceProvider>
      <div className="flex h-dvh overflow-hidden">
        {sidebarOpen && (
          <div
            aria-hidden="true"
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 z-30 bg-slate-900/30 md:hidden"
          />
        )}
        <aside
          aria-label="Chats"
          className={`${
            sidebarOpen ? "fixed inset-y-0 left-0 z-40 flex shadow-xl" : "hidden"
          } w-72 shrink-0 flex-col border-r border-slate-200 bg-slate-50 md:static md:flex md:shadow-none`}
        >
          <Sidebar onNavigate={() => setSidebarOpen(false)} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2 md:hidden">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100"
            >
              <Menu className="size-5" aria-hidden="true" />
            </button>
            <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Logo className="size-6" />
              {siteConfig.name}
            </span>
          </div>
          <div className="min-h-0 flex-1">{children}</div>
        </div>
      </div>
    </WorkspaceProvider>
  );
}
