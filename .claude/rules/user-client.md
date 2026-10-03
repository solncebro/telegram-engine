# User Client — Клиент пользовательского аккаунта Telegram (0.6.0)

`src/userClient/` — чтение каналов от имени **пользовательского аккаунта** (не бота) через gramjs (пакет `telegram` ^2.26.22). Бот-слой (Telegraf) и этот слой независимы: один модуль не импортирует другой.

Правила библиотеки соблюдаются: нет `process.env`, нет `readline`, всё передаётся явно; логирование — только через `onLog(level, message, data)` (`LeveledLogFunction`, `src/types/log.types.ts`). Сессионная строка — секрет: в лог не пишется, отдаётся только в `onSessionChanged`.

## Публичная точка: createUserClient

```
createUserClient(args: CreateUserClientArgs) → UserClient
```

Создание НЕ подключается к сети. Методы кроме `start/stop/isConnected/getSessionString/subscribe/getRawClient` до `start()` бросают `"Telegram user client is not started, call start() first"`.

| Метод | Поведение |
|-------|-----------|
| `start()` | connect → checkAuthorization. Не авторизован и нет `loginPrompt` → disconnect + ошибка `NOT_AUTHORIZED_ERROR_TEXT`. Есть `loginPrompt` → интерактивный вход (`client.start`). Если сессия изменилась — `onSessionChanged(session)`. Затем регистрирует обработчики NewMessage/EditedMessage/DeletedMessage, делает `updates.GetState` и запускает сторож соединения. Ошибки `API_ID_INVALID`/`API_HASH_INVALID`/`PHONE_NUMBER_INVALID` превращаются в понятные (`toReadableConnectError`). |
| `stop()` | Останавливает сторожа, **досылает** недособранные альбомы, снимает обработчики, disconnect (если подключён) + destroy. После `stop()` клиент не перезапускается — создать новый. |
| `isConnected()` | запущен && gramjs `connected` && сторож считает соединение живым. |
| `subscribe(args)` | Подписка с фильтром чатов, возвращает функцию отписки. См. «Диспетчер». |
| `getLatestMessageId(chatId)` | Номер самого нового сообщения чата без чтения истории (`null` для пустого), с повторами при паузах Телеграма. Отправная точка для потребителя, которому история не нужна — только живой поток. |
| `iterateHistory(args)` | Асинхронный генератор `TelegramUserMessage` по возрастанию id, альбомы склеены. `afterMessageId` — начать строго после этого сообщения (догрузка пропуска после простоя). `startFromDateUnix` — только если `afterMessageId` не задан. `maxMessageCount` — ограничение числа выданных сообщений. |
| `downloadPhoto(message)` | `Buffer` в памяти или `null`, если в сообщении нет фото. С повторами. |
| `checkInvite(hash)` | `messages.CheckChatInvite` → `member` / `notMember` / `invalid`. **Никогда не вступает.** |
| `joinByInvite(hash)` | `messages.ImportChatInvite` — только по явному вызову → `joined` / `requestSent` / `alreadyMember`. |
| `listJoinedChannels()` | `getDialogs` с повтором при FloodWait → каналы и супергруппы, где аккаунт состоит (`chatId` вида `-100<id>`, `title`, `isBroadcast`; вышедшие отброшены, `mapJoinedChannelList`); заодно заполняет кэш диалогов. Способ найти закрытый канал, в который вступили без многоразового приглашения. |
| `getRawClient()` | Сырой `TelegramClient` для редких нужд. |

Параметры по умолчанию: `watchdogIntervalMs` 60 000 (0 — выключить), `probeTimeoutMs` 15 000, `albumWaitMs` 1500, `connectionRetryCount` 5, `maxAttemptCount` 5, `libraryLogLevel` `"error"` (передаётся в gramjs через `baseLogger`, поэтому баннер версии gramjs не печатается).

Разрешение чата по строке id (`resolveChatEntity` внутри): числовая строка → big-integer; если сущности нет в кэше gramjs — один раз грузится список диалогов (`getDialogs`) и запрос повторяется.

## Модель сообщения TelegramUserMessage

