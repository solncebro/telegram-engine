import { Api } from "telegram";

import type {
  TelegramMessageReplyInfo,
  TelegramUserMessage,
} from "../types/userClient.types";
import { readGroupedId } from "./albumAssembly";

const SECOND_MS = 1000;

const extractMessageReplyInfo = (
  message: Api.Message,
): TelegramMessageReplyInfo | null => {
  const replyTo = message.replyTo;

  if (!(replyTo instanceof Api.MessageReplyHeader)) {
    return null;
  }

  return {
    isForumTopic: replyTo.forumTopic === true,
    replyToTopId: replyTo.replyToTopId ?? null,
    replyToMessageId: replyTo.replyToMsgId ?? null,
  };
};

const isPhotoMessage = (message: Api.Message): boolean =>
  message.media instanceof Api.MessageMediaPhoto;

const readChatId = (message: Api.Message): string => {
  const chatId = message.chatId;

  if (chatId === undefined) {
    throw new Error(`Telegram message ${message.id} has no chat id`);
  }

  return chatId.toString();
};

const readLatestEditDate = (partList: Api.Message[]): number | null => {
  const editDateList = partList
    .map((part) => part.editDate)
    .filter((editDate): editDate is number => typeof editDate === "number");

  if (editDateList.length === 0) {
    return null;
  }

  return Math.max(...editDateList) * SECOND_MS;
};

const normalizeTelegramUserMessage = (
  partList: Api.Message[],
): TelegramUserMessage => {
  if (partList.length === 0) {
    throw new Error("Cannot normalize an empty Telegram message part list");
  }

  const sortedPartList = [...partList].sort((left, right) => left.id - right.id);
  const firstPart = sortedPartList[0];
  const textPart = sortedPartList.find((part) => (part.message ?? "") !== "");
  const replyToMessageId =
    sortedPartList
      .map((part) => extractMessageReplyInfo(part)?.replyToMessageId ?? null)
      .find((messageId) => messageId !== null) ?? null;
  const senderId = firstPart.senderId;

  return {
    chatId: readChatId(firstPart),
    messageId: firstPart.id,
    messageIdList: sortedPartList.map((part) => part.id),
    senderId: senderId === undefined ? null : senderId.toString(),
    date: firstPart.date * SECOND_MS,
    editDate: readLatestEditDate(sortedPartList),
    text: textPart?.message ?? "",
    replyToMessageId,
    groupedId: readGroupedId(firstPart),
    partList: sortedPartList,
    photoCount: sortedPartList.filter(isPhotoMessage).length,
    raw: firstPart,
  };
};

export {
  extractMessageReplyInfo,
  isPhotoMessage,
  readChatId,
  normalizeTelegramUserMessage,
};
