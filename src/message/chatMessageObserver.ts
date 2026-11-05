import type { Telegram } from "telegraf";

import type { ChatMessageObserver, CreateChatMessageObserverArgs } from "../types/chatMessageObserver.types";

const readField = (value: unknown, field: string): unknown => {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }

  return Reflect.get(value, field);
};

const createChatMessageObserver = (args: CreateChatMessageObserverArgs): ChatMessageObserver => {
  const allowedChatIdSet = new Set(args.chatIdList);
  const lastMessageIdByChatId = new Map<string, number>();
  const observedClientSet = new WeakSet<Telegram>();
  let isStopped = false;

  /** A deleted last message must not stay "last": whoever reads it would point at a message that is gone. */
  const forgetDeleted = (method: string, payload: unknown): void => {
    const chatId = readField(payload, "chat_id");

    if (typeof chatId !== "number" && typeof chatId !== "string") {
      return;
    }

    const chatKey = String(chatId);
    const lastMessageId = lastMessageIdByChatId.get(chatKey);
    const deletedIdList = method === "deleteMessage" ? [readField(payload, "message_id")] : readField(payload, "message_ids");

    if (lastMessageId !== undefined && Array.isArray(deletedIdList) && deletedIdList.includes(lastMessageId)) {
      lastMessageIdByChatId.delete(chatKey);
    }
  };

  const observeResult = (method: string, payload: unknown, result: unknown): void => {
    if (!isStopped && (method === "deleteMessage" || method === "deleteMessages")) {
      forgetDeleted(method, payload);

      return;
    }

    if (isStopped || (!method.startsWith("send") && !["copyMessage", "copyMessages", "forwardMessage", "forwardMessages"].includes(method))) {
      return;
    }

    const itemList: unknown[] = Array.isArray(result) ? result : [result];

    for (const item of itemList) {
      const messageId = readField(item, "message_id");
      const chatId = readField(readField(item, "chat"), "id") ?? readField(payload, "chat_id");

      if (typeof messageId !== "number" || !Number.isSafeInteger(messageId) || messageId <= 0 || (typeof chatId !== "number" && typeof chatId !== "string")) {
        continue;
      }

      const chatKey = String(chatId);

      if (allowedChatIdSet.has(chatKey)) {
        lastMessageIdByChatId.set(chatKey, Math.max(lastMessageIdByChatId.get(chatKey) ?? 0, messageId));
      }
    }
  };

  const wrapClient = (telegram: Telegram): Telegram["callApi"] | null => {
    if (isStopped || observedClientSet.has(telegram)) {
      return null;
    }

    observedClientSet.add(telegram);
    const originalCallApi = telegram.callApi.bind(telegram);
    const observedCallApi: Telegram["callApi"] = async (method, payload, options) => {
      const result = await originalCallApi(method, payload, options);
      observeResult(method, payload, result);

      return result;
    };
    telegram.callApi = observedCallApi;

    return observedCallApi;
  };

  const originalBaseCallApi = args.bot.telegram.callApi;
  const baseWrapper = wrapClient(args.bot.telegram);
  // Telegraf cannot unregister middleware, so after stop() it only hands the update on.
  args.bot.use(async (ctx, next) => {
    if (!isStopped) {
      wrapClient(ctx.telegram);
    }

    await next();
  });

  const stop = (): void => {
    isStopped = true;
    lastMessageIdByChatId.clear();

    if (args.bot.telegram.callApi === baseWrapper) {
      args.bot.telegram.callApi = originalBaseCallApi;
    }
  };

  return { getLastMessageId: chatId => lastMessageIdByChatId.get(chatId) ?? null, stop };
};

export { createChatMessageObserver };
