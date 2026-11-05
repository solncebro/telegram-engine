import type { Telegraf } from "telegraf";

interface CreateChatMessageObserverArgs {
  bot: Telegraf;
  chatIdList: readonly string[];
}

interface ChatMessageObserver {
  getLastMessageId: (chatId: string) => number | null;
  stop: () => void;
}

export type { ChatMessageObserver, CreateChatMessageObserverArgs };
