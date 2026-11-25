# Message & Input — Форматирование, трекинг, валидация

## Message (`src/message/`)

### markdownV2.ts — Экранирование MarkdownV2

**`escapeMarkdownV2Text(text: string | number): string`**

Экранирует 19 спецсимволов Telegram MarkdownV2 (обратная косая черта идёт первой: иначе следующий за ней символ читался бы как уже экранированный): `\ _ * [ ] ( ) ~ ` > # + - = | { } . !`

Посимвольная обработка: каждый спецсимвол оборачивается в `\`. Принимает и числа (приводит к строке).

**`escapeMarkdownV2WithFormatting(text: string): string`**

Экранирует текст, сохраняя разметку: распознаёт пары маркеров `` ``` `` (code block), `` ` `` (inline code), `||` (spoiler), `*`, `_`, `~` (bold/italic/strikethrough). Внутри пар контент экранируется (кроме code block — остаётся как есть). Вне пар — как `escapeMarkdownV2Text`. Для сообщений с уже расставленным форматированием.

**Примеры:**
```typescript
// Сообщение с bold и скобками
const input = "Order Volume: *100 USDT* (was: 50 USDT)";
escapeMarkdownV2WithFormatting(input);
// → "Order Volume: *100 USDT* \\(was: 50 USDT\\)"
// Bold сохранён, скобки экранированы

// Сообщение с inline code и числами
const systemMsg = "Latest: `2026-03-14 14:30:45`\nTotal: 42";
escapeMarkdownV2WithFormatting(systemMsg);
// → "Latest: `2026-03-14 14:30:45`\nTotal: 42"
// Code block не изменён, число не экранировано

// Смешанное форматирование
const report = "*System State*\nFunding: *0.05%* (24h)\nStatus: `OK`";
escapeMarkdownV2WithFormatting(report);
// → "*System State*\nFunding: *0\\.05%* \\(24h\\)\nStatus: `OK`"
```

**Алгоритм:**
1. Проходит по тексту слева направо.
2. При встрече маркера (открывающего и закрывающего, например `*text*`) — содержимое экранируется посимвольно, но маркеры сохраняются.
3. Для code block'ов (`` ` `` и `` ``` ``) — содержимое остаётся как есть (нет экранирования).
4. Вне маркеров — экранирует все спецсимволы как `escapeMarkdownV2Text`.
5. Если маркер непарный (например, одна `*` посередине) — экранируется как спецсимвол.

### telegramEditError.ts — Безвредные ошибки правки

**`isBenignTelegramEditError(error: unknown): boolean`**

Распознаёт ошибки Telegram, которые можно безопасно игнорировать при edit/delete: `message is not modified`, `message to edit not found`, `message to delete not found`, `message can't be deleted`, `query is too old`, `MESSAGE_ID_INVALID`.

Используется в `menuReplacer` и доступен потребителю для собственной обработки.

### editMessageWithFallback.ts — Правка с откатом

**`editMessageWithFallback(ctx, text, extra?)`**

Пытается `ctx.editMessageCaption`. При ошибке «нет caption / нет text» откатывается на `ctx.editMessageText`. Остальные ошибки пробрасываются.

**`formatClickableText(text: string | number): string`**

Оборачивает текст в обратные кавычки для inline code: `` `BTCUSDT` ``. В криптовалютных приложениях обязательно применять ко всем названиям инструментов в текстах и подписях: сигналы, карточки, списки, позиции, история, результаты действий и фоновые извещения. Вместе с оформлением включать MarkdownV2, остальные части текста экранировать средствами библиотеки. Простые тексты с инструментами, собственный форматтер и кавычки вручную запрещены. Пользователь должен иметь возможность нажать на название и скопировать его. Нативные кнопки разметку не поддерживают; копируемое имя должно находиться в сопровождающем тексте карточки.

```typescript
formatClickableText("BTCUSDT");  // → "`BTCUSDT`"
formatClickableText(42);         // → "`42`"
```

### markdownV2Repair.ts — Починка готового MarkdownV2

