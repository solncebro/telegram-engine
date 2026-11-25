import { Telegraf, Telegram, TelegramError } from "telegraf";
import type { Message } from "telegraf/types";

import { createBot } from "../../src/core/createBot";
import { configureMarkdownV2Guard, installMarkdownV2Guard } from "../../src/core/markdownV2Guard";

const RAW_TEXT = "*Trade closed* `BLESSUSDT`\n(other asset)";
const REPAIRED_TEXT = "*Trade closed* `BLESSUSDT`\n\\(other asset\\)";
const PLAIN_TEXT = "Trade closed BLESSUSDT\n(other asset)";

const buildMessage = (messageId: number): Message.TextMessage => ({
  message_id: messageId,
  date: 0,
  chat: { id: 1, type: "private", first_name: "Owner" },
  text: "Notice",
});

const buildParseError = (): TelegramError =>
  new TelegramError({ error_code: 400, description: "Bad Request: can't parse entities: Character '(' is reserved and must be escaped with the preceding '\\'" });

const mockCallApi = () => jest.spyOn(Telegram.prototype, "callApi").mockResolvedValue(buildMessage(7));

type CallApiMock = ReturnType<typeof mockCallApi>;

const readSentPayload = (callApiMock: CallApiMock, callIndex = 0): unknown => callApiMock.mock.calls[callIndex][1];

const readSentField = (callApiMock: CallApiMock, field: string, callIndex = 0): unknown => {
  const payload = readSentPayload(callApiMock, callIndex);

  return typeof payload === "object" && payload !== null ? Reflect.get(payload, field) : undefined;
};

const buildGuardedBot = (): Telegraf => {
  const bot = new Telegraf("test-token");
  bot.botInfo = { id: 10, is_bot: true, first_name: "Bot", username: "test_bot", can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false };
  installMarkdownV2Guard(bot);
  configureMarkdownV2Guard(bot, { onRepair: jest.fn(), onParseFailure: jest.fn() });

  return bot;
};

