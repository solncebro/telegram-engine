# Типы и граф зависимостей

## Расположение типов

Все типы живут в `src/types/*.types.ts`. Определять типы inline в implementation-файлах запрещено.

| Файл | Содержимое |
|------|-----------|
| `bot.types.ts` | CreateBotArgs, BotInstance, AccessControl, CreateAccessGuardArgs, AccessGuard, TelegramSender, BotRegistry, LogFunction, SendMessageArgs, EditMessageArgs |
| `log.types.ts` | LeveledLogLevel (`info`/`warn`/`error`), LeveledLogFunction — журнал с уровнем для accessGuard и userClient |
| `userClient.types.ts` | TelegramUserMessage, TelegramUserDeletedMessage, SubscribeUserUpdatesArgs, CreateUserClientArgs, UserClient, результаты приглашений, ConnectionWatchdog, LiveAlbumAssembler и внутренние аргументы слоя userClient |
| `menu.types.ts` | FieldConfig, CallbackEncoder, ButtonConfig, KeyboardBuilder, NavigationStepSchema, NavigationSchema, MenuStepResult, MenuRouter, ActionRouter, StepHandlerMap, ActionHandlerMap, CreateMenuTreeArgs, MenuTree, BuildPresetKeyboardArgs |
| `keyboard.types.ts` | RawInlineButton, RawInlineKeyboardMarkup |
| `lifecycle.types.ts` | MenuSurface, MenuReplacer, LoadingController, LoadingHandle, BuildDismissReplyMarkupArgs, ReplaceMenuArgs, ActiveMenuStep |
| `wizard.types.ts` | Wizard |
| `input.types.ts` | InputState, InputStateManager, ValidateIntegerAndPositiveResult, ParseCommaSeparatedRangeResult, NumericSettingConfig, NumericSettingTextSet, NumericSettingInput и результаты, CreateItemListEditorArgs, ItemListEditor, ItemListScreen, ItemListCallbackAction |
| `message.types.ts` | MessageTracker, DeleteMessageListByIdArgs, FormattingMarkerItem |
| `chatMessageObserver.types.ts` | CreateChatMessageObserverArgs, ChatMessageObserver |
| `broadcast.types.ts` | BroadcastToRecipientsArgs, CreateBroadcasterArgs, SendAndPinArgs, Broadcaster, Reporter |
| `command.types.ts` | CommandConfig, RegisterBotCommandsArgs |

## Ключевые типы

### LogFunction
```typescript
(message: string, data?: Record<string, unknown>) => void
```
Единый контракт логирования. Используется в sender, broadcaster, commandRegistrar, deleteMessageList. Потребитель подключает свой логгер:
```typescript
const onLog: LogFunction = (msg, data) => pinoLogger.info(data, msg);
```

### TelegramSender
Основной интерфейс отправки. 5 методов: sendMessage, pinMessage, unpinMessage, editMessage, deleteMessage. Создаётся через `createSender()` или через `botRegistry.createSender()`.

### MenuStepResult
```typescript
{ messageList: string[], keyboard: InlineKeyboard }
```
Универсальный результат рендеринга шага меню. `messageList` может содержать несколько сообщений для длинного контента.

### InlineKeyboard
Alias для `ReturnType<typeof Markup.inlineKeyboard>` из Telegraf.

## Граф зависимостей модулей

```
                    ┌─────────────────┐
                    │   src/index.ts  │  (barrel — реэкспорт всего)
                    └────────┬────────┘
          ┌──────────────────┼──────────────────────────┐
          ▼                  ▼                           ▼
    ┌───────────┐    ┌──────────────┐           ┌──────────────┐
    │  core/    │    │    menu/     │           │  broadcast/  │
    │           │    │              │           │              │
    │ botReg ◄──┼─┐  │ cbEncoder   │           │ broadcaster  │
    │ createBot │ │  │ kbBuilder   │           │   ▲          │
    │ sender    │ │  │ navSchema   │           │   │ reporter  │
    │ accessCtl │ │  │ menuRouter  │           └───┼──────────┘
    └───────────┘ │  │ actionRouter│               │
                  │  └──────────────┘               │
                  │                                  │
    ┌───────────┐ │  ┌──────────────┐               │
    │ command/  │ │  │   message/   │               │
    │           │ │  │              │               │
    │ cmdReg ───┘  │ markdownV2   │               │
    │           │  │ splitMessage │               │
    └───────────┘  │ msgTracker  │               │
                   │ deleteMsgList│               │
                   └──────────────┘               │
                                                   │
    ┌───────────┐  ┌──────────────┐               │
    │  input/   │  │    utils/    │               │
    │           │  │              │               │
    │ stateMan  │  │ pause ───────┼───────────────┘
    │ validator │  │ constants    │
    └───────────┘  └──────────────┘
```

