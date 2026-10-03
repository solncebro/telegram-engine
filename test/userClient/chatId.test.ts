import {
  isSameChannelChatId,
  toBareChannelId,
  toMarkedChannelChatId,
} from "../../src/userClient/chatId";

describe("chat id helpers", () => {
  it("strips the channel prefix", () => {
    expect(toBareChannelId("-1001234567")).toBe("1234567");
    expect(toBareChannelId("1234567")).toBe("1234567");
  });

  it("adds the channel prefix to a bare id and keeps marked ids", () => {
    expect(toMarkedChannelChatId("1234567")).toBe("-1001234567");
    expect(toMarkedChannelChatId("-1001234567")).toBe("-1001234567");
    expect(toMarkedChannelChatId("-42")).toBe("-42");
  });

  it("compares the bare and the marked form of one channel", () => {
    expect(isSameChannelChatId("-1001234567", "1234567")).toBe(true);
    expect(isSameChannelChatId(" 1234567 ", "-1001234567")).toBe(true);
    expect(isSameChannelChatId("-1001234567", "-1007654321")).toBe(false);
  });
});