describe("installMarkdownV2Guard", () => {
  it("repairs MarkdownV2 text without mutating the caller's payload and reports the repair", async () => {
    const callApiMock = mockCallApi();
    const bot = buildGuardedBot();
    const onRepair = jest.fn();
    configureMarkdownV2Guard(bot, { onRepair });
    const payload = { chat_id: 1, text: RAW_TEXT, parse_mode: "MarkdownV2" as const };

    await bot.telegram.callApi("sendMessage", payload);

    expect(readSentField(callApiMock, "text")).toBe(REPAIRED_TEXT);
    expect(readSentField(callApiMock, "parse_mode")).toBe("MarkdownV2");
    expect(payload.text).toBe(RAW_TEXT);
    expect(onRepair).toHaveBeenCalledTimes(1);
    expect(onRepair).toHaveBeenCalledWith({
      method: "sendMessage",
      firstLine: "*Trade closed* `BLESSUSDT`",
      repairList: [
        { index: 27, character: "(", reason: "unescaped_reserved" },
        { index: 39, character: ")", reason: "unescaped_reserved" },
      ],
    });
  });

  it("repairs the caption of a photo", async () => {
    const callApiMock = mockCallApi();
    const bot = buildGuardedBot();

    await bot.telegram.sendPhoto(1, "file-id", { caption: RAW_TEXT, parse_mode: "MarkdownV2" });

    expect(readSentField(callApiMock, "caption")).toBe(REPAIRED_TEXT);
  });

  it("repairs media captions by each item's own parse mode", async () => {
    const callApiMock = mockCallApi();
    const bot = buildGuardedBot();
    const firstItem = { type: "photo" as const, media: "a", caption: RAW_TEXT, parse_mode: "MarkdownV2" as const };
    const secondItem = { type: "photo" as const, media: "b", caption: "(plain)" };

    await bot.telegram.sendMediaGroup(1, [firstItem, secondItem]);

    const sentMedia = readSentField(callApiMock, "media");

    expect(Array.isArray(sentMedia) && sentMedia[0].caption).toBe(REPAIRED_TEXT);
    expect(Array.isArray(sentMedia) && sentMedia[1]).toBe(secondItem);
    expect(firstItem.caption).toBe(RAW_TEXT);
  });

  it("repairs the caption of edited media", async () => {
    const callApiMock = mockCallApi();
    const bot = buildGuardedBot();

    await bot.telegram.editMessageMedia(1, 2, undefined, { type: "photo", media: "a", caption: RAW_TEXT, parse_mode: "MarkdownV2" });

    expect(Reflect.get(Object(readSentField(callApiMock, "media")), "caption")).toBe(REPAIRED_TEXT);
  });

  it.each([
    ["no parse mode", { chat_id: 1, text: RAW_TEXT }],
    ["legacy Markdown", { chat_id: 1, text: RAW_TEXT, parse_mode: "Markdown" as const }],
  ])("passes the payload untouched with %s", async (_name, payload) => {
    const callApiMock = mockCallApi();
    const bot = buildGuardedBot();

    await bot.telegram.callApi("sendMessage", payload);

    expect(readSentPayload(callApiMock)).toBe(payload);
  });

  it("resends once as plain text when Telegram refuses the markup", async () => {
    const callApiMock = mockCallApi();
    callApiMock.mockRejectedValueOnce(buildParseError());
    const bot = buildGuardedBot();
    const onParseFailure = jest.fn();
    configureMarkdownV2Guard(bot, { onParseFailure });

    const result = await bot.telegram.sendMessage(1, RAW_TEXT, { parse_mode: "MarkdownV2" });

    expect(result).toEqual(buildMessage(7));
    expect(callApiMock).toHaveBeenCalledTimes(2);
    expect(readSentField(callApiMock, "text", 1)).toBe(PLAIN_TEXT);
    expect(readSentPayload(callApiMock, 1)).not.toHaveProperty("parse_mode");
    expect(onParseFailure).toHaveBeenCalledWith({ method: "sendMessage", text: REPAIRED_TEXT, error: expect.any(TelegramError) });
  });

  it("drops the parse mode of media items in the plain resend", async () => {
    const callApiMock = mockCallApi();
    callApiMock.mockRejectedValueOnce(buildParseError());
    const bot = buildGuardedBot();

    await bot.telegram.sendMediaGroup(1, [{ type: "photo", media: "a", caption: RAW_TEXT, parse_mode: "MarkdownV2" }]);

    const sentMedia = readSentField(callApiMock, "media", 1);

    expect(Array.isArray(sentMedia) && sentMedia[0].caption).toBe(PLAIN_TEXT);
    expect(Array.isArray(sentMedia) && sentMedia[0]).not.toHaveProperty("parse_mode");
  });

  it("throws the error of the plain resend when it fails too", async () => {
    const callApiMock = mockCallApi();
    const plainError = new TelegramError({ error_code: 400, description: "Bad Request: chat not found" });
    callApiMock.mockRejectedValueOnce(buildParseError()).mockRejectedValueOnce(plainError);
    const bot = buildGuardedBot();

    await expect(bot.telegram.sendMessage(1, RAW_TEXT, { parse_mode: "MarkdownV2" })).rejects.toBe(plainError);
    expect(callApiMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["rate limit", new TelegramError({ error_code: 429, description: "Too Many Requests: retry after 5", parameters: { retry_after: 5 } })],
    ["other bad request", new TelegramError({ error_code: 400, description: "Bad Request: message is not modified" })],
    ["network failure", new Error("fetch failed")],
  ])("rethrows a %s without a resend", async (_name, error) => {
    const callApiMock = mockCallApi();
    callApiMock.mockRejectedValueOnce(error);
    const bot = buildGuardedBot();

    await expect(bot.telegram.sendMessage(1, RAW_TEXT, { parse_mode: "MarkdownV2" })).rejects.toBe(error);
    expect(callApiMock).toHaveBeenCalledTimes(1);
  });

  it("covers the client telegraf creates for each update", async () => {
    const callApiMock = mockCallApi();
    const bot = buildGuardedBot();
    let isSeparateClient = false;
    bot.use(async (ctx) => {
      isSeparateClient = ctx.telegram !== bot.telegram;
      await ctx.reply(RAW_TEXT, { parse_mode: "MarkdownV2" });
    });

    await bot.handleUpdate({
      update_id: 900,
      message: { message_id: 899, date: 0, text: "Incoming", from: { id: 1, is_bot: false, first_name: "Owner" }, chat: { id: 1, type: "private", first_name: "Owner" } },
    });

    expect(isSeparateClient).toBe(true);
    expect(readSentField(callApiMock, "text")).toBe(REPAIRED_TEXT);
  });

  it("applies options configured after the bot was created", async () => {
    const callApiMock = mockCallApi();
    const bot = buildGuardedBot();

    await bot.telegram.sendMessage(1, "~x~", { parse_mode: "MarkdownV2" });
    configureMarkdownV2Guard(bot, { allowedMarkupList: ["bold", "italic", "code"] });
    await bot.telegram.sendMessage(1, "~x~", { parse_mode: "MarkdownV2" });

    expect(readSentField(callApiMock, "text", 0)).toBe("~x~");
    expect(readSentField(callApiMock, "text", 1)).toBe("\\~x\\~");
  });

  it("does not wrap a client twice", async () => {
    const callApiMock = mockCallApi();
    callApiMock.mockRejectedValueOnce(buildParseError());
    const bot = buildGuardedBot();
    const guardedCallApi = bot.telegram.callApi;

    installMarkdownV2Guard(bot);
    await bot.telegram.sendMessage(1, RAW_TEXT, { parse_mode: "MarkdownV2" });

    expect(bot.telegram.callApi).toBe(guardedCallApi);
    expect(callApiMock).toHaveBeenCalledTimes(2);
  });

  it("sends even when the repair callback throws", async () => {
    const callApiMock = mockCallApi();
    const bot = buildGuardedBot();
    configureMarkdownV2Guard(bot, {
      onRepair: () => {
        throw new Error("logger down");
      },
    });

    await bot.telegram.sendMessage(1, RAW_TEXT, { parse_mode: "MarkdownV2" });

    expect(readSentField(callApiMock, "text")).toBe(REPAIRED_TEXT);
  });

  it("is installed by createBot", async () => {
    const callApiMock = mockCallApi();
    const { bot } = createBot({ botToken: "test-token", botName: "TestBot" });
    configureMarkdownV2Guard(bot, { onRepair: jest.fn() });

    await bot.telegram.sendMessage(1, RAW_TEXT, { parse_mode: "MarkdownV2" });

    expect(readSentField(callApiMock, "text")).toBe(REPAIRED_TEXT);
  });
});
