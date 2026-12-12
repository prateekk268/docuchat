import type { Metadata } from "next";

import { ChatPanel } from "@/components/workspace/chat-panel";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = {
  title: `Chat — ${siteConfig.name}`,
};

export default function ChatPage() {
  return <ChatPanel />;
}
