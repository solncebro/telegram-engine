# Core Layer — Управление ботами

`src/core/` — жизненный цикл Telegraf-инстансов, отправка сообщений, контроль доступа.

## accessControl.ts

```
createAccessControl({ allowedPeerList: string[], shouldAllowAllWhenEmpty?: boolean }) → AccessControl
```

Управляет белым списком peer ID (chatId). Хранит peer'ов во внутреннем `Set`.

- `isAllowedPeer(peer)` — возвращает `true`, если peer в списке. **Если список пустой — разрешает всем** (open access) — поведение по умолчанию; `shouldAllowAllWhenEmpty: false` (0.6.0) делает пустой список «никому».
- `addPeer(peer)` / `removePeer(peer)` — динамическое управление.

Используется в `sender` и `commandRegistrar` для фильтрации входящих и исходящих взаимодействий.

## accessGuard.ts (0.6.0)

```
createAccessGuard({ isAllowedChatId, onLog?, shouldLogHandledUpdates? }) → AccessGuard
```

Единые ворота для ЛЮБОГО вида обновления (команда, текст, reply-кнопка, нажатие inline-кнопки). Перенесено из rubber `TelegramInterface.ts` (`guard` / `logForeignChatOnce`, ~685-750).

- `guard(ctx, run)` — для обёртки отдельных обработчиков (`bot.command("x", ctx => guard(ctx, () => ...))`); запускает `run` без ожидания, ошибка `run` логируется (`"error"`, `"Update handler failed"`), не бросается.
- `middleware` — то же как Telegraf-middleware (`bot.use(accessGuard.middleware)`) — закрывает все виды обновлений разом.
- Чужой чат (или обновление без чата): обработчик не вызывается; нажатие inline-кнопки получает пустой `answerCbQuery` (иначе кнопка крутится у нажавшего), остальное — молчание (ответ выдал бы, что бот жив). Каждый чужой чат логируется ОДИН раз за жизнь процесса (`"warn"`, `{ chatId, updateType }`); `getForeignChatIdList()` — кого уже отсекли.
- `shouldLogHandledUpdates: true` — строки `"Update received"` / `"Update handled"` с `durationMs`.
- `isAllowedChatId` — обычно `accessControl.isAllowedPeer`.

## createBot.ts

```
createBot({ botToken, botName, onError? }) → BotInstance
```

Создаёт Telegraf-инстанс. **Не вызывает `launch()` автоматически** — потребитель решает когда запускать.

При создании автоматически вызывает `installMarkdownV2Guard` (первым, до любых middleware) и `applyBotCrashGuard` — один упавший handler не останавливает long polling для всего бота.

Возвращает:
- `bot` — сырой Telegraf-инстанс для регистрации хендлеров.
- `botName` — идентификатор бота в реестре.
- `launch()` — запуск polling. При ошибке: если передан `onError` — вызывает его, иначе `throw`.
- `stop(reason?)` — остановка бота.

## botCrashGuard.ts

```
applyBotCrashGuard(bot, { onError? }) → void
```

Регистрирует `bot.catch`, который логирует ошибку через `onError` и **не re-throw'ит**. Без этого дефолтный error handler Telegraf прерывает polling loop навсегда после первой необработанной ошибки в handler'е.

- `onError(error, update)` — опциональный callback с ошибкой и `ctx.update` упавшего handler'а.
- Вызывается автоматически из `createBot`; можно вызвать отдельно для сырого Telegraf-инстанса.

## markdownV2Guard.ts

```
installMarkdownV2Guard(bot) → void
configureMarkdownV2Guard(bot, { allowedMarkupList?, onRepair?, onParseFailure? }) → void
```

Оборачивает `callApi` клиента бота и (первым middleware) клиента, который telegraf создаёт на каждое обновление (`new Telegram(...)` в `handleUpdate`; иначе `ctx.reply` шёл бы мимо). Клиент помечается в `WeakSet` и дважды не оборачивается; повторная установка на тот же бот ничего не делает.

- При `parse_mode === "MarkdownV2"` чинит `text` и `caption` через `repairMarkdownV2`; элементы `media` (массив `sendMediaGroup`, объект `editMessageMedia`) — по своему `parse_mode`. Полезная нагрузка вызывающего не меняется (поверхностные копии).
- Непустой `repairList` → `onRepair({ method, firstLine, repairList })`.
- Ответ 400 с `can't parse entities` → `onParseFailure({ method, text, error })` и одна повторная отправка простым текстом (`parse_mode` убран, текст через `stripMarkdownV2`); её ошибка выбрасывается. Остальные ошибки (429, сеть) выбрасываются как есть — повторы `runWithSendRetry` работают как прежде.
- Настройки хранятся в `WeakMap` по боту и читаются в момент вызова. По умолчанию все виды разметки, `console.warn` / `console.error` с префиксом `[telegram-engine]`. Брошенное исключение колбэка отправку не останавливает.

