import type { Context, MiddlewareFn } from "telegraf";

import type { AccessGuard, CreateAccessGuardArgs } from "../types/bot.types";
import { describeError } from "../utils/errorDescription";

const UNKNOWN_CHAT_ID = "unknown";

const readChatId = (ctx: Context): string | null => {
  const chatId = ctx.chat?.id;

  return chatId === undefined ? null : String(chatId);
};

const createAccessGuard = (args: CreateAccessGuardArgs): AccessGuard => {
  const warnedForeignChatIdSet = new Set<string>();

  const isAllowedContext = (ctx: Context): boolean => {
    const chatId = readChatId(ctx);

    return chatId !== null && args.isAllowedChatId(chatId);
  };

  const logForeignChatOnce = (ctx: Context): void => {
    const chatId = readChatId(ctx) ?? UNKNOWN_CHAT_ID;

    if (warnedForeignChatIdSet.has(chatId)) {
      return;
    }

    warnedForeignChatIdSet.add(chatId);
    args.onLog?.("warn", "Update from a chat outside the allow-list ignored", {
      chatId,
      updateType: ctx.updateType,
    });
  };

  const rejectForeignUpdate = (ctx: Context): void => {
    logForeignChatOnce(ctx);

    if (ctx.callbackQuery) {
      ctx.answerCbQuery().catch((error: unknown) =>
        args.onLog?.("error", "answerCbQuery for a foreign chat failed", {
          error: describeError(error),
        }),
      );
    }
  };

  const runAllowedUpdate = async (
    ctx: Context,
    run: () => Promise<void>,
  ): Promise<void> => {
    const startedAtMs = Date.now();
    const logData = { chatId: readChatId(ctx), updateType: ctx.updateType };

    if (args.shouldLogHandledUpdates) {
      args.onLog?.("info", "Update received", logData);
    }

    try {
      await run();
    } catch (error) {
      args.onLog?.("error", "Update handler failed", {
        ...logData,
        error: describeError(error),
      });
    } finally {
      if (args.shouldLogHandledUpdates) {
        args.onLog?.("info", "Update handled", {
          ...logData,
          durationMs: Date.now() - startedAtMs,
        });
      }
    }
  };

  const guard = (ctx: Context, run: () => Promise<void>): void => {
    if (!isAllowedContext(ctx)) {
      rejectForeignUpdate(ctx);

      return;
    }

    runAllowedUpdate(ctx, run).catch(() => undefined);
  };

  const middleware: MiddlewareFn<Context> = async (ctx, next) => {
    if (!isAllowedContext(ctx)) {
      rejectForeignUpdate(ctx);

      return;
    }

    await runAllowedUpdate(ctx, next);
  };

  const getForeignChatIdList = (): string[] => [...warnedForeignChatIdSet];

  return { guard, middleware, isAllowedContext, getForeignChatIdList };
};

export { createAccessGuard };
