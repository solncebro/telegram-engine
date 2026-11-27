# Changelog

## 0.8.1

Send retry is now public.

### Features

**Core**
- **`runWithSendRetry(operation, onLog?)`** — Exported from the package root. The same retry `createSender().sendMessage` uses since 0.7.0: on a 429 answer up to 3 retries after the pause Telegram asked for (at least 1 s); on a network failure (`ETIMEDOUT`, `ECONNRESET`, `fetch failed`) up to 2 retries after 1 s and 3 s; other errors and exhausted retries are thrown. Lets a consumer wrap its own Telegram calls (photos, albums, edits) without copying the logic.

## 0.8.0

MarkdownV2 guard on every bot: one unescaped character no longer costs the whole message.

### Features

**Core**
- **`installMarkdownV2Guard(bot)`** — Installed by `createBot` right after the Telegraf instance is created, before any middleware. Wraps `callApi` of the bot's own client and, through a first middleware, of the client telegraf creates for each update (`ctx.reply`, `ctx.editMessageText`, ...). Every call with `parse_mode: "MarkdownV2"` has its `text` and `caption` repaired; media items (`sendMediaGroup`, `editMessageMedia`) are repaired by their own `parse_mode`. The caller's payload is never mutated. When Telegram still answers 400 `can't parse entities`, the call is resent once as plain text (`parse_mode` removed, text stripped of markup); a failure of that resend is thrown. Other errors (429, network) are thrown untouched, so the send retry of `createSender` works as before. A client is never wrapped twice. Can be called on a raw Telegraf instance too.
- **`configureMarkdownV2Guard(bot, { allowedMarkupList?, onRepair?, onParseFailure? })`** — Per-bot options, read at call time, so a bot created by another library can be configured after creation. Defaults: all markup kinds; `onRepair` → `console.warn`, `onParseFailure` → `console.error`, both with a `[telegram-engine]` prefix. A throwing callback does not stop the send. Types `MarkdownV2GuardOptions`, `MarkdownV2RepairEvent`, `MarkdownV2ParseFailureEvent`.

**Message**
- **`repairMarkdownV2(text, { allowedMarkupList? })`** — Escape-aware repair of hand-built MarkdownV2: text Telegram accepts comes back unchanged with an empty `repairList`; whatever Telegram would refuse (raw reserved characters, unpaired or misnested markers, a dangling backslash, markup kinds outside `allowedMarkupList`) is escaped, never deleted. Idempotent. Each repair reports its position in the input and a reason (`unescaped_reserved`, `unpaired_marker`, `misnested_marker`, `disallowed_markup`, `dangling_backslash`). Types `MarkdownV2MarkupKind`, `MarkdownV2RepairReason`, `MarkdownV2RepairItem`, `RepairMarkdownV2Options`, `RepairMarkdownV2Result`.
- **`stripMarkdownV2(text, { allowedMarkupList? })`** — Plain reading by the same parser: markup removed, escapes resolved, a link reduced to its text.

## 0.7.0

Last-sent-message observer, send retry, a per-chat menu queue and a MarkdownV2 backslash fix.

### Features

**Message**
- **`createChatMessageObserver({ bot, chatIdList })`** — Tracks the id of the last outgoing message per listed chat: `getLastMessageId(chatId)` (number or `null`) and `stop()`. Counts successful sends, copies and forwards (albums included) into the listed chats only; incoming messages, edits and reads are not counted. Deleting the last counted message through the same client resets the chat's id; `stop()` restores the bot client's original method. Types `ChatMessageObserver`, `CreateChatMessageObserverArgs`.

**Menu**
- **`createMenuReplacer` — `runExclusive(ctx, operation)`** — Runs the steps of one chat one at a time, in the order they were queued (a chat is the pair of message tracker and chat id). A step longer than 60 s no longer holds the queue (a warning is logged, the next step starts). A call from inside a running step of the same chat runs at once instead of waiting for itself. Returns `null` when the surface cannot be resolved or the step is outdated.
- **`isCurrent`** — Optional check in `createMenuReplacer({ isCurrent(ctx) })` and in `ReplaceMenuArgs` (`isCurrent()`): when it returns `false`, `replaceMenu` and queued steps do nothing and return `null`. New type `ActiveMenuStep`.

