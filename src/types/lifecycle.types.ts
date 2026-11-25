import type { Context, Telegram } from "telegraf";

import type { MessageTracker } from "./message.types";
import type { RawInlineKeyboardMarkup } from "./keyboard.types";
import type { InlineKeyboard } from "./menu.types";

interface MenuSurface {
  telegram: Telegram;
  chatId: string;
  tracker: MessageTracker;
}

type MenuLogLevel = "warn" | "error";

type MenuLogFunction = (
  level: MenuLogLevel,
  message: string,
  meta?: Record<string, unknown>,
) => void;

type ResolveSurface = (ctx: Context | null) => MenuSurface | null;

type ReplaceMenuArgs =
  | {
      shouldCloseOnly: true;
      isCurrent?: () => boolean;
      /** The pressed (callback) message is not a menu screen (a notice or an outcome message whose button
       *  opens a menu): it is neither deleted nor edited, and is left out of the tracked list too. */
      shouldKeepPressedMessage?: boolean;
    }
  | {
      shouldCloseOnly?: false;
      isCurrent?: () => boolean;
      /** The pressed (callback) message is not a menu screen (a notice or an outcome message whose button
       *  opens a menu): it is neither deleted nor edited, and is left out of the tracked list too. */
      shouldKeepPressedMessage?: boolean;
      text: string;
      /** Raw buttons, or the markup of a keyboard from the keyboard builder (`buildRows(...).reply_markup`). */
      replyMarkup?: RawInlineKeyboardMarkup | InlineKeyboard["reply_markup"];
      extra?: Record<string, unknown>;
      isPlainText?: boolean;
      chartFileIdList?: string[];
      onChartMessagesUpdated?: (newChartIdList: number[]) => void;
    };

interface CreateMenuReplacerArgs {
  resolveSurface: ResolveSurface;
  isCurrent?: (ctx: Context | null) => boolean;
  onLog?: MenuLogFunction;
}

/** A chat step the current async flow is running inside (the menu queue's re-entry check). */
interface ActiveMenuStep {
  tracker: MessageTracker;
  chatId: string;
}

interface MenuReplacer {
  runExclusive: <TResult>(
    ctx: Context | null,
    operation: () => Promise<TResult>,
  ) => Promise<TResult | null>;
  replaceMenu: (
    ctx: Context | null,
    args: ReplaceMenuArgs,
  ) => Promise<number | null>;
  sendMenuResult: (
    ctx: Context,
    text: string,
    extra?: Record<string, unknown>,
  ) => Promise<number>;
  deleteTrackedMessages: (
    ctx: Context | null,
    excludeMessageId?: number,
  ) => Promise<void>;
}

type LoadingMode = "replace-text" | "strip-keyboard";

interface LoadingHandle {
  finalize: (
    text: string,
    extra?: Record<string, unknown>,
  ) => Promise<number | null>;
  fail: (errorText: string, extra?: Record<string, unknown>) => Promise<void>;
  clear: () => Promise<void>;
}

interface CreateLoadingControllerArgs {
  menuReplacer: MenuReplacer;
  resolveSurface: ResolveSurface;
  defaultLoadingText: string;
  onLog?: MenuLogFunction;
}

interface LoadingController {
  startCallbackLoading: (
    ctx: Context,
    mode: LoadingMode,
    loadingText?: string,
  ) => Promise<LoadingHandle>;
  startHearsLoading: (ctx: Context, loadingText?: string) => Promise<LoadingHandle>;
}

interface BuildDismissReplyMarkupArgs {
  text: string;
  callbackData?: string;
}

export type {
  MenuSurface,
  MenuLogLevel,
  MenuLogFunction,
  ResolveSurface,
  ReplaceMenuArgs,
  CreateMenuReplacerArgs,
  MenuReplacer,
  ActiveMenuStep,
  LoadingMode,
  LoadingHandle,
  CreateLoadingControllerArgs,
  LoadingController,
  BuildDismissReplyMarkupArgs,
};
