import { createSender } from "../../src/core/sender";
import { createAccessControl } from "../../src/core/accessControl";

const createMockTelegram = () => ({
  sendMessage: jest.fn().mockResolvedValue({ message_id: 42 }),
  pinChatMessage: jest.fn().mockResolvedValue(true),
  unpinChatMessage: jest.fn().mockResolvedValue(true),
  editMessageText: jest.fn().mockResolvedValue(true),
  editMessageReplyMarkup: jest.fn().mockResolvedValue(true),
  deleteMessage: jest.fn().mockResolvedValue(true),
});

const createMockBot = (telegram: ReturnType<typeof createMockTelegram>) =>
  ({ telegram }) as never;

describe("createSender", () => {
  it("should send message", async () => {
    const telegram = createMockTelegram();
    const bot = createMockBot(telegram);
    const sender = createSender({ getBot: () => bot });

    await sender.sendMessage({ message: "hello", peer: "123" });

    expect(telegram.sendMessage).toHaveBeenCalledWith("123", "hello", {
      disable_notification: false,
    });
  });

  it("should return message id when requested", async () => {
    const telegram = createMockTelegram();
    const bot = createMockBot(telegram);
    const sender = createSender({ getBot: () => bot });

    const result = await sender.sendMessage({
      message: "hello",
      peer: "123",
      returnMessageId: true,
    });

    expect(result).toBe(42);
  });

  it("should use MarkdownV2 parse mode", async () => {
    const telegram = createMockTelegram();
    const bot = createMockBot(telegram);
    const sender = createSender({ getBot: () => bot });

    await sender.sendMessage({
      message: "hello",
      peer: "123",
      useMarkdownV2: true,
    });

    expect(telegram.sendMessage).toHaveBeenCalledWith("123", "hello", {
      disable_notification: false,
      parse_mode: "MarkdownV2",
    });
  });

  it("should skip when peer is not allowed", async () => {
    const telegram = createMockTelegram();
    const bot = createMockBot(telegram);
    const ac = createAccessControl({ allowedPeerList: ["456"] });
    const sender = createSender({ getBot: () => bot, accessControl: ac });

    await sender.sendMessage({ message: "hello", peer: "123" });

    expect(telegram.sendMessage).not.toHaveBeenCalled();
  });

  it("should log when bot is not available", async () => {
    const onLog = jest.fn();
    const sender = createSender({ getBot: () => undefined, onLog });

    await sender.sendMessage({ message: "hello", peer: "123" });

    expect(onLog).toHaveBeenCalledWith(
      expect.stringContaining("Bot not available"),
    );
  });

  it("should pin message", async () => {
    const telegram = createMockTelegram();
    const bot = createMockBot(telegram);
    const sender = createSender({ getBot: () => bot });

    await sender.pinMessage("123", 42);

    expect(telegram.pinChatMessage).toHaveBeenCalledWith("123", 42);
  });

  it("should unpin message", async () => {
    const telegram = createMockTelegram();
    const bot = createMockBot(telegram);
    const sender = createSender({ getBot: () => bot });

    await sender.unpinMessage("123", 42);

    expect(telegram.unpinChatMessage).toHaveBeenCalledWith("123", 42);
  });

  it("should edit message", async () => {
    const telegram = createMockTelegram();
    const bot = createMockBot(telegram);
    const sender = createSender({ getBot: () => bot });

    await sender.editMessage({ chatId: "123", messageId: 42, text: "updated" });

    expect(telegram.editMessageText).toHaveBeenCalledWith(
      "123",
      42,
      undefined,
      "updated",
      undefined,
    );
  });

  it("should edit message with MarkdownV2", async () => {
    const telegram = createMockTelegram();
    const bot = createMockBot(telegram);
    const sender = createSender({ getBot: () => bot });

    await sender.editMessage({
      chatId: "123",
      messageId: 42,
      text: "updated",
      useMarkdownV2: true,
    });

    expect(telegram.editMessageText).toHaveBeenCalledWith(
      "123",
      42,
      undefined,
      "updated",
      { parse_mode: "MarkdownV2" },
    );
  });

  it("should send message with an inline keyboard", async () => {
    const telegram = createMockTelegram();
    const bot = createMockBot(telegram);
    const sender = createSender({ getBot: () => bot });
    const replyMarkup = {
      inline_keyboard: [[{ text: "OK", callback_data: "ok" }]],
    };

    await sender.sendMessage({
      message: "hello",
      peer: "123",
      useMarkdownV2: true,
      replyMarkup,
    });

    expect(telegram.sendMessage).toHaveBeenCalledWith("123", "hello", {
      disable_notification: false,
      parse_mode: "MarkdownV2",
      reply_markup: replyMarkup,
    });
  });

  it("should edit a message's reply markup", async () => {
    const telegram = createMockTelegram();
    const bot = createMockBot(telegram);
    const sender = createSender({ getBot: () => bot });

    await sender.editMessageReplyMarkup("123", 42, { inline_keyboard: [] });

    expect(telegram.editMessageReplyMarkup).toHaveBeenCalledWith(
      "123",
      42,
      undefined,
      { inline_keyboard: [] },
    );
  });

  it("should delete message", async () => {
    const telegram = createMockTelegram();
    const bot = createMockBot(telegram);
    const sender = createSender({ getBot: () => bot });

    await sender.deleteMessage("123", 42);

    expect(telegram.deleteMessage).toHaveBeenCalledWith("123", 42);
  });

  it("should not throw when bot is undefined for pin/unpin/edit/delete", async () => {
    const sender = createSender({ getBot: () => undefined });

    await expect(sender.pinMessage("123", 42)).resolves.toBeUndefined();
    await expect(sender.unpinMessage("123", 42)).resolves.toBeUndefined();
    await expect(
      sender.editMessage({ chatId: "123", messageId: 42, text: "text" }),
    ).resolves.toBeUndefined();
    await expect(
      sender.editMessageReplyMarkup("123", 42, { inline_keyboard: [] }),
    ).resolves.toBeUndefined();
    await expect(sender.deleteMessage("123", 42)).resolves.toBeUndefined();
  });
});

