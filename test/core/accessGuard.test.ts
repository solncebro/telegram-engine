import { createAccessGuard } from "../../src/core/accessGuard";

const createContext = (chatId: number | undefined, isCallback = false) => ({
  chat: chatId === undefined ? undefined : { id: chatId },
  updateType: isCallback ? "callback_query" : "message",
  callbackQuery: isCallback ? { id: "1" } : undefined,
  answerCbQuery: jest.fn().mockResolvedValue(true),
});

const flushPromiseList = () => new Promise((resolve) => setImmediate(resolve));

describe("createAccessGuard", () => {
  it("runs the handler for an allowed chat", async () => {
    const accessGuard = createAccessGuard({ isAllowedChatId: (chatId) => chatId === "100" });
    const run = jest.fn().mockResolvedValue(undefined);

    accessGuard.guard(createContext(100) as never, run);
    await flushPromiseList();

    expect(run).toHaveBeenCalledTimes(1);
  });

  it("ignores a stranger silently and answers a stranger's button press", async () => {
    const accessGuard = createAccessGuard({ isAllowedChatId: (chatId) => chatId === "100" });
    const run = jest.fn();
    const messageContext = createContext(200);
    const callbackContext = createContext(200, true);

    accessGuard.guard(messageContext as never, run);
    accessGuard.guard(callbackContext as never, run);

    expect(run).not.toHaveBeenCalled();
    expect(messageContext.answerCbQuery).not.toHaveBeenCalled();
    expect(callbackContext.answerCbQuery).toHaveBeenCalledTimes(1);
  });

  it("rejects updates without a chat", () => {
    const accessGuard = createAccessGuard({ isAllowedChatId: () => true });

    expect(accessGuard.isAllowedContext(createContext(undefined) as never)).toBe(false);
  });

  it("logs each unknown chat only once", () => {
    const onLog = jest.fn();
    const accessGuard = createAccessGuard({ isAllowedChatId: () => false, onLog });

    accessGuard.guard(createContext(200) as never, jest.fn());
    accessGuard.guard(createContext(200) as never, jest.fn());
    accessGuard.guard(createContext(300) as never, jest.fn());

    expect(onLog).toHaveBeenCalledTimes(2);
    expect(onLog).toHaveBeenCalledWith("warn", "Update from a chat outside the allow-list ignored", {
      chatId: "200",
      updateType: "message",
    });
    expect(accessGuard.getForeignChatIdList()).toEqual(["200", "300"]);
  });

  it("logs a failing handler instead of throwing", async () => {
    const onLog = jest.fn();
    const accessGuard = createAccessGuard({ isAllowedChatId: () => true, onLog });

    accessGuard.guard(createContext(100) as never, () => Promise.reject(new Error("broken")));
    await flushPromiseList();

    expect(onLog).toHaveBeenCalledWith("error", "Update handler failed", {
      chatId: "100",
      updateType: "message",
      error: "broken",
    });
  });

  it("logs received and handled updates with duration when asked", async () => {
    const onLog = jest.fn();
    const accessGuard = createAccessGuard({ isAllowedChatId: () => true, onLog, shouldLogHandledUpdates: true });

    accessGuard.guard(createContext(100) as never, async () => undefined);
    await flushPromiseList();

    expect(onLog).toHaveBeenCalledWith("info", "Update received", { chatId: "100", updateType: "message" });
    expect(onLog).toHaveBeenCalledWith(
      "info",
      "Update handled",
      expect.objectContaining({ chatId: "100", durationMs: expect.any(Number) }),
    );
  });

  it("works as middleware for every update type", async () => {
    const accessGuard = createAccessGuard({ isAllowedChatId: (chatId) => chatId === "100" });
    const next = jest.fn().mockResolvedValue(undefined);

    await accessGuard.middleware(createContext(100) as never, next);
    await accessGuard.middleware(createContext(200, true) as never, next);

    expect(next).toHaveBeenCalledTimes(1);
  });
});
