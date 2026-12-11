"use client";

import { AlertTriangle, FileText, Loader2, LogOut, MessageSquare, Plus, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Logo } from "@/components/landing/logo";
import { siteConfig } from "@/config/site";

import { useWorkspace } from "./workspace-provider";

export const CHAT_PATH = "/dashboard";
export const DOCUMENTS_PATH = "/dashboard/documents";

/** Chats only. Documents live on their own page, linked at the top. */
export function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const { state, dispatch, account, signingOut, signOut } = useWorkspace();
  const pathname = usePathname();
  const onChatPage = pathname === CHAT_PATH;
  const onDocumentsPage = pathname.startsWith(DOCUMENTS_PATH);
  const processing = state.documents.filter((d) => d.status === "processing").length;

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-5 pt-5">
        <span className="flex items-center gap-2 font-semibold text-slate-900">
          <Logo className="size-7" />
          {siteConfig.name}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
          <ShieldCheck className="size-3.5" aria-hidden="true" />
          Private
        </span>
      </div>

      <nav aria-label="Workspace" className="flex min-h-0 flex-1 flex-col px-3 pt-5">
        <Link
          href={CHAT_PATH}
          onClick={() => {
            dispatch({ type: "new_chat" });
            onNavigate();
          }}
          className="flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          <Plus className="size-4" aria-hidden="true" />
          New chat
        </Link>

        <Link
          href={DOCUMENTS_PATH}
          onClick={onNavigate}
          aria-current={onDocumentsPage ? "page" : undefined}
          className={navItemClass(onDocumentsPage, "mt-3")}
        >
          <FileText className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">Documents</span>
          {processing > 0 && (
            <Loader2 className="size-3.5 animate-spin text-amber-600" aria-label={`${processing} processing`} />
          )}
          <span className="rounded-full bg-slate-200/70 px-2 py-px text-xs font-medium text-slate-600">
            {state.documents.length}
          </span>
        </Link>

        <h2 className="mt-6 px-3 text-xs font-semibold tracking-wide text-slate-500 uppercase">Chats</h2>
        {state.conversations.length === 0 ? (
          <p className="px-3 pt-2 text-sm text-slate-500">No chats yet.</p>
        ) : (
          <ul className="mt-2 min-h-0 flex-1 space-y-0.5 overflow-y-auto pb-4">
            {state.conversations.map((conversation) => {
              const active = onChatPage && conversation.id === state.activeConversationId;
              return (
                <li key={conversation.id}>
                  <Link
                    href={CHAT_PATH}
                    onClick={() => {
                      dispatch({ type: "open_conversation", id: conversation.id });
                      onNavigate();
                    }}
                    aria-current={active ? "page" : undefined}
                    className={navItemClass(active)}
                  >
                    <MessageSquare className="size-4 shrink-0 self-start mt-0.5" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block truncate">{conversation.title}</span>
                      {conversation.scope.kind === "document" && (
                        <span className="mt-0.5 flex items-center gap-1 text-xs font-normal text-slate-500">
                          <FileText className="size-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">Only {conversation.scope.documentName}</span>
                        </span>
                      )}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      <div className="border-t border-slate-200 px-4 py-3">
        {account && !account.apiReachable && (
          <p className="mb-2 flex items-center gap-1.5 text-xs text-amber-700">
            <AlertTriangle className="size-3.5" aria-hidden="true" />
            Can&apos;t reach the DocuChat API.
          </p>
        )}
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-semibold text-indigo-700"
          >
            {initials(account?.email)}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm text-slate-700">
            {account?.email ?? <span className="text-slate-400">Loading…</span>}
          </span>
          <button
            type="button"
            onClick={signOut}
            disabled={signingOut}
            aria-label={signingOut ? "Signing out" : "Sign out"}
            title="Sign out"
            className="rounded-md p-2 text-slate-500 hover:bg-slate-200/60 hover:text-slate-900 disabled:opacity-60"
          >
            {signingOut ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <LogOut className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

/** The open item gets a solid indigo bar on the left so it's obvious which one you're in. */
function navItemClass(active: boolean, extra = ""): string {
  return `relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${extra} ${
    active
      ? "bg-indigo-50 font-medium text-indigo-900 before:absolute before:inset-y-1.5 before:left-0 before:w-1 before:rounded-full before:bg-indigo-600"
      : "text-slate-600 hover:bg-slate-200/50 hover:text-slate-900"
  }`;
}

function initials(email: string | null | undefined): string {
  if (!email) return "";
  const local = email.split("@")[0] ?? "";
  const parts = local.split(/[._-]+/).filter(Boolean);
  const letters = parts.length >= 2 ? `${parts[0]![0]}${parts[1]![0]}` : local.slice(0, 2);
  return letters.toUpperCase();
}
