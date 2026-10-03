import type {
  ConnectionWatchdog,
  ConnectionWatchdogArgs,
} from "../types/userClient.types";
import { describeError } from "../utils/errorDescription";

const DEFAULT_WATCHDOG_INTERVAL_MS = 60_000;
const DEFAULT_PROBE_TIMEOUT_MS = 15_000;

const runWithTimeout = async (
  operation: () => Promise<void>,
  timeoutMs: number,
): Promise<void> => {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Telegram probe timed out after ${timeoutMs} ms`)),
      timeoutMs,
    );
    timer.unref();
  });

  try {
    await Promise.race([operation(), timeoutPromise]);
  } finally {
    clearTimeout(timer);
  }
};

const createConnectionWatchdog = (
  args: ConnectionWatchdogArgs,
): ConnectionWatchdog => {
  let intervalTimer: NodeJS.Timeout | null = null;
  let isHealthyState = true;
  let isCheckRunning = false;

  const probe = (): Promise<void> => runWithTimeout(args.probe, args.probeTimeoutMs);

  const markLost = (error: unknown): void => {
    if (!isHealthyState) {
      return;
    }

    isHealthyState = false;
    args.onLog?.("warn", "Telegram connection lost, reconnecting", {
      error: describeError(error),
    });

    try {
      args.onConnectionLost?.(error);
    } catch (handlerError) {
      args.onLog?.("error", "onConnectionLost handler failed", {
        error: describeError(handlerError),
      });
    }
  };

  const markRestored = async (): Promise<void> => {
    isHealthyState = true;
    args.onLog?.("info", "Telegram connection restored");

    try {
      await args.onConnectionRestored?.();
    } catch (handlerError) {
      args.onLog?.("error", "onConnectionRestored handler failed", {
        error: describeError(handlerError),
      });
    }
  };

  const reconnectAndProbe = async (): Promise<void> => {
    try {
      await args.reconnect();
      await probe();
    } catch (error) {
      args.onLog?.("warn", "Telegram reconnect attempt failed", {
        error: describeError(error),
      });

      return;
    }

    await markRestored();
  };

  const checkNow = async (): Promise<void> => {
    if (isCheckRunning) {
      return;
    }

    isCheckRunning = true;

    try {
      if (isHealthyState) {
        try {
          await probe();

          return;
        } catch (error) {
          markLost(error);
        }
      }

      await reconnectAndProbe();
    } finally {
      isCheckRunning = false;
    }
  };

  const start = (): void => {
    if (intervalTimer !== null || args.intervalMs <= 0) {
      return;
    }

    intervalTimer = setInterval(() => {
      checkNow().catch((error: unknown) =>
        args.onLog?.("error", "Telegram connection check failed", {
          error: describeError(error),
        }),
      );
    }, args.intervalMs);
    intervalTimer.unref();
  };

  const stop = (): void => {
    if (intervalTimer === null) {
      return;
    }

    clearInterval(intervalTimer);
    intervalTimer = null;
  };

  const isHealthy = (): boolean => isHealthyState;

  return { start, stop, checkNow, isHealthy };
};

export {
  DEFAULT_WATCHDOG_INTERVAL_MS,
  DEFAULT_PROBE_TIMEOUT_MS,
  createConnectionWatchdog,
};
