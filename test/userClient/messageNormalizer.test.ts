import { Api } from "telegram";

import {
  extractMessageReplyInfo,
  normalizeTelegramUserMessage,
} from "../../src/userClient/messageNormalizer";
import { buildChannelMessage } from "./telegramMessageFixture";

describe("normalizeTelegramUserMessage", () => {
  it("normalizes a single text message", () => {
    const message = buildChannelMessage({
      id: 7,
      text: "BTC long",
      replyToMessageId: 3,
      date: 1_700_000_000,
      editDate: 1_700_000_060,
    });

    const normalized = normalizeTelegramUserMessage([message]);

    expect(normalized).toEqual({
      chatId: "-1001234567",
      messageId: 7,
      messageIdList: [7],
      senderId: null,
      date: 1_700_000_000_000,
      editDate: 1_700_000_060_000,
      text: "BTC long",
      replyToMessageId: 3,
      groupedId: null,
      partList: [message],
      photoCount: 0,
      raw: message,
    });
  });

  it("merges album parts: first id, caption from the part that has it, photo count", () => {
    const captionPart = buildChannelMessage({ id: 21, groupedId: "555", text: "caption", hasPhoto: true });
    const firstPart = buildChannelMessage({ id: 20, groupedId: "555", hasPhoto: true });
    const lastPart = buildChannelMessage({ id: 22, groupedId: "555" });

    const normalized = normalizeTelegramUserMessage([captionPart, lastPart, firstPart]);

    expect(normalized.messageId).toBe(20);
    expect(normalized.messageIdList).toEqual([20, 21, 22]);
    expect(normalized.text).toBe("caption");
    expect(normalized.groupedId).toBe("555");
    expect(normalized.photoCount).toBe(2);
    expect(normalized.editDate).toBeNull();
    expect(normalized.raw).toBe(firstPart);
  });

  it("refuses an empty part list", () => {
    expect(() => normalizeTelegramUserMessage([])).toThrow("empty");
  });
});

describe("extractMessageReplyInfo", () => {
  it("reads forum topic data", () => {
    const message = buildChannelMessage({ id: 1 });

    message.replyTo = new Api.MessageReplyHeader({ forumTopic: true, replyToMsgId: 10, replyToTopId: 5 });

    expect(extractMessageReplyInfo(message)).toEqual({
      isForumTopic: true,
      replyToTopId: 5,
      replyToMessageId: 10,
    });
  });

  it("returns null without a reply header", () => {
    expect(extractMessageReplyInfo(buildChannelMessage({ id: 1 }))).toBeNull();
  });
});
