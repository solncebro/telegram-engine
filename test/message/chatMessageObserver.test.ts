import { AbortController } from "abort-controller";
import { Telegraf } from "telegraf";
import type { Context } from "telegraf";
import type { Message } from "telegraf/types";

import { createChatMessageObserver } from "../../src/message/chatMessageObserver";

const buildMessage = (messageId: number, chatId = 1): Message.TextMessage => ({
  message_id: messageId,
  date: 0,
  chat: { id: chatId, type: "private", first_name: "Owner" },
  text: "Notice",
});

const buildBot = (): Telegraf => {
  const bot = new Telegraf("test-token");
  bot.botInfo = { id: 10, is_bot: true, first_name: "Bot", username: "test_bot", can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false };

  return bot;
};

describe("createChatMessageObserver", () => {
  it("observes sends on the notifier client and preserves arguments, result and client receiver", async () => {
    const bot = buildBot();
    const message = buildMessage(15);
    const original = jest.spyOn(bot.telegram, "callApi").mockImplementation(function (this: typeof bot.telegram) {
      expect(this).toBe(bot.telegram);

      return Promise.resolve(message);
    });
    const observer = createChatMessageObserver({ bot, chatIdList: ["1"] });
    const payload = { chat_id: 1, text: "Notice" };
    const options = { signal: new AbortController().signal };
    const result = await bot.telegram.callApi("sendMessage", payload, options);

    expect(result).toBe(message);
    expect(original).toHaveBeenCalledWith("sendMessage", payload, options);
    expect(observer.getLastMessageId("1")).toBe(15);
    observer.stop();
  });

  it("observes replies on a separate context client and ignores the incoming message", async () => {
    const bot = buildBot();
    let context: Context | null = null;
    bot.use(async (ctx, next) => {
      context = ctx;
      jest.spyOn(ctx.telegram, "callApi").mockResolvedValue(buildMessage(22));
      await next();
    });
    const observer = createChatMessageObserver({ bot, chatIdList: ["1"] });
    bot.use(async ctx => {
      expect(ctx.telegram).not.toBe(bot.telegram);
      expect(observer.getLastMessageId("1")).toBeNull();
      await ctx.reply("Reply");
    });
    await bot.handleUpdate({ update_id: 900, message: { message_id: 899, date: 0, text: "Incoming", from: { id: 1, is_bot: false, first_name: "Owner" }, chat: { id: 1, type: "private", first_name: "Owner" } } });

    expect(context).not.toBeNull();
    expect(observer.getLastMessageId("1")).toBe(22);
    observer.stop();
  });

  it("observes album results and copied message ids using the target chat", async () => {
    const bot = buildBot();
    const original = jest.spyOn(bot.telegram, "callApi");
    const observer = createChatMessageObserver({ bot, chatIdList: ["1"] });
    original.mockResolvedValueOnce([buildMessage(31), buildMessage(32)]);
    await bot.telegram.sendMediaGroup(1, [{ type: "photo", media: "file-id" }]);
    expect(observer.getLastMessageId("1")).toBe(32);
    original.mockResolvedValueOnce({ message_id: 33 });
    await bot.telegram.copyMessage(1, 2, 9);
    expect(observer.getLastMessageId("1")).toBe(33);
    original.mockResolvedValueOnce([{ message_id: 34 }, { message_id: 35 }]);
    await bot.telegram.callApi("forwardMessages", { chat_id: 1, from_chat_id: 2, message_ids: [9, 10] });
    expect(observer.getLastMessageId("1")).toBe(35);
    observer.stop();
  });

  it("ignores edits, reads and unrelated chats even when their results contain a message", async () => {
    const bot = buildBot();
    const original = jest.spyOn(bot.telegram, "callApi");
    const observer = createChatMessageObserver({ bot, chatIdList: ["1"] });
    original.mockResolvedValue(buildMessage(100));
    await bot.telegram.editMessageText(1, 100, undefined, "Edited");
    await bot.telegram.getChat(1);
    expect(observer.getLastMessageId("1")).toBeNull();
    original.mockResolvedValue(buildMessage(101, 2));
    await bot.telegram.sendMessage(2, "Other chat");
    expect(observer.getLastMessageId("2")).toBeNull();
    expect(observer.getLastMessageId("1")).toBeNull();
    observer.stop();
  });

  it("preserves failed requests without recording a message", async () => {
    const bot = buildBot();
    const error = new Error("refused");
    jest.spyOn(bot.telegram, "callApi").mockRejectedValue(error);
    const observer = createChatMessageObserver({ bot, chatIdList: ["1"] });

    await expect(bot.telegram.sendMessage(1, "Notice")).rejects.toBe(error);
    expect(observer.getLastMessageId("1")).toBeNull();
    observer.stop();
  });

  it("keeps the largest message id when responses complete out of order", async () => {
    const bot = buildBot();
    let completeFirst: ((message: Message.TextMessage) => void) | undefined;
    const firstResult = new Promise<Message.TextMessage>(resolve => { completeFirst = resolve; });
    jest.spyOn(bot.telegram, "callApi").mockImplementationOnce(() => firstResult).mockResolvedValueOnce(buildMessage(42));
    const observer = createChatMessageObserver({ bot, chatIdList: ["1"] });
    const first = bot.telegram.sendMessage(1, "First");
    await bot.telegram.sendMessage(1, "Second");
    completeFirst?.(buildMessage(41));
    await first;

    expect(observer.getLastMessageId("1")).toBe(42);
    observer.stop();
  });

  it("restores the base client, clears state and ignores in-flight results after stop", async () => {
    const bot = buildBot();
    let complete: ((message: Message.TextMessage) => void) | undefined;
    const pending = new Promise<Message.TextMessage>(resolve => { complete = resolve; });
    const original = jest.spyOn(bot.telegram, "callApi").mockResolvedValueOnce(buildMessage(50)).mockImplementationOnce(() => pending);
    const observer = createChatMessageObserver({ bot, chatIdList: ["1"] });
    await bot.telegram.sendMessage(1, "Recorded");
    const inFlight = bot.telegram.sendMessage(1, "Pending");
    observer.stop();
    complete?.(buildMessage(51));
    await inFlight;

    expect(bot.telegram.callApi).toBe(original);
    expect(observer.getLastMessageId("1")).toBeNull();
    observer.stop();
  });

  it("retains a later wrapper and leaves context middleware harmless after stop", async () => {
    const bot = buildBot();
    const original = jest.spyOn(bot.telegram, "callApi").mockResolvedValue(buildMessage(60));
    bot.use(async (ctx, next) => {
      jest.spyOn(ctx.telegram, "callApi").mockResolvedValue(buildMessage(61));
      await next();
    });
    const observer = createChatMessageObserver({ bot, chatIdList: ["1"] });
    const firstWrapper = bot.telegram.callApi;
    const laterWrapper: typeof bot.telegram.callApi = (method, payload, options) => firstWrapper(method, payload, options);
    bot.telegram.callApi = laterWrapper;
    observer.stop();
    bot.use(async ctx => { await ctx.reply("After stop"); });
    await bot.handleUpdate({ update_id: 1, message: { message_id: 99, date: 0, text: "Incoming", from: { id: 1, is_bot: false, first_name: "Owner" }, chat: { id: 1, type: "private", first_name: "Owner" } } });
    await bot.telegram.sendMessage(1, "After stop");

    expect(bot.telegram.callApi).toBe(laterWrapper);
    expect(original).toHaveBeenCalledTimes(1);
    expect(observer.getLastMessageId("1")).toBeNull();
  });
  it("passes updates straight through after stop without wrapping their client", async () => {
    const bot = buildBot();
    const observer = createChatMessageObserver({ bot, chatIdList: ["1"] });
    let hasOwnCallApi: boolean | null = null;
    observer.stop();
    bot.use(async (ctx) => {
      hasOwnCallApi = Object.prototype.hasOwnProperty.call(ctx.telegram, "callApi");
    });
    await bot.handleUpdate({ update_id: 2, message: { message_id: 98, date: 0, text: "Incoming", from: { id: 1, is_bot: false, first_name: "Owner" }, chat: { id: 1, type: "private", first_name: "Owner" } } });

    expect(hasOwnCallApi).toBe(false);
    expect(observer.getLastMessageId("1")).toBeNull();
  });

  it("forgets the last message once that very message is deleted through this client", async () => {
    const bot = buildBot();
    const original = jest.spyOn(bot.telegram, "callApi");
    const observer = createChatMessageObserver({ bot, chatIdList: ["1"] });

    original.mockResolvedValueOnce(buildMessage(70));
    await bot.telegram.sendMessage(1, "Notice");
    original.mockResolvedValueOnce(true);
    await bot.telegram.deleteMessage(1, 69);
    expect(observer.getLastMessageId("1")).toBe(70);

    original.mockRejectedValueOnce(new Error("message to delete not found"));
    await expect(bot.telegram.deleteMessage(1, 70)).rejects.toThrow("not found");
    expect(observer.getLastMessageId("1")).toBe(70);

    original.mockResolvedValueOnce(true);
    await bot.telegram.deleteMessage(1, 70);
    expect(observer.getLastMessageId("1")).toBeNull();

    original.mockResolvedValueOnce(buildMessage(71));
    await bot.telegram.sendMessage(1, "Again");
    original.mockResolvedValueOnce(true);
    await bot.telegram.callApi("deleteMessages", { chat_id: 1, message_ids: [68, 71] });
    expect(observer.getLastMessageId("1")).toBeNull();
    observer.stop();
  });
});
