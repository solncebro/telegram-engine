import type { Telegraf, Telegram } from "telegraf";

import { repairMarkdownV2, stripMarkdownV2 } from "../message/markdownV2Repair";
import type {
  GuardedPayload,
  MarkdownV2GuardOptions,
  MarkdownV2GuardSettings,
  MarkdownV2ParseFailureEvent,
  MarkdownV2RepairEvent,
} from "../types/markdownV2Guard.types";
import { describeError } from "../utils/errorDescription";

const MARKDOWN_V2_PARSE_MODE = "MarkdownV2";
const PARSE_ENTITIES_FAILURE_MARKER = "can't parse entities";
const BAD_REQUEST_ERROR_CODE = 400;
const MARKDOWN_TEXT_FIELD_LIST = ["text", "caption"];

const guardOptionsByBot = new WeakMap<Telegraf, MarkdownV2GuardOptions>();
const guardedBotSet = new WeakSet<Telegraf>();
const guardedClientSet = new WeakSet<Telegram>();

const readField = (value: unknown, field: string): unknown => {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }

  return Reflect.get(value, field);
};

const logRepair = ({ method, firstLine, repairList }: MarkdownV2RepairEvent): void => {
  // Default only: an app that wants its own logger passes onRepair to configureMarkdownV2Guard.
  // eslint-disable-next-line no-console
  console.warn("[telegram-engine] MarkdownV2 text repaired before sending", { method, firstLine, repairList });
};

const logParseFailure = ({ method, text, error }: MarkdownV2ParseFailureEvent): void => {
  // eslint-disable-next-line no-console
  console.error("[telegram-engine] Telegram refused MarkdownV2, resending as plain text", { method, text, error: describeError(error) });
};

const readGuardSettings = (bot: Telegraf): MarkdownV2GuardSettings => {
  const options = guardOptionsByBot.get(bot) ?? {};

  return {
    allowedMarkupList: options.allowedMarkupList,
    onRepair: options.onRepair ?? logRepair,
    onParseFailure: options.onParseFailure ?? logParseFailure,
  };
};

/** A failing report callback must never cost the message itself. */
const notifySafely = (notify: () => void): void => {
  try {
    notify();
  } catch {
    // The report is lost; the send goes on.
  }
};

const isMarkdownV2Record = (value: unknown): value is object =>
  readField(value, "parse_mode") === MARKDOWN_V2_PARSE_MODE;

const isParseEntitiesFailure = (error: unknown): boolean => {
  const response = readField(error, "response");
  const description = readField(response, "description");

  return (
    readField(response, "error_code") === BAD_REQUEST_ERROR_CODE &&
    typeof description === "string" &&
    description.includes(PARSE_ENTITIES_FAILURE_MARKER)
  );
};

// Shallow copies only: the caller may reuse its payload, and telegraf itself rewrites fields of the object it sends.
const rewriteRecord = <TRecord extends object>(record: TRecord, rewriteText: (text: string) => string, isPlain: boolean): TRecord => {
  const copy = Object.assign({}, record);

  for (const field of MARKDOWN_TEXT_FIELD_LIST) {
    const value = readField(record, field);

    if (typeof value === "string") {
      Reflect.set(copy, field, rewriteText(value));
    }
  }

  if (isPlain) {
    Reflect.deleteProperty(copy, "parse_mode");
  }

  return copy;
};

const rewriteMediaItem = (item: unknown, rewriteText: (text: string) => string, isPlain: boolean): unknown =>
  isMarkdownV2Record(item) ? rewriteRecord(item, rewriteText, isPlain) : item;

/** Text and caption follow the payload's own parse_mode; a media item's caption follows the item's parse_mode. */
const rewritePayload = <TPayload>(payload: TPayload, rewriteText: (text: string) => string, isPlain: boolean): TPayload => {
  if (typeof payload !== "object" || payload === null) {
    return payload;
  }

  const rewritten = isMarkdownV2Record(payload) ? rewriteRecord(payload, rewriteText, isPlain) : payload;
  const media = readField(payload, "media");

  if (Array.isArray(media)) {
    const mediaList: unknown[] = media;

    return mediaList.some(isMarkdownV2Record)
      ? Object.assign({}, rewritten, { media: mediaList.map((item) => rewriteMediaItem(item, rewriteText, isPlain)) })
      : rewritten;
  }

  return isMarkdownV2Record(media)
    ? Object.assign({}, rewritten, { media: rewriteRecord(media, rewriteText, isPlain) })
    : rewritten;
};

const repairPayload = <TPayload>(method: string, payload: TPayload, settings: MarkdownV2GuardSettings): GuardedPayload<TPayload> => {
  const markdownTextList: string[] = [];
  const repairText = (text: string): string => {
    const { text: repairedText, repairList } = repairMarkdownV2(text, { allowedMarkupList: settings.allowedMarkupList });

    markdownTextList.push(repairedText);

    if (repairList.length > 0) {
      notifySafely(() => settings.onRepair({ method, firstLine: text.split("\n")[0], repairList }));
    }

    return repairedText;
  };
  const repairedPayload = rewritePayload(payload, repairText, false);

  return { payload: repairedPayload, markdownText: markdownTextList[0] ?? null };
};

const guardClient = (bot: Telegraf, telegram: Telegram): void => {
  // Test doubles of Telegraf in consumer apps may come without the client method; there is nothing to guard then.
  if (guardedClientSet.has(telegram) || typeof telegram.callApi !== "function") {
    return;
  }

  guardedClientSet.add(telegram);
  const originalCallApi = telegram.callApi.bind(telegram);
  const guardedCallApi: Telegram["callApi"] = async (method, payload, options) => {
    const settings = readGuardSettings(bot);
    const { payload: repairedPayload, markdownText } = repairPayload(method, payload, settings);

    if (markdownText === null) {
      return originalCallApi(method, payload, options);
    }

    try {
      return await originalCallApi(method, repairedPayload, options);
    } catch (error: unknown) {
      if (!isParseEntitiesFailure(error)) {
        throw error;
      }

      notifySafely(() => settings.onParseFailure({ method, text: markdownText, error }));
      const stripText = (text: string): string => stripMarkdownV2(text, { allowedMarkupList: settings.allowedMarkupList });

      return await originalCallApi(method, rewritePayload(payload, stripText, true), options);
    }
  };

  telegram.callApi = guardedCallApi;
};

/**
 * Repairs every outgoing MarkdownV2 text and caption of the bot, and resends once as plain text when
 * Telegram still refuses the markup: one unescaped character used to cost the whole message.
 * Covers the bot's own client and the client telegraf creates for each update (ctx.reply, ctx.editMessageText).
 */
const installMarkdownV2Guard = (bot: Telegraf): void => {
  if (guardedBotSet.has(bot)) {
    return;
  }

  guardedBotSet.add(bot);
  guardClient(bot, bot.telegram);

  if (typeof bot.use === "function") {
    bot.use((ctx, next) => {
      guardClient(bot, ctx.telegram);

      return next();
    });
  }
};

/** Options are read at call time, so a bot created elsewhere can be configured after creation. */
const configureMarkdownV2Guard = (bot: Telegraf, options: MarkdownV2GuardOptions): void => {
  guardOptionsByBot.set(bot, { ...guardOptionsByBot.get(bot), ...options });
};

export { installMarkdownV2Guard, configureMarkdownV2Guard };
