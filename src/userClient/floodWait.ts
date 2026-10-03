import {
  FloodTestPhoneWaitError,
  FloodWaitError,
  SlowModeWaitError,
} from "telegram/errors";

const WAIT_MESSAGE_PATTERN_LIST = [
  /A wait of (\d+) seconds is required/,
  /FLOOD_WAIT_(\d+)/,
];

const extractRequiredWaitSeconds = (error: unknown): number | undefined => {
  if (
    error instanceof FloodWaitError ||
    error instanceof SlowModeWaitError ||
    error instanceof FloodTestPhoneWaitError
  ) {
    return error.seconds;
  }

  if (!(error instanceof Error)) {
    return undefined;
  }

  for (const pattern of WAIT_MESSAGE_PATTERN_LIST) {
    const matched = error.message.match(pattern);

    if (matched) {
      return parseInt(matched[1], 10);
    }
  }

  return undefined;
};

export { extractRequiredWaitSeconds };