## sender.ts

```
createSender({ getBot, accessControl?, onLog? }) → TelegramSender
```

Привязывает примитивы отправки к конкретному боту через `getBot()` (lazy — бот может быть ещё не создан на момент вызова `createSender`).

**Методы:**

| Метод | Сигнатура | Описание |
|-------|-----------|----------|
| `sendMessage` | `(args: SendMessageArgs) → Promise<void \| number>` | Отправка с access control, MarkdownV2, silent mode. Опциональный `replyMarkup` (inline-клавиатура). При `returnMessageId: true` возвращает `message_id`. |
| `pinMessage` | `(chatId, messageId) → Promise<void>` | Закрепить сообщение. |
| `unpinMessage` | `(chatId, messageId) → Promise<void>` | Открепить сообщение. |
| `editMessage` | `(args: EditMessageArgs) → Promise<void>` | Редактирование текста с опциональным MarkdownV2. |
| `editMessageReplyMarkup` | `(chatId, messageId, replyMarkup) → Promise<void>` | Замена inline-клавиатуры сообщения (напр. `{ inline_keyboard: [] }` снимает кнопки). |
| `deleteMessage` | `(chatId, messageId) → Promise<void>` | Удаление сообщения. |

Все методы безопасны при `bot === undefined` — просто возвращают `void`.

Порядок проверок в `sendMessage`:
1. `accessControl.isAllowedPeer(peer)` — если не прошёл, логирует и return.
2. `getBot()` — если бот недоступен, логирует и return.
3. `telegram.sendMessage()` с опциями — через `runWithSendRetry` (`src/core/sendRetry.ts`).

### Повтор отправки (`sendRetry.ts`)

`runWithSendRetry(operation, onLog?)` оборачивает только вызов `telegram.sendMessage` внутри `sendMessage` (остальные методы sender без повтора):
- Ответ 429 (`response.error_code` или `code`): до 3 повторов, пауза `retry_after` секунд, не меньше 1000 мс; если `retry_after` нет — 1000 мс. В журнал пишется `"Telegram asked to slow down, the send is retried"`.
- Сетевой сбой (`ETIMEDOUT`, `ECONNRESET`, `fetch failed` в коде, причине или тексте ошибки): до 2 повторов с паузами 1000 и 3000 мс (`"The send was lost on the network, retrying"`).
- Остальные ошибки и исчерпание повторов — исключение пробрасывается.

С 0.8.1 `runWithSendRetry` экспортируется из корня пакета: потребитель оборачивает им свои вызовы Telegram (фото, альбомы, правки), не копируя логику.

## botRegistry.ts

```
createBotRegistry({ allowedPeerList?, onLog? }) → BotRegistry
```

Реестр N ботов. Внутри: `Map<string, RegisteredBot>` + общий `AccessControl`.

При `register(args)` автоматически создаёт и бот (`createBot`), и sender (`createSender`) с общим access control. Потребителю не нужно связывать их вручную.

**Методы:**

| Метод | Описание |
|-------|----------|
| `register(args)` | Создаёт бот + sender, сохраняет в реестр. Возвращает `BotInstance`. |
| `get(botName)` | Возвращает `{ instance, sender }` или `undefined`. |
| `getBot(botName)` | Shortcut — возвращает сырой Telegraf или `undefined`. |
| `createSender(botName)` | Shortcut — возвращает `TelegramSender` или `undefined`. |
| `launchAll()` | Параллельный `launch()` всех ботов. |
| `stopAll(reason?)` | Параллельный `stop()` всех ботов. |

### Типичный flow потребителя

```
const registry = createBotRegistry({ allowedPeerList: ["123", "456"] });

const fundingBot = registry.register({ botToken: "...", botName: "Funding" });
const serviceBot = registry.register({ botToken: "...", botName: "Service" });

// Регистрация команд на сырых инстансах
registerBotCommands({ bot: fundingBot.bot, ... });

// Запуск всех
await registry.launchAll();

// Получение sender для рассылки
const sender = registry.createSender("Funding");
const broadcaster = createBroadcaster({ sender, recipientList: [...] });
```
