import { createUserUpdateDispatcher } from "../../src/userClient/updateDispatcher";
import { buildChannelMessage } from "./telegramMessageFixture";

describe("createUserUpdateDispatcher", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("delivers only messages of allowed chats, accepting the bare channel id", async () => {
    const dispatcher = createUserUpdateDispatcher({ albumWaitMs: 10 });
    const onNewMessage = jest.fn();

    dispatcher.subscribe({ chatIdList: ["1234567"], onNewMessage });

    await dispatcher.dispatchNewMessage(buildChannelMessage({ id: 1, channelId: "1234567", text: "a" }));
    await dispatcher.dispatchNewMessage(buildChannelMessage({ id: 2, channelId: "7654321", text: "b" }));

    expect(onNewMessage).toHaveBeenCalledTimes(1);
    expect(onNewMessage.mock.calls[0][0]).toMatchObject({ chatId: "-1001234567", messageId: 1, text: "a" });
  });

  it("delivers everything to a subscription without a chat filter", async () => {
    const dispatcher = createUserUpdateDispatcher({ albumWaitMs: 10 });
    const onNewMessage = jest.fn();

    dispatcher.subscribe({ onNewMessage });
    await dispatcher.dispatchNewMessage(buildChannelMessage({ id: 1, channelId: "999" }));

    expect(onNewMessage).toHaveBeenCalledTimes(1);
  });

  it("assembles a live album into one message", async () => {
    jest.useFakeTimers();

    const dispatcher = createUserUpdateDispatcher({ albumWaitMs: 1500 });
    const onNewMessage = jest.fn();

    dispatcher.subscribe({ chatIdList: ["-1001234567"], onNewMessage });
    await dispatcher.dispatchNewMessage(buildChannelMessage({ id: 5, groupedId: "77", hasPhoto: true, text: "signal" }));
    await dispatcher.dispatchNewMessage(buildChannelMessage({ id: 6, groupedId: "77", hasPhoto: true }));

    expect(onNewMessage).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1500);

    expect(onNewMessage).toHaveBeenCalledTimes(1);
    expect(onNewMessage.mock.calls[0][0]).toMatchObject({
      messageId: 5,
      messageIdList: [5, 6],
      photoCount: 2,
      text: "signal",
      groupedId: "77",
    });
  });

  it("flushes a pending album on demand", async () => {
    const dispatcher = createUserUpdateDispatcher({ albumWaitMs: 60_000 });
    const onNewMessage = jest.fn();

    dispatcher.subscribe({ onNewMessage });
    await dispatcher.dispatchNewMessage(buildChannelMessage({ id: 5, groupedId: "77" }));
    await dispatcher.flushPendingAlbumList();

    expect(onNewMessage).toHaveBeenCalledTimes(1);
  });

  it("dispatches edited messages through the chat filter", async () => {
    const dispatcher = createUserUpdateDispatcher({ albumWaitMs: 10 });
    const onEditedMessage = jest.fn();
    const onNewMessage = jest.fn();

    dispatcher.subscribe({ chatIdList: ["-1001234567"], onEditedMessage, onNewMessage });
    await dispatcher.dispatchEditedMessage(buildChannelMessage({ id: 9, text: "fixed", editDate: 1_700_000_100 }));
    await dispatcher.dispatchEditedMessage(buildChannelMessage({ id: 9, channelId: "1", text: "other" }));

    expect(onNewMessage).not.toHaveBeenCalled();
    expect(onEditedMessage).toHaveBeenCalledTimes(1);
    expect(onEditedMessage.mock.calls[0][0]).toMatchObject({
      messageId: 9,
      text: "fixed",
      editDate: 1_700_000_100_000,
    });
  });

  it("dispatches deletions; a deletion without a chat goes only to unfiltered subscriptions", async () => {
    const dispatcher = createUserUpdateDispatcher({ albumWaitMs: 10 });
    const filteredOnDeleted = jest.fn();
    const unfilteredOnDeleted = jest.fn();

    dispatcher.subscribe({ chatIdList: ["1234567"], onDeletedMessage: filteredOnDeleted });
    dispatcher.subscribe({ onDeletedMessage: unfilteredOnDeleted });

    await dispatcher.dispatchDeletedMessage({ chatId: "-1001234567", messageIdList: [1, 2] });
    await dispatcher.dispatchDeletedMessage({ chatId: null, messageIdList: [3] });

    expect(filteredOnDeleted).toHaveBeenCalledTimes(1);
    expect(filteredOnDeleted).toHaveBeenCalledWith({ chatId: "-1001234567", messageIdList: [1, 2] });
    expect(unfilteredOnDeleted).toHaveBeenCalledTimes(2);
  });

  it("isolates a failing handler from the others and logs it", async () => {
    const onLog = jest.fn();
    const dispatcher = createUserUpdateDispatcher({ albumWaitMs: 10, onLog });
    const healthyHandler = jest.fn();

    dispatcher.subscribe({ onNewMessage: () => { throw new Error("boom"); } });
    dispatcher.subscribe({ onNewMessage: healthyHandler });
    await dispatcher.dispatchNewMessage(buildChannelMessage({ id: 1 }));

    expect(healthyHandler).toHaveBeenCalledTimes(1);
    expect(onLog).toHaveBeenCalledWith("error", "Telegram user update handler failed", {
      eventName: "newMessage",
      error: "boom",
    });
  });

  it("stops delivering after unsubscribe", async () => {
    const dispatcher = createUserUpdateDispatcher({ albumWaitMs: 10 });
    const onNewMessage = jest.fn();
    const unsubscribe = dispatcher.subscribe({ onNewMessage });

    unsubscribe();
    await dispatcher.dispatchNewMessage(buildChannelMessage({ id: 1 }));

    expect(onNewMessage).not.toHaveBeenCalled();
    expect(dispatcher.getSubscriptionCount()).toBe(0);
  });
});
