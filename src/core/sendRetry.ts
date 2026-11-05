import type { LogFunction } from "../types/bot.types";
import { describeError } from "../utils/errorDescription";
import { pause } from "../utils/pause";

const MAX_RATE_LIMIT_RETRY_COUNT = 3;
const MIN_RATE_LIMIT_PAUSE_MS = 1000;
const NETWORK_RETRY_DELAY_MS_LIST = [1000, 3000];
const NETWORK_FAILURE_MARKER_LIST = ["ETIMEDOUT", "ECONNRESET", "fetch failed"];

const readRecordField = (value: unknown, field: string): unknown =>
  value !== null && typeof value === "object" && field in value
    ? (value as Record<string, unknown>)[field]
    : undefined;

/** Seconds Telegram asked to wait, or null when the refusal is not a rate limit. */
const readRetryAfterSeconds = (error: unknown): number | null => {
  const response = readRecordField(error, "response");

  if (readRecordField(response, "error_code") !== 429 && readRecordField(error, "code") !== 429) {
    return null;
  }

  const retryAfter = readRecordField(readRecordField(response, "parameters"), "retry_after");

  return typeof retryAfter === "number" && Number.isFinite(retryAfter) ? retryAfter : 0;
};

const isNetworkFailure = (error: unknown): boolean => {
  if (!(error instanceof Error)) {
    return false;
  }

  const codeList = [readRecordField(error, "code"), readRecordField(error.cause, "code")];

  return NETWORK_FAILURE_MARKER_LIST.some((marker) => codeList.includes(marker) || error.message.includes(marker));
};

/**
 * A send that Telegram refused for speed, or that a dropped connection lost, is tried again a few times:
 * one such moment used to cost the whole message.
 */
const runWithSendRetry = async <TResult>(operation: () => Promise<TResult>, onLog?: LogFunction): Promise<TResult> => {
  let rateLimitRetryCount = 0;
  let networkRetryCount = 0;

  while (true) {
    try {
      return await operation();
    } catch (error) {
      const retryAfterSeconds = readRetryAfterSeconds(error);

      if (retryAfterSeconds !== null && rateLimitRetryCount < MAX_RATE_LIMIT_RETRY_COUNT) {
        rateLimitRetryCount++;
        const pauseMs = Math.max(MIN_RATE_LIMIT_PAUSE_MS, retryAfterSeconds * 1000);

        onLog?.("Telegram asked to slow down, the send is retried", { pauseMs, retryCount: rateLimitRetryCount });
        await pause(pauseMs);

        continue;
      }

      const networkDelayMs = NETWORK_RETRY_DELAY_MS_LIST[networkRetryCount];

      if (networkDelayMs !== undefined && isNetworkFailure(error)) {
        networkRetryCount++;

        onLog?.("The send was lost on the network, retrying", { pauseMs: networkDelayMs, retryCount: networkRetryCount, error: describeError(error) });
        await pause(networkDelayMs);

        continue;
      }

      throw error;
    }
  }
};

export { runWithSendRetry };
