import { createUserClient } from "../../src/userClient/userClient";

describe("createUserClient", () => {
  it("does not connect on creation and refuses calls before start", async () => {
    const userClient = createUserClient({ apiId: 1, apiHash: "hash", sessionString: "", libraryLogLevel: "none" });

    expect(userClient.isConnected()).toBe(false);
    await expect(userClient.getMe()).rejects.toThrow("Telegram user client is not started, call start() first");
    await expect(userClient.checkInvite("abc")).rejects.toThrow("not started");
    await expect(userClient.getLatestMessageId("-1001")).rejects.toThrow("not started");
    await expect(userClient.listJoinedChannels()).rejects.toThrow("not started");
    await expect(userClient.stop()).resolves.toBeUndefined();
  });
});
