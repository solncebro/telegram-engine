import {
  NOT_AUTHORIZED_ERROR_TEXT,
  startUserSession,
  toReadableConnectError,
} from "../../src/userClient/userSession";

const createFakeClient = (isAuthorized: boolean, savedSession = "session-a") => {
  const client = {
    connect: jest.fn().mockResolvedValue(true),
    checkAuthorization: jest.fn().mockResolvedValue(isAuthorized),
    start: jest.fn().mockResolvedValue(undefined),
    disconnect: jest.fn().mockResolvedValue(undefined),
    session: { save: jest.fn().mockReturnValue(savedSession) },
  };

  return client;
};

describe("startUserSession", () => {
  it("connects an authorized session without asking anything", async () => {
    const client = createFakeClient(true);
    const onSessionChanged = jest.fn();

    await startUserSession({
      client: client as never,
      initialSessionString: "session-a",
      onSessionChanged,
    });

    expect(client.start).not.toHaveBeenCalled();
    expect(onSessionChanged).not.toHaveBeenCalled();
  });

  it("throws a clear error when not authorized and no login prompt was given", async () => {
    const client = createFakeClient(false);

    await expect(
      startUserSession({ client: client as never, initialSessionString: "" }),
    ).rejects.toThrow(NOT_AUTHORIZED_ERROR_TEXT);
    expect(client.start).not.toHaveBeenCalled();
    expect(client.disconnect).toHaveBeenCalledTimes(1);
  });

  it("logs in through the prompts and reports the new session only when it changed", async () => {
    const client = createFakeClient(false, "session-new");
    const onSessionChanged = jest.fn();
    const loginPrompt = {
      askPhoneNumber: jest.fn().mockResolvedValue("+100"),
      askPhoneCode: jest.fn().mockResolvedValue("12345"),
      askPassword: jest.fn().mockResolvedValue("secret"),
    };

    await startUserSession({
      client: client as never,
      initialSessionString: "",
      loginPrompt,
      onSessionChanged,
    });

    expect(client.start).toHaveBeenCalledWith(
      expect.objectContaining({
        phoneNumber: loginPrompt.askPhoneNumber,
        phoneCode: loginPrompt.askPhoneCode,
        password: loginPrompt.askPassword,
      }),
    );
    expect(onSessionChanged).toHaveBeenCalledWith("session-new");
  });

  it("turns credential errors into readable ones", async () => {
    const client = createFakeClient(true);

    client.connect.mockRejectedValue(new Error("400: API_ID_INVALID (caused by auth.SendCode)"));

    await expect(
      startUserSession({ client: client as never, initialSessionString: "x" }),
    ).rejects.toThrow("Invalid Telegram API id — check the app credentials");
  });
});

describe("toReadableConnectError", () => {
  it("keeps unknown errors as they are", () => {
    const error = new Error("socket closed");

    expect(toReadableConnectError(error)).toBe(error);
  });

  it("recognises the hash and phone errors", () => {
    expect(String(toReadableConnectError(new Error("API_HASH_INVALID")))).toContain("API hash");
    expect(String(toReadableConnectError(new Error("PHONE_NUMBER_INVALID")))).toContain("phone number");
  });
});
