import type { Api, TelegramClient } from "telegram";
import type { IterMessagesParams } from "telegram/client/messages";

import type { LeveledLogFunction } from "./log.types";

interface TelegramUserMessage {
  chatId: string;
  messageId: number;
  messageIdList: number[];
  senderId: string | null;
  date: number;
  editDate: number | null;
  text: string;
  replyToMessageId: number | null;
  groupedId: string | null;
  partList: Api.Message[];
  photoCount: number;
  raw: Api.Message;
}

interface TelegramUserDeletedMessage {
  chatId: string | null;
  messageIdList: number[];
}

interface TelegramMessageReplyInfo {
  isForumTopic: boolean;
  replyToTopId: number | null;
  replyToMessageId: number | null;
}

interface TelegramGroupedIdValue {
  toString: () => string;
}

interface GroupableTelegramMessage {
  id: number;
  groupedId?: TelegramGroupedIdValue | null;
}

type TelegramUserMessageHandler = (
  message: TelegramUserMessage,
) => void | Promise<void>;

type TelegramUserDeletedMessageHandler = (
  deletedMessage: TelegramUserDeletedMessage,
) => void | Promise<void>;

interface SubscribeUserUpdatesArgs {
  chatIdList?: string[];
  onNewMessage?: TelegramUserMessageHandler;
  onEditedMessage?: TelegramUserMessageHandler;
  onDeletedMessage?: TelegramUserDeletedMessageHandler;
}

interface CreateUserUpdateDispatcherArgs {
  albumWaitMs: number;
  onLog?: LeveledLogFunction;
}

interface UserUpdateDispatcher {
  subscribe: (args: SubscribeUserUpdatesArgs) => () => void;
  dispatchNewMessage: (message: Api.Message) => Promise<void>;
  dispatchEditedMessage: (message: Api.Message) => Promise<void>;
  dispatchDeletedMessage: (
    deletedMessage: TelegramUserDeletedMessage,
  ) => Promise<void>;
  flushPendingAlbumList: () => Promise<void>;
  getSubscriptionCount: () => number;
}

interface CreateLiveAlbumAssemblerArgs<
  TMessage extends GroupableTelegramMessage,
> {
  waitMs: number;
  onAlbumReady: (partList: TMessage[]) => void;
}

interface PushAlbumPartArgs<TMessage extends GroupableTelegramMessage> {
  chatId: string;
  message: TMessage;
}

interface PendingTelegramAlbum<TMessage extends GroupableTelegramMessage> {
  partList: TMessage[];
  timer: NodeJS.Timeout;
}

interface LiveAlbumAssembler<TMessage extends GroupableTelegramMessage> {
  push: (args: PushAlbumPartArgs<TMessage>) => boolean;
  flushAll: () => void;
  getPendingCount: () => number;
}

interface RunTelegramRequestWithRetryArgs<TResult> {
  operationName: string;
  maxAttemptCount: number;
  execute: () => Promise<TResult>;
  baseRetryDelayMs?: number;
  maxCumulativeWaitSeconds?: number;
  onLog?: LeveledLogFunction;
}

interface IterateTelegramMessagePageListArgs {
  fetchPage: (
    requestParams: Partial<IterMessagesParams>,
  ) => Promise<Api.Message[]>;
  afterMessageId?: number;
  startFromDateUnix?: number;
  pageSize?: number;
  pauseBetweenPagesMs?: number;
  maxAttemptCount?: number;
  onLog?: LeveledLogFunction;
}

interface DownloadTelegramPhotoArgs {
  message: Api.Message;
  downloadMedia: (message: Api.Message) => Promise<string | Buffer | undefined>;
  maxAttemptCount: number;
  onLog?: LeveledLogFunction;
}

interface IterateUserHistoryArgs {
  chatId: string;
  afterMessageId?: number;
  startFromDateUnix?: number;
  maxMessageCount?: number;
  pauseBetweenPagesMs?: number;
  maxAttemptCount?: number;
}

interface TelegramInviteMemberResult {
  status: "member";
  chatId: string;
  title: string;
}

interface TelegramInviteNotMemberResult {
  status: "notMember";
  chatId: string | null;
  title: string;
  participantsCount: number | null;
  isRequestNeeded: boolean;
  isChannel: boolean;
}

interface TelegramInviteInvalidResult {
  status: "invalid";
  reason: string;
}

type TelegramInviteCheckResult =
  | TelegramInviteMemberResult
  | TelegramInviteNotMemberResult
  | TelegramInviteInvalidResult;

interface TelegramInviteJoinedResult {
  status: "joined";
  chatId: string | null;
  title: string | null;
}

interface TelegramInviteRequestSentResult {
  status: "requestSent";
}