**Core**
- **`createSender` — send retry** — `sendMessage` now goes through `runWithSendRetry`: on a 429 answer it retries up to 3 times after the pause Telegram asked for (at least 1 s); on a network failure (`ETIMEDOUT`, `ECONNRESET`, `fetch failed`) it retries up to 2 times after 1 s and 3 s. Other errors are thrown as before.

### Fixes

- **`escapeMarkdownV2Text` / `escapeMarkdownV2WithFormatting`** — The backslash is now escaped (first in the special character list). Before, `a\_b` left the backslash as it was, the next character read as already escaped, and Telegram refused the whole message.

### Changed

- **`CLAUDE.md`** — Rule for crypto apps: every instrument name in message texts and photo captions goes through `formatClickableText` with MarkdownV2 enabled.

## 0.6.0

Telegram user-account client (gramjs) and bot helpers that every app used to copy.

### Features

**User client** (new layer `userClient/`, runtime dependency `telegram` ^2.26.22)
- **`createUserClient(args)`** — User-account client: `start` / `stop` / `isConnected` / `getSessionString` / `getMe` / `subscribe` / `iterateHistory` / `getLatestMessageId` / `downloadPhoto` / `checkInvite` / `joinByInvite` / `listJoinedChannels` / `getRawClient`. No `process.env`, no readline; logging through `onLog(level, message, data)`, the session string only through `onSessionChanged`.
- **Lazy login** — Interactive login only when the session is not authorized AND `loginPrompt` was passed; otherwise a clear error. Readable errors for `API_ID_INVALID`, `API_HASH_INVALID`, `PHONE_NUMBER_INVALID`.
- **`subscribe({ chatIdList?, onNewMessage?, onEditedMessage?, onDeletedMessage? })`** — Chat allow-list (marked `-100<id>` or bare channel id), per-handler error isolation, new/edited/deleted events. Live albums are buffered by `groupedId` (`albumWaitMs`, default 1500 ms) and delivered as one message. Telegram delete events are not guaranteed.
- **`iterateHistory({ chatId, afterMessageId?, startFromDateUnix?, maxMessageCount? })`** — Ascending history with FloodWait-aware retry and album assembly; `afterMessageId` fills the gap after downtime.
- **`getLatestMessageId(chatId)`** — Newest message id of a chat (null when empty) without reading history, with FloodWait-aware retry; the starting point for a consumer that listens live only.
- **`checkInvite(hash)`** — `member` (chat id + title) / `notMember` (title, participants count, request needed) / `invalid`; never joins. **`joinByInvite(hash)`** joins only on explicit call.
- **`listJoinedChannels()`** — Channels and supergroups the account is already in (`chatId` marked `-100<id>`, `title`, `isBroadcast`), with FloodWait-aware retry; also fills the dialog cache. The way to find a private channel joined through a paid bot or a one-time link that left no reusable invite. `mapJoinedChannelList` is exported on its own.
- **Connection watchdog** — Periodic `updates.GetState` probe (default every 60 s, 15 s timeout); on failure reconnects and emits `onConnectionLost` / `onConnectionRestored`. Timers are unref'd and stopped on `stop()`.
- **`TelegramUserMessage`** — One normalized model: `chatId`, `messageId`, `messageIdList`, `senderId`, `date` / `editDate` (ms), `text`, `replyToMessageId`, `groupedId`, `partList`, `photoCount`, `raw`.
- Building blocks exported on their own: `normalizeTelegramUserMessage`, `extractMessageReplyInfo`, `iterateAssembledPostList`, `createLiveAlbumAssembler`, `extractRequiredWaitSeconds`, `runTelegramRequestWithRetry`, `iterateTelegramMessagePageList`, `createConnectionWatchdog`, `mapJoinedChannelList`, `toBareChannelId`, `toMarkedChannelChatId`, `isSameChannelChatId`.

