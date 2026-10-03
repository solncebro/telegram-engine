import type { Api } from "telegram";

import type {
  CreateUserUpdateDispatcherArgs,
  SubscribeUserUpdatesArgs,
  TelegramUserDeletedMessage,
  TelegramUserMessage,
  UserUpdateDispatcher,
} from "../types/userClient.types";
import { createLiveAlbumAssembler } from "./albumAssembly";
import { toMarkedChannelChatId } from "./chatId";
import { describeError } from "../utils/errorDescription";
import { normalizeTelegramUserMessage, readChatId } from "./messageNormalizer";

const buildAllowedChatIdSet = (chatIdList: string[]): Set<string> => {
  const allowedChatIdSet = new Set<string>();

  for (const chatId of chatIdList) {
    const trimmedChatId = chatId.trim();

    allowedChatIdSet.add(trimmedChatId);
    allowedChatIdSet.add(toMarkedChannelChatId(trimmedChatId));
  }

  return allowedChatIdSet;
};

const isChatAccepted = (
  allowedChatIdSet: Set<string> | null,
  chatId: string | null,
): boolean => {
  if (allowedChatIdSet === null) {
    return true;
  }

  if (chatId === null) {
    return false;
  }

  return allowedChatIdSet.has(chatId);
};

const createUserUpdateDispatcher = (
  args: CreateUserUpdateDispatcherArgs,
): UserUpdateDispatcher => {
  const allowedChatIdSetBySubscription = new Map<
    SubscribeUserUpdatesArgs,
    Set<string> | null
  >();

  const readSubscriptionListForChat = (
    chatId: string | null,
  ): SubscribeUserUpdatesArgs[] =>
    [...allowedChatIdSetBySubscription.entries()]
      .filter(([, allowedChatIdSet]) => isChatAccepted(allowedChatIdSet, chatId))
      .map(([subscription]) => subscription);

  const runHandlerSafely = async (
    eventName: string,
    handler: () => void | Promise<void>,
  ): Promise<void> => {
    try {
      await handler();
    } catch (error) {
      args.onLog?.("error", "Telegram user update handler failed", {
        eventName,
        error: describeError(error),
      });
    }
  };

  const deliverNewMessage = async (
    message: TelegramUserMessage,
  ): Promise<void> => {
    for (const subscription of readSubscriptionListForChat(message.chatId)) {
      const onNewMessage = subscription.onNewMessage;

      if (onNewMessage) {
        await runHandlerSafely("newMessage", () => onNewMessage(message));
      }
    }
  };

  const deliverNormalizedPartList = async (
    partList: Api.Message[],
  ): Promise<void> => {
    try {
      await deliverNewMessage(normalizeTelegramUserMessage(partList));
    } catch (error) {
      args.onLog?.("error", "Failed to deliver a Telegram message", {
        messageIdList: partList.map((part) => part.id),
        error: describeError(error),
      });
    }
  };

  const pendingDeliverySet = new Set<Promise<void>>();

  const trackDelivery = (delivery: Promise<void>): void => {
    pendingDeliverySet.add(delivery);
    delivery.finally(() => pendingDeliverySet.delete(delivery));
  };

  const albumAssembler = createLiveAlbumAssembler<Api.Message>({
    waitMs: args.albumWaitMs,
    onAlbumReady: (partList) => trackDelivery(deliverNormalizedPartList(partList)),
  });

  const readChatIdSafely = (message: Api.Message): string | null => {
    try {
      return readChatId(message);
    } catch (error) {
      args.onLog?.("warn", "Telegram update without a chat id ignored", {
        messageId: message.id,
        error: describeError(error),
      });

      return null;
    }
  };

  const subscribe = (subscription: SubscribeUserUpdatesArgs): (() => void) => {
    const allowedChatIdSet = subscription.chatIdList
      ? buildAllowedChatIdSet(subscription.chatIdList)
      : null;

    allowedChatIdSetBySubscription.set(subscription, allowedChatIdSet);

    return () => {
      allowedChatIdSetBySubscription.delete(subscription);
    };
  };

  const dispatchNewMessage = async (message: Api.Message): Promise<void> => {
    const chatId = readChatIdSafely(message);

    if (chatId === null || readSubscriptionListForChat(chatId).length === 0) {
      return;
    }

    const isBuffered = albumAssembler.push({ chatId, message });

    if (isBuffered) {
      return;
    }

    await deliverNormalizedPartList([message]);
  };

  const dispatchEditedMessage = async (message: Api.Message): Promise<void> => {
    const chatId = readChatIdSafely(message);

    if (chatId === null) {
      return;
    }

    const subscriptionList = readSubscriptionListForChat(chatId);

    if (subscriptionList.length === 0) {
      return;
    }

    const normalizedMessage = normalizeTelegramUserMessage([message]);

    for (const subscription of subscriptionList) {
      const onEditedMessage = subscription.onEditedMessage;

      if (onEditedMessage) {
        await runHandlerSafely("editedMessage", () =>
          onEditedMessage(normalizedMessage),
        );
      }
    }
  };

  const dispatchDeletedMessage = async (
    deletedMessage: TelegramUserDeletedMessage,
  ): Promise<void> => {
    for (const subscription of readSubscriptionListForChat(
      deletedMessage.chatId,
    )) {
      const onDeletedMessage = subscription.onDeletedMessage;

      if (onDeletedMessage) {
        await runHandlerSafely("deletedMessage", () =>
          onDeletedMessage(deletedMessage),
        );
      }
    }
  };

  const flushPendingAlbumList = async (): Promise<void> => {
    albumAssembler.flushAll();
    await Promise.all([...pendingDeliverySet]);
  };

  const getSubscriptionCount = (): number => allowedChatIdSetBySubscription.size;

  return {
    subscribe,
    dispatchNewMessage,
    dispatchEditedMessage,
    dispatchDeletedMessage,
    flushPendingAlbumList,
    getSubscriptionCount,
  };
};

export { createUserUpdateDispatcher };
