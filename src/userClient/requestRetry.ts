import type { RunTelegramRequestWithRetryArgs } from "../types/userClient.types";
import { pause } from "../utils/pause";
import { describeError } from "../utils/errorDescription";
import { extractRequiredWaitSeconds } from "./floodWait";

const DEFAULT_MAX_CUMULATIVE_WAIT_SECONDS = 2 * 60 * 60;
const DEFAULT_BASE_RETRY_DELAY_MS = 2000;
const EXTRA_WAIT_MARGIN_SECONDS = 1;

const runTelegramRequestWithRetry = async <TResult>(
  args: RunTelegramRequestWithRetryArgs<TResult>,
): Promise<TResult> => {
  const maxCumulativeWaitSeconds =
    args.maxCumulativeWaitSeconds ?? DEFAULT_MAX_CUMULATIVE_WAIT_SECONDS;
  const baseRetryDelayMs = args.baseRetryDelayMs ?? DEFAULT_BASE_RETRY_DELAY_MS;
  let failedAttemptCount = 0;
  let cumulativeWaitSeconds = 0;

  while (true) {
    try {
      return await args.execute();
    } catch (error) {
      const requiredWaitSeconds = extractRequiredWaitSeconds(error);

      if (requiredWaitSeconds !== undefined) {
        cumulativeWaitSeconds += requiredWaitSeconds;

        if (cumulativeWaitSeconds > maxCumulativeWaitSeconds) {
          throw new Error(
            `${args.operationName}: Telegram keeps requiring pauses, ${cumulativeWaitSeconds} seconds waited in total`,
          );
        }

        args.onLog?.(
          "warn",
          "Telegram requires a pause, waiting and continuing from the same place",
          {
            operationName: args.operationName,
            requiredWaitSeconds,
            cumulativeWaitSeconds,
          },
        );
        await pause((requiredWaitSeconds + EXTRA_WAIT_MARGIN_SECONDS) * 1000);

        continue;
      }

      failedAttemptCount++;

      if (failedAttemptCount >= args.maxAttemptCount) {
        throw error;
      }

      const retryDelayMs = baseRetryDelayMs * 2 ** (failedAttemptCount - 1);

      args.onLog?.("warn", "Telegram request attempt failed, retrying", {
        operationName: args.operationName,
        failedAttemptCount,
        maxAttemptCount: args.maxAttemptCount,
        retryDelayMs,
        error: describeError(error),
      });
      await pause(retryDelayMs);
    }
  }
};

export { runTelegramRequestWithRetry };