**Menu**
- **`createMenuReplacer` — `replaceMenu({ replyMarkup })`** also takes the markup of a keyboard from the keyboard builder (`buildRows(...).reply_markup`), not only raw buttons: an app that builds its screens with `createKeyboardBuilder` hands them to the replacer as they are.

**Core**
- **`createAccessGuard`** — One gate for every update kind (`guard(ctx, run)` wrapper and `middleware`): strangers get silence, a stranger's button press is answered silently, each unknown chat is logged once, handler errors are logged instead of thrown.
- **`createAccessControl` — `shouldAllowAllWhenEmpty`** — Controls whether an empty allow-list lets everyone in (default `true`, the previous behaviour).

**Input**
- **`createNumericSettingInput`** — Generic "edit numeric setting" flow on top of `createInputStateManager`: prompt text, validation (positive, zero-allowed keys, whole numbers, min/max), `saveValue`, `onSaved`. Also `validateNumericSettingValue`, `buildNumericSettingPromptText`.
- **`createNumericSettingInput` — `textSet`, `isCommaDecimalAccepted`** — Optional `textSet` (`Partial<NumericSettingTextSet>`, merged over `DEFAULT_NUMERIC_SETTING_TEXT_SET`) replaces the prompt and every error text (including the "Send the number again." tail) for apps that talk a different language. `validateNumericSettingValue` and `buildNumericSettingPromptText` take the text set as an optional last argument (default: the English texts, unchanged). `isCommaDecimalAccepted` (default `false`) reads "0,1" as `0.1` — people type the decimal comma; existing bots keep rejecting it unless they opt in.
- **`createItemListEditor`** — Generic per-item list editor: list screen with a delete button per item and an add button, add prompt, input parsing, callback data parsing. Also `parseListItemInput`.

**Command**
- **`parseYesNoArgument`** — `yes`/`true` → `true`, `no`/`false` → `false`, anything else → `null`.
- **`buildCommandNameFromKey`** — `baseVolume` → `base_volume` (same behaviour as trade-engine `getCommandFromKey`).

**Types**
- **`log.types.ts`** — `LeveledLogLevel`, `LeveledLogFunction`.
- **`userClient.types.ts`** — `TelegramUserMessage`, `TelegramUserDeletedMessage`, `SubscribeUserUpdatesArgs`, `CreateUserClientArgs`, `UserClient`, invite results, `ConnectionWatchdog`, `LiveAlbumAssembler` and related types.
- `CreateAccessGuardArgs`, `AccessGuard`; numeric input and list editor types in `input.types.ts`.

### Improvements

- **Docs** — README sections for every new API, new `.claude/rules/user-client.md`, rule index updated; `exports.test.ts` covers the new public API.

---

## 0.5.0

Column layout for inline keyboards.

### Features

**Broadcast**
- **`sendToAll`** accepts an optional inline keyboard (`replyMarkup`).

**Menu**
- **`createKeyboardBuilder(encoder, defaultLayout?)`** — Optional builder-level `KeyboardLayout` (`{ columnCount }`): every `build` lays its flat button list out `columnCount` per row (default 1 — one button per row, exactly as before). A menu of eight buttons one under another filled a whole phone screen; two columns halve it without a hand-rolled keyboard in every bot.
- **`build(buttonConfigList, navigationConfig?, layout?)`** — Third optional argument overrides the builder's column count for one keyboard. The navigation pair (Back / Main menu) stays the last row whatever the layout.
- **`buildRows(rowList, navigationConfig?)`** — Keeps the caller's rows exactly as given, for keyboards whose shape carries meaning (a headline button alone on top, a fixed pair at the bottom); same encoder, same navigation row.

**Types**
- **`KeyboardLayout`** — `{ columnCount?: number }`.
- Extended **`KeyboardBuilder`** (`buildRows`, layout argument of `build`).

