import { Api } from "telegram";

import type {
  TelegramInviteCheckResult,
  TelegramInviteJoinResult,
} from "../types/userClient.types";
import { describeError } from "../utils/errorDescription";

const INVALID_INVITE_ERROR_MARKER_LIST = [
  "INVITE_HASH_EXPIRED",
  "INVITE_HASH_INVALID",
  "INVITE_HASH_EMPTY",
];
const REQUEST_SENT_ERROR_MARKER = "INVITE_REQUEST_SENT";
const ALREADY_MEMBER_ERROR_MARKER = "USER_ALREADY_PARTICIPANT";

const buildMarkedChatIdFromChat = (chat: Api.TypeChat): string => {
  if (chat instanceof Api.Channel || chat instanceof Api.ChannelForbidden) {
    return `-100${chat.id.toString()}`;
  }

  return `-${chat.id.toString()}`;
};

const readChatTitle = (chat: Api.TypeChat): string => {
  if (chat instanceof Api.ChatEmpty) {
    return "";
  }

  return chat.title;
};

const isChannelChat = (chat: Api.TypeChat): boolean =>
  chat instanceof Api.Channel || chat instanceof Api.ChannelForbidden;

const mapChatInviteResult = (
  result: Api.TypeChatInvite,
): TelegramInviteCheckResult => {
  if (result instanceof Api.ChatInviteAlready) {
    return {
      status: "member",
      chatId: buildMarkedChatIdFromChat(result.chat),
      title: readChatTitle(result.chat),
    };
  }

  if (result instanceof Api.ChatInvitePeek) {
    return {
      status: "notMember",
      chatId: buildMarkedChatIdFromChat(result.chat),
      title: readChatTitle(result.chat),
      participantsCount: null,
      isRequestNeeded: false,
      isChannel: isChannelChat(result.chat),
    };
  }

  return {
    status: "notMember",
    chatId: null,
    title: result.title,
    participantsCount: result.participantsCount,
    isRequestNeeded: result.requestNeeded === true,
    isChannel: result.channel === true,
  };
};

const mapChatInviteError = (error: unknown): TelegramInviteCheckResult => {
  const errorText = describeError(error);
  const invalidMarker = INVALID_INVITE_ERROR_MARKER_LIST.find((marker) =>
    errorText.includes(marker),
  );

  if (invalidMarker === undefined) {
    throw error;
  }

  return { status: "invalid", reason: invalidMarker };
};

const mapImportChatInviteResult = (
  result: Api.TypeUpdates,
): TelegramInviteJoinResult => {
  const chatList =
    result instanceof Api.Updates || result instanceof Api.UpdatesCombined
      ? result.chats
      : [];
  const firstChat = chatList[0];

  if (!firstChat) {
    return { status: "joined", chatId: null, title: null };
  }

  return {
    status: "joined",
    chatId: buildMarkedChatIdFromChat(firstChat),
    title: readChatTitle(firstChat),
  };
};

const mapImportChatInviteError = (error: unknown): TelegramInviteJoinResult => {
  const errorText = describeError(error);

  if (errorText.includes(REQUEST_SENT_ERROR_MARKER)) {
    return { status: "requestSent" };
  }

  if (errorText.includes(ALREADY_MEMBER_ERROR_MARKER)) {
    return { status: "alreadyMember" };
  }

  throw error;
};

export {
  buildMarkedChatIdFromChat,
  mapChatInviteResult,
  mapChatInviteError,
  mapImportChatInviteResult,
  mapImportChatInviteError,
};