**`repairMarkdownV2(text, { allowedMarkupList? }): { text, repairList }`** — один проход слева направо со стеком открытых сущностей. Учитывает уже экранированные пары (`\x` для кода 1..126), содержимое кода, блока кода и адреса ссылки копирует как есть (чинит там только одиночную `\` и лишнюю обратную кавычку в блоке кода), `__` читается раньше `_`, `>` и `**>` — цитата только в начале строки и только когда не открыта ни одна сущность с прошлых строк (иначе Telegram отвергает текст, `>` экранируется), `||` в конце строки раскрываемой цитаты — её метка. Маркер без пары экранируется задним числом; маркер, чья пара глубже в стеке, — сразу. Три обратные кавычки без закрытия: экранируется первая. `!` перед ссылкой остаётся только при адресе `tg://emoji?id=`. Принимаемый текст не меняется, повторный вызов ничего не чинит. `stripMarkdownV2` — тот же разбор, вывод простым текстом. Общий набор случаев для живой проверки — `test/message/markdownV2Corpus.ts`.

**`markdownV2Builder`** — объект-билдер для MarkdownV2. Каждый метод экранирует переданный текст и оборачивает в соответствующие маркеры.

**Методы:**

| Метод | Результат | Пример |
|-------|-----------|--------|
| `markdownV2Builder.bold(text)` | `*text*` с экранированием | `markdownV2Builder.bold("100.5")` → `*100\.5*` |
| `markdownV2Builder.italic(text)` | `_text_` с экранированием | `markdownV2Builder.italic("note")` → `_note_` |
| `markdownV2Builder.code(text)` | `` `text` `` без экранирования | `markdownV2Builder.code("BTCUSDT")` → `` `BTCUSDT` `` |
| `markdownV2Builder.strikethrough(text)` | `~text~` с экранированием | `markdownV2Builder.strikethrough("old")` → `~old~` |
| `markdownV2Builder.spoiler(text)` | `\|\|text\|\|` с экранированием | `markdownV2Builder.spoiler("hidden")` → `\|\|hidden\|\|` |
| `markdownV2Builder.link(text, url)` | `[text](url)` с экранированием обоих | `markdownV2Builder.link("click", "http://x.com")` → `[click](http://x\.com)` |
| `markdownV2Builder.escape(text)` | Экранирование без маркеров | `markdownV2Builder.escape("+125.50")` → `\+125\.50` |

**Примеры использования:**
```typescript
const price = 1234.56;
const symbol = "BTCUSDT";

// Комбинирование builder'а
const message =
  `Символ: ${markdownV2Builder.code(symbol)}\n` +
  `Цена: ${markdownV2Builder.bold(price)} USDT\n` +
  `Статус: ${markdownV2Builder.italic("актуально")}`;
// → "Символ: `BTCUSDT`\nЦена: *1234\.56* USDT\nСтатус: _актуально_"

// С MarkdownV2 парсингом
await sender.sendMessage({
  message,
  peer: chatId,
  useMarkdownV2: true,
});
```

### splitMessage.ts — Разбиение длинных сообщений

**`splitMessageToChunkList(text: string, maxLength?: number): string[]`**

По умолчанию `maxLength = 3500` (константа `TELEGRAM_MESSAGE_MAX_LENGTH`). Telegram-лимит 4096, но оставлен запас.

Алгоритм:
1. Если `text.length <= maxLength` — возвращает `[text]`.
2. Разбивает по `\n`. Накапливает строки в `currentPart`.
3. Если добавление строки превысит лимит — сохраняет `currentPart`, начинает новый.
4. Если **одна строка** превышает лимит — добавляет как отдельный чанк (не разбивает mid-line).
5. Каждый чанк `trimEnd()` — убирает trailing whitespace.

**`splitMessageByBoundary(message: string, limit: number): string[]`**

Разбиение с сохранением смысловых блоков. В отличие от `splitMessageToChunkList` (режет только по `\n`), сначала режет по пустым строкам (`\n\n`), стараясь не разрывать абзацы. Если один блок сам превышает `limit` — откатывается на разбиение этого блока по строкам (`splitOversizedBlock`). Если и одна строка превышает `limit` — добавляет её отдельной частью (не разбивает mid-line). Константа лимита по умолчанию — `TELEGRAM_MESSAGE_SPLIT_LIMIT` (3500).

**`sendSplitMessage(args: SendSplitMessageArgs): Promise<void>`**

Разбивает `message` через `splitMessageByBoundary` и отправляет части **последовательно**. `sender: (chunk, index) => Promise<unknown>` — вызывается на каждую часть с её порядковым номером; `limit?` по умолчанию `TELEGRAM_MESSAGE_SPLIT_LIMIT`. Отвязан от `TelegramSender` — потребитель сам решает, как отправлять.

### telegramAlert.ts — Логирование неудачной отправки

**`logFailedTelegramAlert(promise: Promise<unknown>, contextLabel: string): void`**

Навешивает `.catch` на промис отправки: при отклонении пишет `console.error(contextLabel, error)`. Для fire-and-forget алертов, где падение отправки не должно прерывать основной поток и не требует ожидания результата.

### incomingMessageCleanup.ts — Удаление входящих сообщений

**`applyIncomingMessageCleanup({ bot, isAllowedChat, onLog? }): void`**

Регистрирует Telegraf-middleware (`bot.use`), которое удаляет каждое входящее сообщение пользователя (команды, текст, нажатия reply-клавиатуры) в разрешённых чатах — чтобы в чате оставалось только «живое меню» бота и его алерты. Ставить **до** остальных хендлеров; всегда вызывает `next()`, поэтому downstream-хендлеры по-прежнему видят `ctx.message` (серверное удаление не меняет объект update в памяти). Безвредные ошибки (`isBenignTelegramEditError`) проглатываются, остальные логируются через `onLog` (уровень `"warn"`).

### messageTracker.ts — Трекинг message ID

```
createMessageTracker() → MessageTracker
```

Хранит `Map<string, number[]>` — для каждого chatId список отправленных message_id. Используется для:
- Удаления старых сообщений меню при переходе на новый экран.
- Редактирования существующего сообщения вместо отправки нового.

**Методы:**

| Метод | Поведение |
|-------|-----------|
| `get(chatId)` | Возвращает `number[]`. Если нет — пустой массив `[]`. |
| `set(chatId, messageIdList)` | Перезаписывает список. |
| `delete(chatId)` | Удаляет запись. |
| `cleanup(chatId, excludeMessageId?)` | Удаляет запись из Map и возвращает список. Если передан `excludeMessageId` — исключает его из возвращаемого списка (этот message будет отредактирован, а не удалён). |

### deleteMessageList.ts — Пакетное удаление

```
deleteMessageListById({ telegram, chatId, messageIdList, onLog? }) → Promise<void>
```

Последовательно удаляет сообщения по ID. **Не бросает исключений** — ловит ошибку на каждом сообщении и логирует через `onLog`. Продолжает удаление даже если одно сообщение не удалось (уже удалено, нет прав и т.д.).

Принимает `Telegram` instance напрямую (не sender) — низкоуровневый примитив.

---

## Input (`src/input/`)

### inputStateManager.ts — Состояние ввода

```
createInputStateManager<TAction, TData>() → InputStateManager<TAction, TData>
```

Хранит `Map<string, InputState>` — для каждого chatId текущее состояние ввода пользователя.

`InputState`:
```typescript
{
  action: TAction,              // какое действие ожидает ввод (changeScore, createFilterRange, ...)
  callbackData?: Partial<TData>, // контекст: periodHours, rangeIndex, etc.
  messageId?: number,            // ID сообщения-подсказки для последующего редактирования
}
```

**Методы:** `get(chatId)`, `set(chatId, state)`, `delete(chatId)`, `has(chatId)`.

Типичный flow:
1. Пользователь нажимает кнопку "Change score" → `actionRouter` возвращает prompt.
2. Потребитель вызывает `inputState.set(chatId, { action: "changeScore", callbackData: { periodHours, rangeIndex } })`.
3. Следующее текстовое сообщение от пользователя → потребитель проверяет `inputState.has(chatId)`, получает state, обрабатывает ввод.
4. При успехе → `inputState.delete(chatId)`.

### inputValidator.ts — Валидаторы

**`validatePositiveNumber(value: number): boolean`** — `value > 0`.

**`validateIntegerAndPositive(value: number): ValidateIntegerAndPositiveResult`** — возвращает `{ isInteger: boolean, isPositive: boolean }`.

**`parseCommaSeparatedRange(text: string): ParseCommaSeparatedRangeResult`**

Парсит формат `"from,to"` для диапазонов фильтров.

Поддерживает:
- `"100,200"` → `{ from: 100, to: 200 }`
- `"100,"` → `{ from: 100, to: undefined }` (от 100 и выше)
- `",200"` → `{ from: undefined, to: 200 }` (до 200)
- `"-50,50"` → `{ from: -50, to: 50 }` (отрицательные значения)

Ошибки:
- Не 2 части → `"Invalid format..."`
- NaN значение → `"Invalid 'from'/'to' value..."`
- Обе части пусты → `"At least one value must be specified."`

### numericSettingInput.ts — Правка числовой настройки (0.6.0)

```
createNumericSettingInput<TKey>({ settingConfigByKey, saveValue, onSaved? }) → NumericSettingInput<TKey>
```

Общий поток «подсказка → ввод → проверка → сохранение → перерисовка» (из rubber `TelegramInterface.ts` handleText ~:2038 и подсказки ~:1596-1607). Состояние — внутренний `createInputStateManager` по chatId.

- `NumericSettingConfig`: `label`, `hint?`, `isZeroAllowed?` (0 разрешён — обычно «выключено»), `isIntegerRequired?`, `min?`, `max?` (включительно).
- `beginEdit(chatId, key)` → текст подсказки (по умолчанию `Enter a new value for "<label>"` + строка hint) или `null` для неизвестного ключа. Отправку делает потребитель.
- `handleText({ chatId, text })` → `notPending` (ничего не ждём или текст — команда `/…`), `invalid` (`errorText` с хвостом «Send the number again.»; ожидание сохраняется), `saved` (`saveValue`, затем сброс ожидания, затем `onSaved`).
- `validateNumericSettingValue(value, config, textSet?)` — чистая проверка: конечное число; при `isZeroAllowed` ≥ 0, иначе `validatePositiveNumber`; целое; min/max. Возвращает текст ошибки или `null`.
- `buildNumericSettingPromptText(config, textSet?)` — текст подсказки; `textSet?` — последний необязательный аргумент, по умолчанию `DEFAULT_NUMERIC_SETTING_TEXT_SET`.
- `cancel(chatId)`, `getPendingKey(chatId)`.
- `textSet?: Partial<NumericSettingTextSet>` в `createNumericSettingInput` — свои тексты (подсказка `prompt(config)`, каждая ошибка, хвост `sendAgain`), накладываются поверх `DEFAULT_NUMERIC_SETTING_TEXT_SET` (сегодняшние английские тексты); для приложений на другом языке (например, русский бот).
- `isCommaDecimalAccepted?: boolean` в `createNumericSettingInput` (по умолчанию `false`) — «0,1» читается как `0.1` (запятая → точка перед `Number(...)`, только для `/^-?\d+,\d+$/`); «1,2,3» по-прежнему отклоняется.

### itemListEditor.ts — Редактор списка строк (0.6.0)

```
createItemListEditor({ readItemList, writeItemList, getListTitle, normalizeItem?, addButtonText?, addCallbackPrefix?, deleteCallbackPrefix? }) → ItemListEditor
```

Экран списка «элемент — кнопка удаления, внизу ➕» (из coin-listing `telegramMenuController.ts`, `settingsScreens.ts`).

- `renderList(listKey)` → `{ text, inlineKeyboard, itemList }`; кнопки: `❌ <item>` c `ld:<listKey>:<item>`, `➕ Add` c `la:<listKey>` (префиксы настраиваются; помнить о пределе 64 байта у callback_data). Ряд Назад/Закрыть добавляет потребитель.
- `beginAdd(chatId, listKey)` → текст подсказки; `handleText` → `notPending` или `added` (`addedItemList` — только новых, запись только если есть новые).
- `deleteItem(listKey, item)` → новый список (запись только если элемент был).
- `parseCallbackData(data)` → `{ kind: "add", listKey }` / `{ kind: "delete", listKey, item }` / `null`.
- `parseListItemInput(text, normalizeItem?)` — разбиение по пробелам и запятым, без пустых и повторов.


### chatMessageObserver.ts — Последнее исходящее сообщение чата

`createChatMessageObserver({ bot, chatIdList })` возвращает `getLastMessageId(chatId)` и `stop()`. Подключается до обработчиков бота. Учитывает успешные отправки, копирование и пересылку сообщений, включая альбомы, только в перечисленные чаты; входящие сообщения, редактирование и чтение не учитывает. Номер берётся из ответа сервера; для копирования без данных чата используется получатель запроса. При обратном порядке ответов сохраняет больший номер. Доказательство: `src/message/chatMessageObserver.ts`.

Наблюдатель оборачивает основной клиент бота и отдельный клиент каждого контекста. Ссылки на контексты не накапливает. Успешное удаление через этот же клиент (`deleteMessage`, `deleteMessages`) именно последнего учтённого сообщения сбрасывает номер чата. `stop()` выключает наблюдение, очищает номера и восстанавливает исходный метод основного клиента, если после подключения его не заменили другой обёрткой; промежуточный обработчик после этого только передаёт обновление дальше. Доказательство: `src/message/chatMessageObserver.ts` (функции `createChatMessageObserver` и `stop`).