---

## 0.4.0

Inline keyboards on plain sends, a reusable broadcast primitive, paragraph-aware message splitting, and incoming-message cleanup middleware.

### Features

**Core**
- **`sender.sendMessage` — `replyMarkup`** — Optional inline keyboard on a plain send (`{ inline_keyboard: [...] }`), forwarded as `reply_markup`.
- **`sender.editMessageReplyMarkup(chatId, messageId, replyMarkup)`** — Replace a message's inline keyboard without touching its text (e.g. `{ inline_keyboard: [] }` removes the buttons).

**Broadcast**
- **`broadcastToRecipients`** — Generic per-recipient fan-out primitive: runs `sendToPeer(peer)` for every recipient in parallel, each in its own try/catch, so one failing chat never blocks the others. Agnostic to message kind and parse mode — the caller supplies the send operation. `createBroadcaster` (`sendToAll` / `sendChunkedToAll` / `sendAndPin`) is now built on top of it.

**Message**
- **`splitMessageByBoundary`** — Paragraph-aware splitting: cuts on blank lines first, falling back to line boundaries (and then to a standalone oversized line) only when a block exceeds the limit.
- **`sendSplitMessage`** — Splits via `splitMessageByBoundary` and sends the parts sequentially; the `sender` callback receives each part and its index. Decoupled from `TelegramSender`.
- **`TELEGRAM_MESSAGE_SPLIT_LIMIT`** — Default split limit (3500) for paragraph-aware splitting.
- **`applyIncomingMessageCleanup`** — Telegraf middleware that deletes every incoming user message in allowed chats, keeping only the bot's live menu and alerts. Always calls `next()`; benign delete errors are swallowed, others logged.
- **`logFailedTelegramAlert`** — Fire-and-forget helper that logs a rejected send promise via `console.error` without blocking the main flow.

**Types**
- **`BroadcastToRecipientsArgs`** — Args for the fan-out primitive.
- **`SendSplitMessageArgs`** — Args for `sendSplitMessage`.
- **`ApplyIncomingMessageCleanupArgs`** — Args for the cleanup middleware.
- Extended **`SendMessageArgs`** (`replyMarkup`) and **`TelegramSender`** (`editMessageReplyMarkup`).

### Improvements

- **`createBroadcaster`** — All three methods deduplicated onto `broadcastToRecipients`; `sendChunkedToAll` keeps its per-message try/catch and pause inside the per-peer callback.
- **Docs** — README and `.claude/rules/` updated for every new export; `exports.test.ts` extended to cover the new public API.

---

## 0.3.0

Menu lifecycle toolkit, wizard sessions, crash guard for long polling, and resilient message editing.

### Features

**Core**
- **`applyBotCrashGuard`** — Registers `bot.catch` so a single failing handler does not abort long polling for the entire bot. `createBot` applies it automatically; optional `onError` receives the error and the failing update.
- **`BotCrashGuardArgs`** — Type for crash guard configuration.

**Menu — lifecycle & navigation**
- **`createMenuTree`** — Screen tree over `createNavigationSchema`: parent lookup, optional dynamic parent resolver, and a standard `[Back][Close]` footer row.
- **`createMenuReplacer`** — Menu message lifecycle: replace screen, close only, delete tracked messages; benign edit/delete errors are ignored via `isBenignTelegramEditError`.
- **`createLoadingController`** — Loading indicator for callback and reply buttons (`LoadingHandle` with `finalize`).
- **`buildDismissReplyMarkup`** / **`dismissKeyboard`** — Remove inline keyboard while keeping message text.
- **`createWizard`** — Generic multi-step session store keyed by chat (or any string key): `start`, `get`, `patch`, `reset`, `isActive`.
- **`buildPresetKeyboard`** / **`buildPresetDisplayList`** / **`promoteToFront`** — Preset value buttons and recent-value list helpers.
- **`buildMessageIdListToDelete`** — Builds message ID list for cleanup (tracked IDs + callback message).