| Поле | Смысл |
|------|-------|
| `chatId` | строка id чата в «помеченном» виде gramjs: канал/супергруппа `-100<id>`, обычная группа `-<id>`, личка `<id>` |
| `messageId` | id первой (наименьшей) части |
| `messageIdList` | id всех частей по возрастанию |
| `senderId` | строка или `null` (в каналах обычно `null`) |
| `date` / `editDate` | миллисекунды; `editDate` — самая поздняя правка среди частей или `null` |
| `text` | текст первой части, где он непустой (подпись альбома может стоять не на первой части) |
| `replyToMessageId` | `replyTo.replyToMsgId` первой части, где он есть. В форумах у сообщений темы это может быть id корня темы — для тем есть `extractMessageReplyInfo` |
| `groupedId` | строка id альбома или `null` |
| `partList` | сырые `Api.Message` частей (одна для одиночного) |
| `photoCount` | число частей с `MessageMediaPhoto` |
| `raw` | первая часть |

## Диспетчер (`updateDispatcher.ts`)

- Список подписок; у каждой свой фильтр `chatIdList` (принимается и `-100<id>`, и голый id канала). Без фильтра — все чаты.
- Каждый обработчик вызывается в своём try/catch; ошибка → `onLog("error", "Telegram user update handler failed", { eventName, error })`, остальные обработчики продолжают.
- Новые сообщения с `groupedId` копятся в `createLiveAlbumAssembler` (ключ `chatId:groupedId`, таймер перезапускается на каждой новой части, по умолчанию 1500 мс), затем выдаются одним сообщением. Таймеры `unref`.
- Правки (`EditedMessage`, глубокий импорт `telegram/events/EditedMessage` — в корне пакета его нет) выдаются по одной части: у правки части альбома `partList` из одной части, `groupedId` сохранён.
- Удаления (`DeletedMessage`): `{ chatId, messageIdList }`. Telegram **не гарантирует** доставку событий удаления (так сказано в документации gramjs), а chatId известен только для каналов/супергрупп; для личек и малых групп `chatId: null` — такое событие получают только подписки без фильтра.

## Сторож соединения (`connectionWatchdog.ts`)

Каждые `intervalMs` — лёгкий запрос `updates.GetState` с ограничением `probeTimeoutMs`. Неудача → `onConnectionLost(error)` (один раз на эпизод) → disconnect/connect → повторный запрос → `onConnectionRestored()` (потребитель делает догрузку пропуска через `iterateHistory({ afterMessageId })`). Если переподключение не удалось — остаётся «потерян», повтор на следующем такте. Проверки не перекрываются. Таймер `unref`, снимается в `stop()`.

## Повторы и паузы (`floodWait.ts`, `requestRetry.ts`)

`extractRequiredWaitSeconds` читает длину требуемой паузы из `FloodWaitError`/`SlowModeWaitError`/`FloodTestPhoneWaitError` или из текста (`A wait of N seconds is required`, `FLOOD_WAIT_N`). `runTelegramRequestWithRetry`: пауза по требованию Telegram не тратит попытку (+1 с запаса, общий предел 2 часа); прочие ошибки — экспоненциальная задержка от `baseRetryDelayMs` (2000) до `maxAttemptCount`.

## Прочие модули

- `messagePager.ts` — `iterateTelegramMessagePageList({ fetchPage, afterMessageId?, ... })`: страницы по 100 с `reverse: true`, `offsetId` = последний выданный id.
- `albumAssembly.ts` — `iterateAssembledPostList` (склейка истории, альбом может переходить через страницу) и `createLiveAlbumAssembler`.
- `messageNormalizer.ts` — `normalizeTelegramUserMessage(partList)`, `extractMessageReplyInfo`.
- `inviteResult.ts` — чистые функции разбора ответов CheckChatInvite / ImportChatInvite и их ошибок (`INVITE_HASH_EXPIRED|INVALID|EMPTY` → `invalid`).
- `chatId.ts` — `toBareChannelId`, `toMarkedChannelChatId`, `isSameChannelChatId`.
- `userSession.ts` — ленивый вход и понятные ошибки.
- `photoDownload.ts` — скачивание фото в память с повторами.

## Откуда перенесено

| Модуль | Источник |
|--------|----------|
| floodWait, requestRetry (+ тесты) | telegram-download-media `src/telegram/flood-wait.ts`, `retry-runner.ts` |
| messagePager | telegram-download-media `src/telegram/message-pager.ts` (+ `afterMessageId`) |
| albumAssembly (история) | telegram-download-media `src/telegram/post-assembly.ts` |
| extractMessageReplyInfo | telegram-download-media `src/telegram/forum-topic.ts` |
| userSession | telegram-download-media `src/telegram/telegram-client.ts`; понятные ошибки — signal-trader `src/services/telegram.ts:78-95` |
| updateDispatcher | trade-engine `src/services/telegramMessageListener.ts` (список обработчиков, изоляция ошибок, строковые id) |