// Review 04.11.2026: one refused or lost request cost the whole message — Telegram's "retry after" and
// a dropped connection are both worth a few more tries.
describe("createSender retries", () => {
  const tooManyRequests = (retryAfterSeconds: number): Error =>
    Object.assign(new Error(`429: Too Many Requests: retry after ${retryAfterSeconds}`), {
      code: 429,
      response: { ok: false, error_code: 429, description: "Too Many Requests", parameters: { retry_after: retryAfterSeconds } },
    });

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("waits the retry_after Telegram names, at least a second, and tries up to three more times", async () => {
    const telegram = createMockTelegram();
    telegram.sendMessage
      .mockRejectedValueOnce(tooManyRequests(5))
      .mockRejectedValueOnce(tooManyRequests(0))
      .mockResolvedValueOnce({ message_id: 7 });
    const sender = createSender({ getBot: () => createMockBot(telegram) });

    const sending = sender.sendMessage({ message: "hello", peer: "123", returnMessageId: true });

    await jest.advanceTimersByTimeAsync(4999);
    expect(telegram.sendMessage).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(telegram.sendMessage).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(999);
    expect(telegram.sendMessage).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(1);

    await expect(sending).resolves.toBe(7);
    expect(telegram.sendMessage).toHaveBeenCalledTimes(3);
  });

  it("gives up after three retries of a 429", async () => {
    const telegram = createMockTelegram();
    telegram.sendMessage.mockRejectedValue(tooManyRequests(1));
    const sender = createSender({ getBot: () => createMockBot(telegram) });

    const sending = sender.sendMessage({ message: "hello", peer: "123" });
    const outcome = expect(sending).rejects.toThrow("429");

    await jest.advanceTimersByTimeAsync(10_000);
    await outcome;
    expect(telegram.sendMessage).toHaveBeenCalledTimes(4);
  });

  it.each([
    Object.assign(new Error("request to api.telegram.org failed, reason: connect ETIMEDOUT"), { code: "ETIMEDOUT" }),
    Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }),
    new TypeError("fetch failed"),
  ])("retries a network failure twice, after 1 and 3 seconds: %s", async (networkError) => {
    const telegram = createMockTelegram();
    telegram.sendMessage.mockRejectedValue(networkError);
    const sender = createSender({ getBot: () => createMockBot(telegram) });

    const sending = sender.sendMessage({ message: "hello", peer: "123" });
    const outcome = expect(sending).rejects.toBe(networkError);

    await jest.advanceTimersByTimeAsync(999);
    expect(telegram.sendMessage).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(telegram.sendMessage).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(2999);
    expect(telegram.sendMessage).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(1);
    expect(telegram.sendMessage).toHaveBeenCalledTimes(3);
    await jest.advanceTimersByTimeAsync(10_000);

    await outcome;
    expect(telegram.sendMessage).toHaveBeenCalledTimes(3);
  });

  it("does not retry any other refusal", async () => {
    const telegram = createMockTelegram();
    telegram.sendMessage.mockRejectedValue(Object.assign(new Error("400: Bad Request: can't parse entities"), { code: 400 }));
    const sender = createSender({ getBot: () => createMockBot(telegram) });

    await expect(sender.sendMessage({ message: "hello", peer: "123" })).rejects.toThrow("can't parse entities");
    expect(telegram.sendMessage).toHaveBeenCalledTimes(1);
  });
});