**Message**
- **`isBenignTelegramEditError`** — Detects harmless Telegram edit/delete errors (not modified, not found, query too old, etc.).
- **`editMessageWithFallback`** — Tries `editMessageCaption`, falls back to `editMessageText` when caption/text mismatch.

**Types**
- **`keyboard.types.ts`** — `RawInlineButton`, `RawInlineKeyboardMarkup`.
- **`lifecycle.types.ts`** — `MenuSurface`, `MenuReplacer`, `LoadingController`, `BuildDismissReplyMarkupArgs`, and related types.
- **`wizard.types.ts`** — `Wizard<TState>`.
- Extended **`menu.types.ts`** — `CreateMenuTreeArgs`, `MenuTree`, `BuildPresetKeyboardArgs`, and related types.

### Improvements

- **`createBot`** — Crash guard is applied on every new bot instance.
- **README** — Full guide for menu lifecycle, wizard flows, preset keyboards, and updated API reference table.

---

## 0.2.0

**BREAKING CHANGES**

- **`md` renamed to `markdownV2Builder`** — The `md` export violated the no-abbreviations code style rule. All usages must be updated: `md.bold(...)` → `markdownV2Builder.bold(...)`.
- **`MAX_RETRY_COUNT` removed** — Dead code, was exported but never imported anywhere.
- **`DeleteMessageListArgs` type removed** — Dead code, was defined but never used (only `DeleteMessageListByIdArgs` is used).

### Features

- **`DEFAULT_MAX_PINNED_COUNT`** — New named constant (value: 10) exported from utils, used in `broadcaster.sendAndPin()` instead of magic number.

### Improvements

- **reporter.ts** — Deduplicated retry logic: extracted `sendWithRetry` helper inside the closure, reducing ~15 lines of duplicate try-catch code.
- **splitMessage.ts** — Added `trimEnd()` for oversized lines (consistency with other code paths that already apply `trimEnd()`).

---

## 0.1.1

Enhanced MarkdownV2 support with intelligent formatting preservation and builder utilities.

### Features

- **escapeMarkdownV2WithFormatting** — Smart escaping that preserves bold, italic, code blocks, spoilers while escaping unformatted text. Recognizes paired formatting markers (`*bold*`, `` `code` ``, `||spoiler||`, `_italic_`, `~strikethrough~`) and escapes only the content inside them, leaving markers intact.
- **md builder object** — Convenient helper methods for MarkdownV2 formatting:
  - `md.bold(text)` — bold text with automatic escaping
  - `md.italic(text)` — italic text with automatic escaping
  - `md.code(text)` — inline code (no content escaping)
  - `md.strikethrough(text)` — strikethrough with escaping
  - `md.spoiler(text)` — spoiler text with escaping
  - `md.link(text, url)` — hyperlink with escaped text and URL
  - `md.escape(text)` — raw character escaping without markers
- Comprehensive test suite with real-world message patterns from kliner-autotrade-funding (Firebase settings, daily reports, system state messages)
- Updated documentation with examples and usage patterns

---

## 0.1.0

Initial release.

### Features

- **core** — `createBot`, `createBotRegistry`, `createSender`, `createAccessControl`
- **menu** — `createCallbackEncoder`, `createKeyboardBuilder`, `createMenuRouter`, `createActionRouter`, `createNavigationSchema`
- **input** — `createInputStateManager`, `validatePositiveNumber`, `validateIntegerAndPositive`, `parseCommaSeparatedRange`
- **message** — `escapeMarkdownV2Text`, `formatClickableText`, `splitMessageToChunkList`, `createMessageTracker`, `deleteMessageListById`
- **broadcast** — `createBroadcaster`, `createReporter`
- **command** — `registerBotCommands`
- **utils** — `pause`, `TELEGRAM_MESSAGE_MAX_LENGTH`, `DEFAULT_BROADCAST_PAUSE_MS`

