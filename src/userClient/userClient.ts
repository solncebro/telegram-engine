import { Api, TelegramClient } from "telegram";
import type { EntityLike } from "telegram/define";
import { DeletedMessage, DeletedMessageEvent } from "telegram/events/DeletedMessage";
import { EditedMessage, EditedMessageEvent } from "telegram/events/EditedMessage";
import { NewMessage, NewMessageEvent } from "telegram/events/NewMessage";
import { Logger, LogLevel } from "telegram/extensions/Logger";
import { returnBigInt } from "telegram/Helpers";
import { StringSession } from "telegram/sessions";

import type {
  CreateUserClientArgs,
  IterateUserHistoryArgs,
  TelegramInviteCheckResult,
  TelegramInviteJoinResult,
  TelegramJoinedChannel,
  TelegramUserMessage,
  UserClient,
  UserClientLibraryLogLevel,
} from "../types/userClient.types";
import {
  DEFAULT_ALBUM_WAIT_MS,
  iterateAssembledPostList,
} from "./albumAssembly";
import {
  createConnectionWatchdog,
  DEFAULT_PROBE_TIMEOUT_MS,
  DEFAULT_WATCHDOG_INTERVAL_MS,
} from "./connectionWatchdog";
import { describeError } from "../utils/errorDescription";
import {
  mapChatInviteError,
  mapChatInviteResult,
  mapImportChatInviteError,
  mapImportChatInviteResult,
} from "./inviteResult";
import { mapJoinedChannelList } from "./joinedChannels";
import { normalizeTelegramUserMessage } from "./messageNormalizer";
import {
  DEFAULT_MAX_ATTEMPT_COUNT,
  iterateTelegramMessagePageList,
} from "./messagePager";
import { downloadTelegramPhoto } from "./photoDownload";
import { runTelegramRequestWithRetry } from "./requestRetry";
import { createUserUpdateDispatcher } from "./updateDispatcher";
import { startUserSession } from "./userSession";

const DEFAULT_CONNECTION_RETRY_COUNT = 5;
const NUMERIC_CHAT_ID_PATTERN = /^-?\d+$/;

const LIBRARY_LOG_LEVEL_BY_NAME: Record<UserClientLibraryLogLevel, LogLevel> = {
  none: LogLevel.NONE,
  error: LogLevel.ERROR,
  warn: LogLevel.WARN,
  info: LogLevel.INFO,
  debug: LogLevel.DEBUG,
};

const toPeerIdentifier = (chatId: string): EntityLike => {
  const trimmedChatId = chatId.trim();

  if (NUMERIC_CHAT_ID_PATTERN.test(trimmedChatId)) {
    return returnBigInt(trimmedChatId);
  }

  return trimmedChatId;
};

const readDeletedChatId = (event: DeletedMessageEvent): string | null => {
  if (event.peer instanceof Api.PeerChannel) {
    return `-100${event.peer.channelId.toString()}`;
  }

  return null;
};

