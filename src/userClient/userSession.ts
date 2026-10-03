import type { StartUserSessionArgs } from "../types/userClient.types";
import { describeError } from "../utils/errorDescription";

const READABLE_ERROR_TEXT_BY_MARKER = new Map<string, string>([
  ["API_ID_INVALID", "Invalid Telegram API id — check the app credentials"],
  ["API_HASH_INVALID", "Invalid Telegram API hash — check the app credentials"],
  [
    "PHONE_NUMBER_INVALID",
    "Invalid phone number — check the phone number format",
  ],
]);

const NOT_AUTHORIZED_ERROR_TEXT =
  "Telegram session is not authorized: pass a valid session string, or pass loginPrompt to log in interactively";

const toReadableConnectError = (error: unknown): unknown => {
  const errorText = describeError(error);

  for (const [marker, readableText] of READABLE_ERROR_TEXT_BY_MARKER) {
    if (errorText.includes(marker)) {
      return new Error(readableText, { cause: error });
    }
  }

  return error;
};

const readSessionString = (args: StartUserSessionArgs): string =>
  args.client.session.save() ?? "";

const startUserSession = async (args: StartUserSessionArgs): Promise<void> => {
  try {
    await args.client.connect();

    const isAuthorized = await args.client.checkAuthorization();

    if (!isAuthorized) {
      const loginPrompt = args.loginPrompt;

      if (!loginPrompt) {
        await args.client.disconnect();

        throw new Error(NOT_AUTHORIZED_ERROR_TEXT);
      }

      await args.client.start({
        phoneNumber: loginPrompt.askPhoneNumber,
        phoneCode: loginPrompt.askPhoneCode,
        password: loginPrompt.askPassword,
        onError: (error) => {
          args.onLog?.("error", "Telegram login error", {
            error: describeError(error),
          });
        },
      });
    }
  } catch (error) {
    throw toReadableConnectError(error);
  }

  const sessionString = readSessionString(args);

  if (sessionString !== args.initialSessionString) {
    args.onLog?.(
      "info",
      "Telegram session string changed, save it to skip the login next time",
    );
    args.onSessionChanged?.(sessionString);
  }
};

export { NOT_AUTHORIZED_ERROR_TEXT, toReadableConnectError, startUserSession };