### Зависимости между модулями

| Модуль | Зависит от |
|--------|-----------|
| `core/botRegistry` | `core/createBot`, `core/sender`, `core/accessControl` |
| `core/createBot` | `core/botCrashGuard`, `core/markdownV2Guard`, Telegraf, `types/bot.types` |
| `core/botCrashGuard` | Telegraf |
| `core/markdownV2Guard` | `message/markdownV2Repair`, `utils/errorDescription`, `types/markdownV2Guard.types`, Telegraf |
| `message/markdownV2Repair` | `types/markdownV2Repair.types` |
| `core/sender` | `core/sendRetry`, `types/bot.types` |
| `menu/menuTree` | `menu/navigationSchema`, `types/menu.types`, `types/keyboard.types` |
| `menu/menuReplacer` | `menu/menuMessageList`, `message/telegramEditError`, `types/lifecycle.types`, `types/message.types` |
| `menu/loadingController` | `types/lifecycle.types` |
| `menu/dismissKeyboard` | `types/lifecycle.types` |
| `menu/wizard` | `types/wizard.types` |
| `menu/presetKeyboard` | `types/menu.types`, `types/keyboard.types` |
| `menu/recentList` | `types/menu.types` |
| `menu/menuMessageList` | `types/menu.types` |
| `message/telegramEditError` | полностью автономен |
| `message/editMessageWithFallback` | Telegraf Context |
| `menu/keyboardBuilder` | `menu/callbackEncoder` (через переданный encoder) |
| `message/splitMessage` | `utils/constants` |
| `message/incomingMessageCleanup` | `message/telegramEditError`, `types/lifecycle.types`, Telegraf |
| `message/deleteMessageList` | `types/message.types` |
| `broadcast/broadcastToRecipients` | `types/broadcast.types` |
| `broadcast/broadcaster` | `broadcast/broadcastToRecipients`, `utils/pause`, `utils/constants`, `types/broadcast.types` |
| `broadcast/reporter` | `types/broadcast.types` (через broadcaster) |
| `command/commandRegistrar` | `types/command.types` |
| `command/commandArgument` | полностью автономен |
| `core/accessGuard` | `utils/errorDescription`, `types/bot.types`, Telegraf |
| `input/numericSettingInput` | `input/inputStateManager`, `input/inputValidator`, `types/input.types` |
| `input/itemListEditor` | `input/inputStateManager`, `types/input.types` |
| `userClient/*` | gramjs (`telegram`), `utils/pause`, `utils/errorDescription`, `types/userClient.types`; от бот-слоя не зависит (см. user-client.md) |

### Standalone-модули (нет зависимостей от других модулей)

- `core/accessControl` — только типы
- `core/botCrashGuard` — только Telegraf
- `menu/callbackEncoder` — только типы
- `menu/navigationSchema` — только типы
- `menu/menuRouter` — только типы
- `menu/actionRouter` — только типы
- `message/markdownV2` — полностью автономен
- `message/telegramAlert` — полностью автономен (только `console.error`)
- `message/messageTracker` — только типы
- `message/chatMessageObserver` — только Telegraf и типы
- `core/sendRetry` — только `utils/pause`, `utils/errorDescription` и типы
- `input/inputValidator` — только типы
- `input/inputStateManager` — только типы
- `utils/pause` — полностью автономен
- `utils/constants` — полностью автономен

### Внешние зависимости

Runtime-зависимости: **telegraf ^4.16.3** и **telegram (gramjs) ^2.26.22** — только слой `userClient/`.

Из telegraf используются:
- `Telegraf` — класс бота (core/createBot, core/sender, types)
- `Context` — тип контекста хендлера (command/commandRegistrar, types)
- `Markup` — построение inline-клавиатур (menu/keyboardBuilder)
- `Telegram` — тип API-клиента (types/message.types)