const createUserClient = (args: CreateUserClientArgs): UserClient => {
  const maxAttemptCount = args.maxAttemptCount ?? DEFAULT_MAX_ATTEMPT_COUNT;
  const client = new TelegramClient(
    new StringSession(args.sessionString),
    args.apiId,
    args.apiHash,
    {
      connectionRetries:
        args.connectionRetryCount ?? DEFAULT_CONNECTION_RETRY_COUNT,
      baseLogger: new Logger(
        LIBRARY_LOG_LEVEL_BY_NAME[args.libraryLogLevel ?? "error"],
      ),
    },
  );

  const dispatcher = createUserUpdateDispatcher({
    albumWaitMs: args.albumWaitMs ?? DEFAULT_ALBUM_WAIT_MS,
    onLog: args.onLog,
  });
  let isStarted = false;
  let isDialogListLoaded = false;

  const newMessageBuilder = new NewMessage({});
  const editedMessageBuilder = new EditedMessage({});
  const deletedMessageBuilder = new DeletedMessage({});

  const handleNewMessageEvent = async (event: NewMessageEvent): Promise<void> => {
    await dispatcher.dispatchNewMessage(event.message);
  };

  const handleEditedMessageEvent = async (
    event: EditedMessageEvent,
  ): Promise<void> => {
    await dispatcher.dispatchEditedMessage(event.message);
  };

  const handleDeletedMessageEvent = async (
    event: DeletedMessageEvent,
  ): Promise<void> => {
    await dispatcher.dispatchDeletedMessage({
      chatId: readDeletedChatId(event),
      messageIdList: [...event.deletedIds],
    });
  };

  const watchdog = createConnectionWatchdog({
    intervalMs: args.watchdogIntervalMs ?? DEFAULT_WATCHDOG_INTERVAL_MS,
    probeTimeoutMs: args.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS,
    probe: async () => {
      await client.invoke(new Api.updates.GetState());
    },
    reconnect: async () => {
      await client.disconnect();
      await client.connect();
    },
    onConnectionLost: args.onConnectionLost,
    onConnectionRestored: args.onConnectionRestored,
    onLog: args.onLog,
  });

  const ensureStarted = (): void => {
    if (!isStarted) {
      throw new Error("Telegram user client is not started, call start() first");
    }
  };

  const resolveChatEntity = async (chatId: string): Promise<Api.TypeInputPeer> => {
    const peerIdentifier = toPeerIdentifier(chatId);

    try {
      return await client.getInputEntity(peerIdentifier);
    } catch (error) {
      if (isDialogListLoaded) {
        throw error;
      }

      args.onLog?.("info", "Chat is not cached yet, loading the dialog list", {
        chatId,
        error: describeError(error),
      });
      await client.getDialogs({});
      isDialogListLoaded = true;

      return client.getInputEntity(peerIdentifier);
    }
  };

  const addUpdateHandlerList = (): void => {
    client.addEventHandler(handleNewMessageEvent, newMessageBuilder);
    client.addEventHandler(handleEditedMessageEvent, editedMessageBuilder);
    client.addEventHandler(handleDeletedMessageEvent, deletedMessageBuilder);
  };

  const removeUpdateHandlerList = (): void => {
    client.removeEventHandler(handleNewMessageEvent, newMessageBuilder);
    client.removeEventHandler(handleEditedMessageEvent, editedMessageBuilder);
    client.removeEventHandler(handleDeletedMessageEvent, deletedMessageBuilder);
  };

  const start = async (): Promise<void> => {
    if (isStarted) {
      return;
    }

    await startUserSession({
      client,
      initialSessionString: args.sessionString,
      loginPrompt: args.loginPrompt,
      onSessionChanged: args.onSessionChanged,
      onLog: args.onLog,
    });

    addUpdateHandlerList();

    try {
      await client.invoke(new Api.updates.GetState());
    } catch (error) {
      removeUpdateHandlerList();

      throw error;
    }

    watchdog.start();
    isStarted = true;
    args.onLog?.("info", "Telegram user client started");
  };

  const stop = async (): Promise<void> => {
    watchdog.stop();

    if (!isStarted) {
      return;
    }

    isStarted = false;
    await dispatcher.flushPendingAlbumList();
    removeUpdateHandlerList();

    try {
      if (client.connected) {
        await client.disconnect();
      }

      await client.destroy();
    } catch (error) {
      args.onLog?.("warn", "Telegram user client did not stop cleanly", {
        error: describeError(error),
      });
    }

    args.onLog?.("info", "Telegram user client stopped");
  };

  const isConnected = (): boolean =>
    isStarted && client.connected === true && watchdog.isHealthy();

  const getSessionString = (): string => client.session.save() ?? "";

  const getMe = async (): Promise<Api.User> => {
    ensureStarted();

    return client.getMe();
  };

  async function* iterateHistory(
    historyArgs: IterateUserHistoryArgs,
  ): AsyncGenerator<TelegramUserMessage> {
    ensureStarted();

    const entity = await resolveChatEntity(historyArgs.chatId);
    const rawMessageSource = iterateTelegramMessagePageList({
      fetchPage: (requestParams) => client.getMessages(entity, requestParams),
      afterMessageId: historyArgs.afterMessageId,
      startFromDateUnix: historyArgs.startFromDateUnix,
      pauseBetweenPagesMs: historyArgs.pauseBetweenPagesMs,
      maxAttemptCount: historyArgs.maxAttemptCount ?? maxAttemptCount,
      onLog: args.onLog,
    });
    let yieldedCount = 0;

    for await (const partList of iterateAssembledPostList(rawMessageSource)) {
      if (
        historyArgs.maxMessageCount !== undefined &&
        yieldedCount >= historyArgs.maxMessageCount
      ) {
        return;
      }

      yieldedCount++;

      yield normalizeTelegramUserMessage(partList);
    }
  }

  // The newest message id of a chat without reading history (null for an empty chat). A consumer
  // that starts listening for the first time uses it as the starting point instead of a backfill.
  const getLatestMessageId = async (chatId: string): Promise<number | null> => {
    ensureStarted();

    const entity = await resolveChatEntity(chatId);
    const messageList = await runTelegramRequestWithRetry({
      operationName: `latest message of ${chatId}`,
      maxAttemptCount,
      execute: () => client.getMessages(entity, { limit: 1 }),
      onLog: args.onLog,
    });

    return messageList[0]?.id ?? null;
  };

  const downloadPhoto = async (message: Api.Message): Promise<Buffer | null> => {
    ensureStarted();

    return downloadTelegramPhoto({
      message,
      downloadMedia: (messageToDownload) => client.downloadMedia(messageToDownload, {}),
      maxAttemptCount,
      onLog: args.onLog,
    });
  };

  const checkInvite = async (hash: string): Promise<TelegramInviteCheckResult> => {
    ensureStarted();

    try {
      // Telegram answers a flood wait or a transient error like any other call: retried the same way, not reported as a bad invite.
      const result = await runTelegramRequestWithRetry({
        operationName: "check invite",
        maxAttemptCount,
        execute: () => client.invoke(new Api.messages.CheckChatInvite({ hash })),
        onLog: args.onLog,
      });

      return mapChatInviteResult(result);
    } catch (error) {
      return mapChatInviteError(error);
    }
  };

  const joinByInvite = async (hash: string): Promise<TelegramInviteJoinResult> => {
    ensureStarted();

    try {
      const result = await runTelegramRequestWithRetry({
        operationName: "join by invite",
        maxAttemptCount,
        execute: () => client.invoke(new Api.messages.ImportChatInvite({ hash })),
        onLog: args.onLog,
      });

      return mapImportChatInviteResult(result);
    } catch (error) {
      return mapImportChatInviteError(error);
    }
  };

  // Refreshes the dialog cache too: a channel found here resolves by id right away.
  const listJoinedChannels = async (): Promise<TelegramJoinedChannel[]> => {
    ensureStarted();

    const dialogList = await runTelegramRequestWithRetry({
      operationName: "dialog list",
      maxAttemptCount,
      execute: () => client.getDialogs({}),
      onLog: args.onLog,
    });
    isDialogListLoaded = true;

    return mapJoinedChannelList(dialogList);
  };

  const getRawClient = (): TelegramClient => client;

  return {
    start,
    stop,
    isConnected,
    getSessionString,
    getMe,
    subscribe: dispatcher.subscribe,
    iterateHistory,
    getLatestMessageId,
    downloadPhoto,
    checkInvite,
    joinByInvite,
    listJoinedChannels,
    getRawClient,
  };
};

export { createUserClient };