interface TelegramInviteAlreadyMemberResult {
  status: "alreadyMember";
}

type TelegramInviteJoinResult =
  | TelegramInviteJoinedResult
  | TelegramInviteRequestSentResult
  | TelegramInviteAlreadyMemberResult;

interface TelegramJoinedChannel {
  /** Marked chat id (-100<id>). */
  chatId: string;
  title: string;
  /** true — a broadcast channel, false — a supergroup. */
  isBroadcast: boolean;
}

interface TelegramDialogLike {
  entity?: unknown;
}

interface ConnectionWatchdogArgs {
  intervalMs: number;
  probeTimeoutMs: number;
  probe: () => Promise<void>;
  reconnect: () => Promise<void>;
  onConnectionLost?: (error: unknown) => void;
  onConnectionRestored?: () => void | Promise<void>;
  onLog?: LeveledLogFunction;
}

interface ConnectionWatchdog {
  start: () => void;
  stop: () => void;
  checkNow: () => Promise<void>;
  isHealthy: () => boolean;
}

interface UserLoginPrompt {
  askPhoneNumber: () => Promise<string>;
  askPhoneCode: () => Promise<string>;
  askPassword: () => Promise<string>;
}

interface SavableTelegramSession {
  save: () => string | void;
}

interface UserSessionClient {
  connect: () => Promise<boolean | void>;
  checkAuthorization: () => Promise<boolean>;
  start: TelegramClient["start"];
  disconnect: () => Promise<void>;
  session: SavableTelegramSession;
}

interface StartUserSessionArgs {
  client: UserSessionClient;
  initialSessionString: string;
  loginPrompt?: UserLoginPrompt;
  onSessionChanged?: (sessionString: string) => void;
  onLog?: LeveledLogFunction;
}

type UserClientLibraryLogLevel = "none" | "error" | "warn" | "info" | "debug";

interface CreateUserClientArgs {
  apiId: number;
  apiHash: string;
  sessionString: string;
  loginPrompt?: UserLoginPrompt;
  onSessionChanged?: (sessionString: string) => void;
  onLog?: LeveledLogFunction;
  onConnectionLost?: (error: unknown) => void;
  onConnectionRestored?: () => void | Promise<void>;
  watchdogIntervalMs?: number;
  probeTimeoutMs?: number;
  albumWaitMs?: number;
  connectionRetryCount?: number;
  maxAttemptCount?: number;
  libraryLogLevel?: UserClientLibraryLogLevel;
}

interface UserClient {
  start: () => Promise<void>;
  stop: () => Promise<void>;
  isConnected: () => boolean;
  getSessionString: () => string;
  getMe: () => Promise<Api.User>;
  subscribe: (args: SubscribeUserUpdatesArgs) => () => void;
  iterateHistory: (
    args: IterateUserHistoryArgs,
  ) => AsyncGenerator<TelegramUserMessage>;
  getLatestMessageId: (chatId: string) => Promise<number | null>;
  downloadPhoto: (message: Api.Message) => Promise<Buffer | null>;
  checkInvite: (hash: string) => Promise<TelegramInviteCheckResult>;
  joinByInvite: (hash: string) => Promise<TelegramInviteJoinResult>;
  listJoinedChannels: () => Promise<TelegramJoinedChannel[]>;
  getRawClient: () => TelegramClient;
}

export type {
  TelegramUserMessage,
  TelegramUserDeletedMessage,
  TelegramMessageReplyInfo,
  TelegramGroupedIdValue,
  GroupableTelegramMessage,
  TelegramUserMessageHandler,
  TelegramUserDeletedMessageHandler,
  SubscribeUserUpdatesArgs,
  CreateUserUpdateDispatcherArgs,
  UserUpdateDispatcher,
  CreateLiveAlbumAssemblerArgs,
  PushAlbumPartArgs,
  PendingTelegramAlbum,
  LiveAlbumAssembler,
  RunTelegramRequestWithRetryArgs,
  IterateTelegramMessagePageListArgs,
  DownloadTelegramPhotoArgs,
  IterateUserHistoryArgs,
  TelegramInviteMemberResult,
  TelegramInviteNotMemberResult,
  TelegramInviteInvalidResult,
  TelegramInviteCheckResult,
  TelegramInviteJoinedResult,
  TelegramInviteRequestSentResult,
  TelegramInviteAlreadyMemberResult,
  TelegramInviteJoinResult,
  TelegramJoinedChannel,
  TelegramDialogLike,
  ConnectionWatchdogArgs,
  ConnectionWatchdog,
  UserLoginPrompt,
  SavableTelegramSession,
  UserSessionClient,
  StartUserSessionArgs,
  UserClientLibraryLogLevel,
  CreateUserClientArgs,
  UserClient,
};
