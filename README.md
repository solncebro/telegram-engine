# @solncebro/telegram-engine

Универсальная TypeScript-библиотека для Telegram ботов на базе [Telegraf](https://telegraf.js.org/) v4.

Предоставляет готовые механизмы: реестр ботов, inline-меню с навигацией, MarkdownV2, рассылка с pin'ами, управление вводом пользователя, декларативная регистрация команд.

Библиотека не привязана к доменной логике — потребитель определяет свои enum'ы, типы и обработчики через дженерики и конфигурацию.

---

## Установка

```bash
yarn add @solncebro/telegram-engine
```

Runtime-зависимости — `telegraf ^4.16.3` (боты) и `telegram ^2.26.22` (gramjs, клиент пользовательского аккаунта, раздел 8); устанавливаются автоматически.

---

## Быстрый старт

Минимальный бот за 20 строк:

```typescript
import {
  createBotRegistry,
  registerBotCommands,
} from "@solncebro/telegram-engine";

const registry = createBotRegistry({
  allowedPeerList: ["123456789"],
  onLog: (message, data) => console.log(message, data),
});

const bot = registry.register({
  botToken: "YOUR_BOT_TOKEN",
  botName: "MyBot",
});

await registerBotCommands({
  bot: bot.bot,
  commandConfigList: [
    {
      command: "start",
      description: "Запуск бота",
      handler: async (ctx) => {
        await ctx.reply("Привет!");
      },
    },
  ],
});

await registry.launchAll();
```

---

## Руководство по модулям

### 1. Core — Управление ботами

#### createBotRegistry — Реестр ботов

Центральная точка управления N ботами. Создаёт ботов, sender'ов и access control автоматически.

```typescript
import { createBotRegistry } from "@solncebro/telegram-engine";

const registry = createBotRegistry({
  // Список chat ID, которым разрешено взаимодействовать с ботами.
  // Пустой массив или отсутствие — разрешено всем.
  allowedPeerList: ["111111", "222222"],

  // Callback для логирования. Подключи свой логгер.
  onLog: (message, data) => logger.info(data, message),
});
```

Регистрация ботов:

```typescript
const serviceBot = registry.register({
  botToken: process.env.SERVICE_BOT_TOKEN!,
  botName: "Service",
  onError: (error, botName) => {
    logger.error({ error }, `Failed to launch ${botName}`);
  },
});

const notificationBot = registry.register({
  botToken: process.env.NOTIFICATION_BOT_TOKEN!,
  botName: "Notification",
});

// Запуск всех ботов
await registry.launchAll();

// Остановка (например, при SIGTERM)
process.on("SIGTERM", async () => {
  await registry.stopAll("SIGTERM");
});
```

Получение бота или sender'а по имени:

```typescript
const bot = registry.getBot("Service");       // Telegraf | undefined
const sender = registry.createSender("Service"); // TelegramSender | undefined
const registered = registry.get("Service");      // { instance, sender } | undefined
```

#### createBot — Одиночный бот

Если реестр не нужен:

```typescript
import { createBot } from "@solncebro/telegram-engine";

const instance = createBot({
  botToken: "TOKEN",
  botName: "MyBot",
  onError: (error, name) => console.error(name, error),
});

// Бот не запускается автоматически — ты контролируешь момент запуска
await instance.launch();

// Telegraf-инстанс для регистрации хендлеров
instance.bot.command("ping", (ctx) => ctx.reply("pong"));
```

Каждый бот из `createBot` сразу получает защиту MarkdownV2 (`installMarkdownV2Guard`): любой текст и подпись с `parse_mode: "MarkdownV2"` — и через `bot.telegram`, и через `ctx.reply` / `ctx.editMessageText` — перед отправкой проходит `repairMarkdownV2`. Если Telegram всё равно отвечает `can't parse entities`, сообщение один раз отправляется простым текстом. Настройки меняются и после создания бота:

```typescript
configureMarkdownV2Guard(instance.bot, {
  allowedMarkupList: ["bold", "italic", "code"],
  onRepair: ({ method, firstLine, repairList }) => logger.warn("MarkdownV2 repaired", { method, firstLine, repairList }),
  onParseFailure: ({ method, error }) => logger.error("MarkdownV2 refused", { method, error }),
});
```

#### createAccessControl — Контроль доступа

```typescript
import { createAccessControl } from "@solncebro/telegram-engine";

const ac = createAccessControl({ allowedPeerList: ["123", "456"] });

ac.isAllowedPeer("123");  // true
ac.isAllowedPeer("789");  // false

// Динамическое управление
ac.addPeer("789");
ac.removePeer("456");

// Пустой список = разрешено всем
const openAc = createAccessControl({ allowedPeerList: [] });
openAc.isAllowedPeer("любой");  // true

// Пустой список = никому (0.6.0), по умолчанию поведение прежнее
const closedAc = createAccessControl({ allowedPeerList: [], shouldAllowAllWhenEmpty: false });
closedAc.isAllowedPeer("любой");  // false
```

#### createAccessGuard — Единые ворота для всех обновлений (0.6.0)

Чужой чат не должен дотянуться до обработчика ни командой, ни текстом, ни reply-кнопкой, ни нажатием inline-кнопки.

```typescript
import { createAccessGuard } from "@solncebro/telegram-engine";

const accessGuard = createAccessGuard({
  isAllowedChatId: (chatId) => accessControl.isAllowedPeer(chatId),
  onLog: (level, message, data) => logger[level](data, message),
  shouldLogHandledUpdates: true, // строки «получено / обработано за N мс»
});

// Вариант 1: middleware — закрывает все виды обновлений разом (ставить первым)
bot.use(accessGuard.middleware);

// Вариант 2: обёртка отдельных обработчиков
bot.command("menu", (ctx) => accessGuard.guard(ctx, () => showMenu(ctx)));
bot.on("callback_query", (ctx) => accessGuard.guard(ctx, () => handleCallback(ctx)));
```

Чужаку — молчание; нажатие чужаком inline-кнопки получает пустой `answerCbQuery` (иначе кнопка крутится). Каждый чужой чат пишется в журнал один раз за жизнь процесса. Ошибка обработчика логируется, не бросается.

#### createSender — Отправка сообщений

Привязывает функции отправки к конкретному боту:

```typescript
import { createSender, createAccessControl } from "@solncebro/telegram-engine";

const sender = createSender({
  getBot: () => myTelegrafInstance,  // ленивая загрузка — бот может быть создан позже
  accessControl: createAccessControl({ allowedPeerList: ["123"] }),
  onLog: (msg) => console.log(msg),
});

// Отправка сообщения
await sender.sendMessage({
  message: "Привет!",
  peer: "123456789",
  useMarkdownV2: true,      // опционально
  isSilentMessage: false,    // опционально
  returnMessageId: false,    // опционально — если true, возвращает number
});

// Отправка + получение message_id
const messageId = await sender.sendMessage({
  message: "Важное сообщение",
  peer: "123456789",
  returnMessageId: true,
});

// Закрепление / открепление
await sender.pinMessage("123456789", messageId as number);
await sender.unpinMessage("123456789", messageId as number);

// Отправка с inline-клавиатурой
await sender.sendMessage({
  message: "Выберите действие",
  peer: "123456789",
  replyMarkup: {
    inline_keyboard: [[{ text: "OK", callback_data: "ok" }]],
  },
});

// Редактирование
await sender.editMessage({
  chatId: "123456789",
  messageId: 42,
  text: "Обновлённый текст",
  useMarkdownV2: true,
});

// Замена только клавиатуры (например, снять кнопки)
await sender.editMessageReplyMarkup("123456789", 42, { inline_keyboard: [] });

// Удаление
await sender.deleteMessage("123456789", 42);
```

Все методы безопасны: если бот не создан (`getBot()` вернул `undefined`) или peer не разрешён — метод завершается без ошибки.

---

### 2. Menu — Система inline-меню

Полноценная навигация по inline-клавиатурам с поддержкой Back/Main menu, валидацией параметров и роутингом шагов.

#### Шаг 1: Определи свои типы

```typescript
// types/menu.types.ts в твоём проекте

enum MenuStepEnum {
  main = "main",
  settings = "settings",
  selectCategory = "selectCategory",
  categoryDetail = "categoryDetail",
}

enum MenuActionEnum {
  toggleFeature = "toggleFeature",
  changeValue = "changeValue",
  back = "back",
  closeMenu = "closeMenu",
}

interface MenuCallbackData {
  step?: MenuStepEnum;
  action?: MenuActionEnum;
  categoryId?: string;
  page?: number;
}
```

#### Шаг 2: Настрой callbackEncoder

Telegram ограничивает `callback_data` до 64 байт. Encoder сжимает данные через short-коды:

```typescript
import {
  createCallbackEncoder,
  type FieldConfig,
} from "@solncebro/telegram-engine";

// Short-коды для enum-значений
const stepCodeByValue: Record<MenuStepEnum, string> = {
  [MenuStepEnum.main]: "m",
  [MenuStepEnum.settings]: "s",
  [MenuStepEnum.selectCategory]: "sc",
  [MenuStepEnum.categoryDetail]: "cd",
};
const stepValueByCode = Object.fromEntries(
  Object.entries(stepCodeByValue).map(([k, v]) => [v, k]),
) as Record<string, MenuStepEnum>;

const actionCodeByValue: Record<MenuActionEnum, string> = {
  [MenuActionEnum.toggleFeature]: "tf",
  [MenuActionEnum.changeValue]: "cv",
  [MenuActionEnum.back]: "b",
  [MenuActionEnum.closeMenu]: "cm",
};
const actionValueByCode = Object.fromEntries(
  Object.entries(actionCodeByValue).map(([k, v]) => [v, k]),
) as Record<string, MenuActionEnum>;

const fieldConfigList: Array<FieldConfig<MenuCallbackData>> = [
  {
    key: "step",
    shortCode: "s",
    encode: (v) => stepCodeByValue[v as MenuStepEnum],
    decode: (v) => stepValueByCode[v as string],
  },
  {
    key: "action",
    shortCode: "a",
    encode: (v) => actionCodeByValue[v as MenuActionEnum],
    decode: (v) => actionValueByCode[v as string],
  },
  {
    key: "categoryId",
    shortCode: "c",
    encode: (v) => String(v),
    decode: (v) => String(v),
  },
  {
    key: "page",
    shortCode: "p",
    encode: (v) => Number(v),
    decode: (v) => Number(v),
  },
];

const encoder = createCallbackEncoder<MenuCallbackData>(fieldConfigList);

// Использование
const encoded = encoder.encode({
  step: MenuStepEnum.categoryDetail,
  categoryId: "electronics",
  page: 2,
});
// → '{"s":"cd","c":"electronics","p":2}' (компактно, влезет в 64 байта)

const decoded = encoder.decode(encoded);
// → { step: "categoryDetail", categoryId: "electronics", page: 2 }
```

#### Шаг 3: Построй клавиатуры

```typescript
import { createKeyboardBuilder } from "@solncebro/telegram-engine";

// Две кнопки в ряду у всех клавиатур этого сборщика (по умолчанию — одна). Одну клавиатуру
// можно переложить иначе третьим аргументом build: kb.build(list, nav, { columnCount: 3 }).
const kb = createKeyboardBuilder(encoder, { columnCount: 2 });

// Клавиатура главного меню
const mainMenuKeyboard = kb.build([
  {
    text: "⚙️ Настройки",
    callbackData: { step: MenuStepEnum.settings },
  },
  {
    text: "📁 Категории",
    callbackData: { step: MenuStepEnum.selectCategory },
  },
  {
    text: "❌ Закрыть",
    callbackData: { action: MenuActionEnum.closeMenu },
  },
]);

// Клавиатура с навигацией (Back + Main menu)
const categoryKeyboard = kb.build(
  [
    { text: "📦 Электроника", callbackData: { step: MenuStepEnum.categoryDetail, categoryId: "electronics" } },
    { text: "👕 Одежда",     callbackData: { step: MenuStepEnum.categoryDetail, categoryId: "clothes" } },
  ],
  {
    backCallbackData: { step: MenuStepEnum.main },
    mainMenuCallbackData: { step: MenuStepEnum.main },
    backText: "⬅️ Назад",           // опционально, по умолчанию "Back"
    mainMenuText: "🏠 Главное меню", // опционально, по умолчанию "Main menu"
  },
);
```

#### Шаг 4: Опиши навигацию

```typescript
import {
  createNavigationSchema,
  type NavigationStepSchema,
} from "@solncebro/telegram-engine";

const schema: Record<MenuStepEnum, NavigationStepSchema<MenuStepEnum, MenuCallbackData>> = {
  [MenuStepEnum.main]: {
    requiredParamList: [],            // нет обязательных параметров
    backTo: null,                     // некуда возвращаться
    backParamList: [],
  },
  [MenuStepEnum.settings]: {
    requiredParamList: [],
    backTo: MenuStepEnum.main,        // Back → главное меню
    backParamList: [],
  },
  [MenuStepEnum.selectCategory]: {
    requiredParamList: [],
    backTo: MenuStepEnum.main,
    backParamList: [],
  },
  [MenuStepEnum.categoryDetail]: {
    requiredParamList: ["categoryId"], // для этого шага нужен categoryId
    backTo: MenuStepEnum.selectCategory,
    backParamList: [],                 // при Back categoryId не передаётся (возвращаемся к списку)
  },
};

const navigation = createNavigationSchema<MenuStepEnum, MenuCallbackData>(schema);

// Проверка: можно ли отрисовать шаг с такими параметрами?
navigation.validateStepParams(MenuStepEnum.categoryDetail, { categoryId: "electronics" }); // true
navigation.validateStepParams(MenuStepEnum.categoryDetail, {});                             // false

// Куда идти по Back?
navigation.getBackDestination(MenuStepEnum.categoryDetail, { categoryId: "electronics" });
// → { step: "selectCategory", params: {} }
```

#### Шаг 5: Настрой роутеры

```typescript
import { createMenuRouter, createActionRouter } from "@solncebro/telegram-engine";
import { Markup } from "telegraf";

const menuRouter = createMenuRouter<MenuStepEnum, MenuCallbackData>({
  [MenuStepEnum.main]: () => ({
    messageList: ["Главное меню"],
    keyboard: mainMenuKeyboard,
  }),

  [MenuStepEnum.settings]: async () => {
    const settings = await fetchSettings(); // твоя бизнес-логика

    return {
      messageList: [formatSettings(settings)],
      keyboard: settingsKeyboard,
    };
  },

  [MenuStepEnum.selectCategory]: () => ({
    messageList: ["Выберите категорию:"],
    keyboard: categoryKeyboard,
  }),

  [MenuStepEnum.categoryDetail]: async (data) => {
    const category = await fetchCategory(data.categoryId!);

    return {
      messageList: [formatCategory(category)],
      keyboard: categoryDetailKeyboard(data.categoryId!),
    };
  },
});

const actionRouter = createActionRouter<MenuActionEnum, MenuCallbackData>({
  [MenuActionEnum.toggleFeature]: async () => {
    await toggleFeature();

    return {
      messageList: ["Настройка изменена"],
      keyboard: settingsKeyboard,
    };
  },

  [MenuActionEnum.changeValue]: () => ({
    messageList: ["Введите новое значение:"],
    keyboard: inputKeyboard,
  }),

  [MenuActionEnum.back]: () => ({
    messageList: ["Главное меню"],
    keyboard: mainMenuKeyboard,
  }),

  [MenuActionEnum.closeMenu]: () => ({
    messageList: ["Меню закрыто"],
    keyboard: Markup.inlineKeyboard([]),
  }),
});

// Использование в хендлерах
const result = await menuRouter.handleStep(MenuStepEnum.settings, {});
// result.messageList → ["Настройки: ..."]
// result.keyboard → InlineKeyboard

const actionResult = await actionRouter.handleAction(MenuActionEnum.toggleFeature, {});
```

#### Шаг 6: Собери всё в callback_query handler

```typescript
const callbackQueryHandler = async (ctx: Context) => {
  if (!("data" in ctx.callbackQuery!)) return;

  const parsed = encoder.decode(ctx.callbackQuery!.data as string);
  if (!parsed) return;

  try {
    await ctx.answerCbQuery("Обработка...");
  } catch {}

  if (parsed.action) {
    const result = await actionRouter.handleAction(parsed.action, parsed);
    await ctx.editMessageText(result.messageList[0], result.keyboard);

    return;
  }

  if (parsed.step) {
    if (!navigation.validateStepParams(parsed.step, parsed)) {
      const back = navigation.getBackDestination(parsed.step, parsed);
      const fallbackStep = back?.step ?? MenuStepEnum.main;
      const result = await menuRouter.handleStep(fallbackStep, back?.params ?? {});
      await ctx.editMessageText(result.messageList[0], result.keyboard);

      return;
    }

    const result = await menuRouter.handleStep(parsed.step, parsed);
    await ctx.editMessageText(result.messageList[0], result.keyboard);
  }
};
```

---

### 3. Input — Управление вводом пользователя

Когда бот просит пользователя ввести текст (например, новое значение настройки), нужно запомнить что именно он вводит.

#### inputStateManager

```typescript
import { createInputStateManager } from "@solncebro/telegram-engine";

const inputState = createInputStateManager<MenuActionEnum, MenuCallbackData>();

// В callback_query handler — когда пользователь нажал "Изменить значение"
inputState.set(chatId, {
  action: MenuActionEnum.changeValue,
  callbackData: { categoryId: "electronics" },
  messageId: ctx.callbackQuery?.message?.message_id,
});

// В message handler — когда пользователь ввёл текст
if (inputState.has(chatId)) {
  const state = inputState.get(chatId)!;

  if (state.action === MenuActionEnum.changeValue) {
    const newValue = parseFloat(ctx.message.text);
    await saveValue(state.callbackData?.categoryId, newValue);
    await ctx.reply("Значение сохранено!");
    inputState.delete(chatId);
  }
}
```

#### Валидаторы

```typescript
import {
  validatePositiveNumber,
  validateIntegerAndPositive,
  parseCommaSeparatedRange,
} from "@solncebro/telegram-engine";

validatePositiveNumber(5);     // true
validatePositiveNumber(-1);    // false

validateIntegerAndPositive(5);   // { isInteger: true, isPositive: true }
validateIntegerAndPositive(5.5); // { isInteger: false, isPositive: true }

// Парсинг диапазонов "from,to"
parseCommaSeparatedRange("100,200");  // { isValid: true, values: { from: 100, to: 200 } }
parseCommaSeparatedRange("100,");     // { isValid: true, values: { from: 100, to: undefined } }
parseCommaSeparatedRange(",200");     // { isValid: true, values: { from: undefined, to: 200 } }
parseCommaSeparatedRange("-50,50");   // { isValid: true, values: { from: -50, to: 50 } }
parseCommaSeparatedRange("abc,200");  // { isValid: false, errorMessage: "Invalid 'from' value..." }
```

#### createNumericSettingInput — Правка числовой настройки (0.6.0)

Поток «кнопка → подсказка → число → проверка → сохранение → перерисовка» одинаков во всех ботах.

```typescript
import { createNumericSettingInput } from "@solncebro/telegram-engine";

type SettingKey = "baseVolume" | "leverage" | "cooldownMinutes";

const numericInput = createNumericSettingInput<SettingKey>({
  settingConfigByKey: {
    baseVolume: { label: "Base volume", hint: "USDT per trade" },
    leverage: { label: "Leverage", isIntegerRequired: true, min: 1, max: 20 },
    cooldownMinutes: { label: "Cooldown", isZeroAllowed: true, hint: "0 disables it" },
  },
  saveValue: ({ key, value }) => settingsStore.update({ [key]: value }),
  onSaved: ({ chatId, key }) => redrawSettingScreen(chatId, key),
});

// нажатие кнопки «изменить»
const promptText = numericInput.beginEdit(chatId, "leverage"); // 'Enter a new value for "Leverage"'
await ctx.reply(promptText ?? "Unknown setting");

// текстовое сообщение
const result = await numericInput.handleText({ chatId, text });

if (result.kind === "invalid") {
  await ctx.reply(`❌ ${result.errorText}`); // ожидание ввода сохраняется
}
```

`handleText` возвращает `notPending` (ничего не ждём или пришла команда `/…`), `invalid` или `saved`.

Свои тексты (например, русский бот) и запятая как десятичный разделитель — через `textSet` и `isCommaDecimalAccepted`:

```typescript
const numericInput = createNumericSettingInput<SettingKey>({
  settingConfigByKey: { /* ... */ },
  saveValue: ({ key, value }) => settingsStore.update({ [key]: value }),
  textSet: {
    prompt: (config) => `Новое значение для «${config.label}»`,
    positiveRequired: "Нужно положительное число.",
    sendAgain: "Отправьте число ещё раз.",
  },
  isCommaDecimalAccepted: true, // "0,1" читается как 0.1
});
```

`textSet` — частичный `NumericSettingTextSet`, накладывается поверх `DEFAULT_NUMERIC_SETTING_TEXT_SET` (сегодняшние английские тексты); незаданные поля остаются английскими. `isCommaDecimalAccepted` по умолчанию выключен — старые боты не меняют поведение.

#### createItemListEditor — Редактор списка (0.6.0)

Экран «каждый элемент — кнопка удаления, внизу ➕ Add» и ввод новых элементов через пробел или запятую.

```typescript
import { createItemListEditor } from "@solncebro/telegram-engine";

const listEditor = createItemListEditor({
  readItemList: (listKey) => settings[listKey] ?? [],
  writeItemList: ({ listKey, itemList }) => settingsStore.update({ [listKey]: itemList }),
  getListTitle: (listKey) => `🚫 ${listKey}`,
  normalizeItem: (item) => item.toUpperCase(),
});

const screen = await listEditor.renderList("blacklist");
await ctx.reply(screen.text, { reply_markup: { inline_keyboard: [...screen.inlineKeyboard, footerRow] } });

// в обработчике callback_query
const action = listEditor.parseCallbackData(callbackData);

if (action?.kind === "add") await ctx.reply(listEditor.beginAdd(chatId, action.listKey));
if (action?.kind === "delete") await listEditor.deleteItem(action.listKey, action.item);

// в обработчике текста
const added = await listEditor.handleText({ chatId, text }); // { kind: "added", addedItemList, itemList } | { kind: "notPending" }
```

---

### 4. Message — Работа с сообщениями

#### MarkdownV2

Полный набор утилит для безопасного форматирования сообщений в MarkdownV2:

```typescript
import {
  escapeMarkdownV2Text,
  escapeMarkdownV2WithFormatting,
  formatClickableText,
  markdownV2Builder,
} from "@solncebro/telegram-engine";

const price = 1234.56;
const symbol = "BTCUSDT";

// Способ 1: Экранирование + форматирование
const text = `Цена ${formatClickableText(symbol)}: ${escapeMarkdownV2Text(price)} USDT`;
// → "Цена `BTCUSDT`: 1234\.56 USDT"

// Способ 2: Использование markdownV2Builder
const message =
  `Символ: ${markdownV2Builder.code(symbol)}\n` +
  `Цена: ${markdownV2Builder.bold(price)} USDT\n` +
  `Статус: ${markdownV2Builder.italic("актуально")}`;
// → "Символ: `BTCUSDT`\nЦена: *1234\.56* USDT\nСтатус: _актуально_"

// Способ 3: Для сообщений с уже расставленной разметкой
const settingsMessage = "Order Volume: *100 USDT* (was: 50 USDT)";
const escaped = escapeMarkdownV2WithFormatting(settingsMessage);
// → "Order Volume: *100 USDT* \\(was: 50 USDT\\)"
// Bold сохранён, скобки экранированы

await sender.sendMessage({
  message,
  peer: chatId,
  useMarkdownV2: true,
});
```

**Функции:**

- **`escapeMarkdownV2Text(text | number): string`** — Экранирует все 18 спецсимволов: `_ * [ ] ( ) ~ ` > # + - = | { } . !` Используется когда текст не должен содержать форматирование.

- **`escapeMarkdownV2WithFormatting(text): string`** — Умное экранирование. Распознаёт пары маркеров (`*bold*`, `` `code` ``, `||spoiler||`, `_italic_`, `~strikethrough~`) и сохраняет их, экранируя только содержимое. Идеально для сообщений где разметка уже расставлена (например, Firebase settings, отчёты).

- **`formatClickableText(text | number): string`** — Оборачивает в backticks для кликабельного inline code в Telegram: `` `BTCUSDT` ``

- **`markdownV2Builder` объект-builder:**
  - `markdownV2Builder.bold(text)` → `*text*`
  - `markdownV2Builder.italic(text)` → `_text_`
  - `markdownV2Builder.code(text)` → `` `text` ``
  - `markdownV2Builder.strikethrough(text)` → `~text~`
  - `markdownV2Builder.spoiler(text)` → `||text||`
  - `markdownV2Builder.link(text, url)` → `[text](url)`
  - `markdownV2Builder.escape(text)` → экранирование без маркеров

- **`repairMarkdownV2(text, { allowedMarkupList? }): { text, repairList }`** — Починка уже собранного MarkdownV2 (куски экранированы, маркеры расставлены вручную). Принимаемый Telegram текст возвращается без изменений; всё, что Telegram отверг бы (неэкранированные спецсимволы, маркер без пары, перекрёстные маркеры, одиночная обратная косая черта, разметка вне `allowedMarkupList`), экранируется, ничего не удаляется. Повторный вызов ничего не меняет. `repairMarkdownV2("Entry: not placed (busy)").text` → `Entry: not placed \(busy\)`. Вызывается автоматически для всех ботов из `createBot`.

- **`stripMarkdownV2(text, { allowedMarkupList? }): string`** — Простой текст тем же разбором: маркеры убраны, экранирование снято, ссылка заменена своим текстом.

#### Разбиение длинных сообщений

```typescript
import { splitMessageToChunkList } from "@solncebro/telegram-engine";

const longReport = generateReport(); // может быть 10000+ символов

const chunkList = splitMessageToChunkList(longReport);
// chunkList: ["первая часть...", "вторая часть...", ...]

// Разбиение по строкам, не разрывает строки посередине.
// По умолчанию maxLength = 3500 (с запасом от лимита Telegram 4096).
// Можно передать свой лимит:
const smallChunkList = splitMessageToChunkList(longReport, 1000);
```

Для отчётов, разбитых на смысловые блоки пустой строкой, есть разбиение
по границам абзацев — оно сначала режет по пустым строкам, затем (если блок
всё равно велик) по строкам:

```typescript
import {
  splitMessageByBoundary,
  sendSplitMessage,
  TELEGRAM_MESSAGE_SPLIT_LIMIT, // 3500
} from "@solncebro/telegram-engine";

// Разбиение с сохранением абзацев целиком (когда влезают)
const partList = splitMessageByBoundary(report, TELEGRAM_MESSAGE_SPLIT_LIMIT);

// Разбить и отправить по частям — sender получает часть и её индекс
await sendSplitMessage({
  message: report,
  sender: (chunk, index) =>
    bot.telegram.sendMessage(chatId, chunk, { parse_mode: "MarkdownV2" }),
  limit: TELEGRAM_MESSAGE_SPLIT_LIMIT, // опционально
});
```

#### Трекинг сообщений меню

При навигации по inline-меню нужно удалять старые сообщения и редактировать текущее:

```typescript
import { createMessageTracker } from "@solncebro/telegram-engine";

const messageTracker = createMessageTracker();

// Запомнили ID отправленных сообщений меню
messageTracker.set(chatId, [msgId1, msgId2, msgId3]);

// При переходе на новый шаг — получаем список для удаления,
// исключая сообщение которое будем редактировать
const toDeleteList = messageTracker.cleanup(chatId, currentMessageId);
// toDeleteList: [msgId1, msgId3]  (msgId2 == currentMessageId — исключён)

// Удаляем старые
await deleteMessageListById({
  telegram: bot.telegram,
  chatId: numericChatId,
  messageIdList: toDeleteList,
});
```

#### Пакетное удаление

```typescript
import { deleteMessageListById } from "@solncebro/telegram-engine";

await deleteMessageListById({
  telegram: bot.telegram,
  chatId: 123456789,
  messageIdList: [100, 101, 102],
  onLog: (msg, data) => logger.warn(data, msg), // логирует ошибки, не бросает
});
```

Удаляет последовательно. Если одно сообщение не удалось (уже удалено, нет прав) — продолжает со следующим.

---

### 5. Broadcast — Рассылка

#### broadcastToRecipients — универсальный примитив

Низкоуровневая рассылка: вызывает `sendToPeer` для каждого получателя параллельно,
каждого — в своём try/catch, поэтому один упавший чат не блокирует остальных.
Содержимое и parse mode задаёт сам `sendToPeer` — примитив агностичен к виду
сообщения (текст, готовый MarkdownV2, фото). На нём построен `createBroadcaster`,
и его же удобно использовать для собственной рассылки:

```typescript
import { broadcastToRecipients } from "@solncebro/telegram-engine";

await broadcastToRecipients({
  recipientList: ["111111", "222222", "333333"],
  sendToPeer: (peer) =>
    bot.telegram.sendPhoto(peer, chartFileId, { caption: "Дневной график" }),
  onLog: (msg, data) => logger.error(data, msg),
  errorLogMessage: "Не удалось отправить график",
});
```

#### Broadcaster

```typescript
import { createBroadcaster } from "@solncebro/telegram-engine";

const sender = registry.createSender("Notification")!;

const broadcaster = createBroadcaster({
  sender,
  recipientList: ["111111", "222222", "333333"],
  onLog: (msg, data) => logger.error(data, msg),
});

// Отправить одно сообщение всем
await broadcaster.sendToAll("Сервер перезапущен", true); // true = MarkdownV2

// Отправить длинный отчёт (несколько чанков) всем
const chunkList = splitMessageToChunkList(longReport);
await broadcaster.sendChunkedToAll(chunkList, 300, true);
// 300ms пауза между чанками для одного получателя.
// Получатели обрабатываются параллельно.

// Отправить + закрепить (для дейли-репортов)
const pinnedMessageIdListByChatId = new Map<string, number[]>();

await broadcaster.sendAndPin({
  message: dailyReport,
  pinnedMessageIdListByChatId,    // broadcaster мутирует этот Map
  maxPinnedCount: 10,             // FIFO: если больше 10 — откреплят самый старый
  useMarkdownV2: true,
});
// После вызова pinnedMessageIdListByChatId содержит обновлённые списки
```

#### Reporter — Retry-обёртка

```typescript
import { createReporter } from "@solncebro/telegram-engine";

const reporter = createReporter({ broadcaster });

// Отправить событие. При ошибке — одна повторная попытка.
await reporter.reportEvent("Деплой завершён");
await reporter.reportEvent("Баланс: 1000 USDT", true); // MarkdownV2

// Отправить ошибку
await reporter.reportError("Ошибка подключения к API", error);
```

---

### 6. Command — Регистрация команд

```typescript
import { registerBotCommands } from "@solncebro/telegram-engine";

await registerBotCommands({
  bot: fundingBot.bot,

  // Контроль доступа (опционально)
  accessControl: createAccessControl({ allowedPeerList: ["123"] }),

  // Команды
  commandConfigList: [
    {
      command: "menu",
      description: "Показать меню",
      handler: async (ctx) => {
        const result = await menuRouter.handleStep(MenuStepEnum.main, {});
        await ctx.reply(result.messageList[0], result.keyboard);
      },
    },
    {
      command: "status",
      description: "Статус системы",
      handler: async (ctx) => {
        const status = await getSystemStatus();
        await ctx.reply(status, { parse_mode: "MarkdownV2" });
      },
    },
  ],

  // Обработчик inline-кнопок (опционально)
  callbackQueryHandler: async (ctx) => {
    // Парсинг callback_data, роутинг по шагам/действиям
    // (см. раздел "Menu" выше)
  },

  // Обработчик текстовых сообщений (опционально)
  messageHandler: async (ctx) => {
    // Обработка пользовательского ввода
    // (см. раздел "Input" выше)
  },

  // Логирование ошибок (опционально)
  onError: (msg, data) => logger.error(data, msg),
});
```

`registerBotCommands` выполняет:
1. `setMyCommands` — подсказки в UI Telegram.
2. `bot.command(...)` — для каждой команды с access check + try-catch.
3. `bot.on("callback_query", ...)` — если передан.
4. `bot.on("message", ...)` — если передан.
5. `bot.catch(...)` — catch-all для необработанных ошибок.

#### Аргументы команд (0.6.0)

```typescript
import { parseYesNoArgument, buildCommandNameFromKey } from "@solncebro/telegram-engine";

parseYesNoArgument("yes");   // true  ("true" тоже)
parseYesNoArgument("False"); // false ("no" тоже)
parseYesNoArgument("maybe"); // null

buildCommandNameFromKey("baseVolume"); // "base_volume" — имя команды из ключа настройки
```

---

### 7. Utils

```typescript
import { pause, TELEGRAM_MESSAGE_MAX_LENGTH } from "@solncebro/telegram-engine";

// Пауза
await pause(1000); // 1 секунда

// Константы
TELEGRAM_MESSAGE_MAX_LENGTH; // 3500
```

---

### 8. User Client — Пользовательский аккаунт Telegram (0.6.0)

Чтение каналов от имени обычного аккаунта (не бота) через gramjs: поток новых, изменённых и удалённых сообщений, история с места остановки, альбомы одним сообщением, фото в память, проверка приглашений без вступления, сторож соединения.

```typescript
import { createUserClient } from "@solncebro/telegram-engine";

const userClient = createUserClient({
  apiId: config.telegramApiId,
  apiHash: config.telegramApiHash,
  sessionString: config.telegramSession,
  onSessionChanged: (session) => secretStore.save(session), // строка в журнал не пишется
  onLog: (level, message, data) => logger[level](data, message),
  onConnectionLost: (error) => alert(`Telegram connection lost: ${String(error)}`),
  onConnectionRestored: () => fillGapForAllChannels(), // догрузка пропуска через iterateHistory
  // watchdogIntervalMs: 60_000, albumWaitMs: 1500, libraryLogLevel: "error"
});

await userClient.start(); // без авторизации и без loginPrompt — понятная ошибка, никаких вопросов в консоль

const unsubscribe = userClient.subscribe({
  chatIdList: ["-1002260702759", "2464386332"], // и «-100<id>», и голый id канала
  onNewMessage: async (message) => handleSignal(message),     // альбом приходит ОДНИМ сообщением
  onEditedMessage: async (message) => handleEdit(message),
  onDeletedMessage: async ({ chatId, messageIdList }) => handleDelete(chatId, messageIdList),
});

// First start without history: remember only where the channel is now.
const latestMessageId = await userClient.getLatestMessageId(chatId);

for await (const message of userClient.iterateHistory({ chatId, afterMessageId: lastSeenMessageId })) {
  await handleSignal(message); // по возрастанию id, альбомы склеены
}

const photo = await userClient.downloadPhoto(message.partList[0]); // Buffer | null

const invite = await userClient.checkInvite("pofsLgIQJAkwNWMy");
// { status: "member", chatId: "-100…", title } | { status: "notMember", title, participantsCount, isRequestNeeded, … } | { status: "invalid", reason }
// userClient.joinByInvite(hash) — вступает ТОЛЬКО по явному вызову
// userClient.listJoinedChannels() — каналы, где аккаунт уже состоит (без приглашения)

await userClient.stop(); // досылает недособранные альбомы, отключается
```

Модель `TelegramUserMessage`: `chatId` (строка, `-100<id>` для каналов), `messageId` (первая часть), `messageIdList`, `senderId`, `date` и `editDate` в миллисекундах, `text` (подпись альбома с той части, где она есть), `replyToMessageId`, `groupedId`, `partList` (сырые `Api.Message`), `photoCount`, `raw`.

Важно:
- Telegram **не гарантирует** события удаления; для личек и малых групп chatId удаления неизвестен (`null`) — такие события получают только подписки без фильтра.
- Правка части альбома приходит отдельным событием с одной частью в `partList` и тем же `groupedId`.
- Нельзя запускать два клиента с одной сессией одновременно.
- Вспомогательные функции: `toBareChannelId`, `toMarkedChannelChatId`, `isSameChannelChatId`, `extractMessageReplyInfo` (темы форумов), `extractRequiredWaitSeconds`, `runTelegramRequestWithRetry`, `iterateTelegramMessagePageList`, `iterateAssembledPostList`, `createLiveAlbumAssembler`, `createConnectionWatchdog`.

---

## Полный пример: бот с меню и рассылкой

```typescript
import {
  createBotRegistry,
  createCallbackEncoder,
  createKeyboardBuilder,
  createMenuRouter,
  createNavigationSchema,
  createInputStateManager,
  createBroadcaster,
  createReporter,
  registerBotCommands,
  escapeMarkdownV2Text,
  splitMessageToChunkList,
  type FieldConfig,
  type NavigationStepSchema,
} from "@solncebro/telegram-engine";

// ─── 1. Типы ──────────────────────────────────

enum StepEnum {
  main = "main",
  settings = "settings",
}

enum ActionEnum {
  toggleNotifications = "toggleNotifications",
  close = "close",
}

interface CallbackData {
  step?: StepEnum;
  action?: ActionEnum;
}

// ─── 2. Encoder + Keyboard ────────────────────

const encoder = createCallbackEncoder<CallbackData>([
  { key: "step", shortCode: "s", encode: (v) => String(v), decode: (v) => String(v) as StepEnum },
  { key: "action", shortCode: "a", encode: (v) => String(v), decode: (v) => String(v) as ActionEnum },
]);

const kb = createKeyboardBuilder(encoder);

// ─── 3. Navigation ───────────────────────────

const navigation = createNavigationSchema<StepEnum, CallbackData>({
  [StepEnum.main]: { requiredParamList: [], backTo: null, backParamList: [] },
  [StepEnum.settings]: { requiredParamList: [], backTo: StepEnum.main, backParamList: [] },
});

// ─── 4. Router ────────────────────────────────

let notificationsEnabled = true;

const menuRouter = createMenuRouter<StepEnum, CallbackData>({
  [StepEnum.main]: () => ({
    messageList: ["Главное меню"],
    keyboard: kb.build([
      { text: "⚙️ Настройки", callbackData: { step: StepEnum.settings } },
      { text: "❌ Закрыть", callbackData: { action: ActionEnum.close } },
    ]),
  }),
  [StepEnum.settings]: () => ({
    messageList: [`Уведомления: ${notificationsEnabled ? "ON" : "OFF"}`],
    keyboard: kb.build(
      [{ text: `${notificationsEnabled ? "🔕" : "🔔"} Переключить`, callbackData: { action: ActionEnum.toggleNotifications } }],
      { backCallbackData: { step: StepEnum.main }, mainMenuCallbackData: { step: StepEnum.main } },
    ),
  }),
});

// ─── 5. Registry + Commands ───────────────────

const registry = createBotRegistry({
  allowedPeerList: process.env.ALLOWED_USERS?.split(",") ?? [],
});

const bot = registry.register({
  botToken: process.env.BOT_TOKEN!,
  botName: "Main",
});

await registerBotCommands({
  bot: bot.bot,
  commandConfigList: [
    {
      command: "menu",
      description: "Показать меню",
      handler: async (ctx) => {
        const result = await menuRouter.handleStep(StepEnum.main, {});
        await ctx.reply(result.messageList[0], result.keyboard);
      },
    },
  ],
  callbackQueryHandler: async (ctx) => {
    if (!("data" in ctx.callbackQuery!)) return;

    const parsed = encoder.decode(ctx.callbackQuery!.data as string);
    if (!parsed) return;

    try { await ctx.answerCbQuery(); } catch {}

    if (parsed.action === ActionEnum.toggleNotifications) {
      notificationsEnabled = !notificationsEnabled;
      const result = await menuRouter.handleStep(StepEnum.settings, {});
      await ctx.editMessageText(result.messageList[0], result.keyboard);

      return;
    }

    if (parsed.action === ActionEnum.close) {
      await ctx.deleteMessage();

      return;
    }

    if (parsed.step) {
      const result = await menuRouter.handleStep(parsed.step, parsed);
      await ctx.editMessageText(result.messageList[0], result.keyboard);
    }
  },
  onError: (msg, data) => console.error(msg, data),
});

// ─── 6. Broadcast ─────────────────────────────

const sender = registry.createSender("Main")!;
const broadcaster = createBroadcaster({
  sender,
  recipientList: process.env.ALLOWED_USERS?.split(",") ?? [],
});
const reporter = createReporter({ broadcaster });

// Рассылка по расписанию
setInterval(async () => {
  await reporter.reportEvent(
    `Статус: ${escapeMarkdownV2Text(new Date().toISOString())}`,
    true,
  );
}, 60_000);

// ─── 7. Запуск ────────────────────────────────

await registry.launchAll();
console.log("Bot started");
```

---

## UI-движок: меню, экраны и пошаговые диалоги

Высокоуровневый слой поверх примитивов. Приложение **объявляет** своё меню (экраны, кнопки, шаги диалога) как данные и передаёт свои обработчики; библиотека выполняет всю механику взаимодействия одинаково в любом приложении. Доменной (например, торговой) логики библиотека не содержит — всё специфичное приходит параметрами.

### Канонические операции (одно поведение везде)

| Операция | Что делает | Чем вызывается |
|---|---|---|
| Заменить экран / навигация | удалить прошлые сообщения + отправить новое (текст / фото / клавиатура) | `menuReplacer.replaceMenu(ctx, { text, replyMarkup })` |
| Закрыть меню | удалить все отслеживаемые сообщения, ничего не слать | `menuReplacer.replaceMenu(ctx, { shouldCloseOnly: true })` |
| Снять клавиатуру (оставить сообщение) | убрать кнопки, текст оставить как историю | `dismissKeyboard(ctx)` |
| Загрузка (callback-кнопка) | мгновенный отклик: убрать клавиатуру либо показать `⏳`, затем результат | `loadingController.startCallbackLoading(ctx, mode)` |
| Загрузка (reply-кнопка) | удалить прошлое меню → `⏳` → результат | `loadingController.startHearsLoading(ctx)` |
| Назад | родитель экрана по дереву → заменить экран | `menuTree.getParent(screen)` |

### Шаг 1. Поверхность (один или несколько ботов)

`resolveSurface(ctx)` сообщает движку, в каком боте/чате работать и какой трекер сообщений использовать. Для одного бота — простая функция; для нескольких — выбор по токену бота из `ctx`.

```typescript
import {
  Context,
  createBot,
  createMessageTracker,
  createMenuReplacer,
  createLoadingController,
  type MenuSurface,
} from "@solncebro/telegram-engine";

const bot = createBot({ botToken: "YOUR_TOKEN", botName: "DemoBot" });
const chatId = "123456789";
const tracker = createMessageTracker();

const resolveSurface = (): MenuSurface | null => ({
  telegram: bot.bot.telegram,
  chatId,
  tracker,
});

const onLog = (level: "warn" | "error", message: string, meta?: Record<string, unknown>) =>
  console[level](`[Demo] ${message}`, meta ?? {});

const menuReplacer = createMenuReplacer({ resolveSurface, onLog });
const loadingController = createLoadingController({
  menuReplacer,
  resolveSurface,
  defaultLoadingText: "⏳ Загрузка...",
  onLog,
});
```

### Шаг 2. Дерево экранов

Приложение описывает дерево как карту «экран → родитель». Библиотека резолвит родителя, проверяет валидность экрана и строит нижний ряд `[Назад][Закрыть]`. Что показывать на каждом экране — задаёт приложение (функции `render`).

```typescript
import {
  createMenuTree,
  buildDismissReplyMarkup,
  type RawInlineButton,
} from "@solncebro/telegram-engine";

type Screen = "root" | "settings" | "notifications" | "about";

const menuTree = createMenuTree<Screen>({
  parentByScreen: {
    root: null,
    settings: "root",
    notifications: "settings",
    about: "root",
  },
});

const FOOTER_LABELS = {
  backText: "⬅️ Назад",
  backCallbackData: "nav_back",
  closeText: "✖️ Закрыть",
  closeCallbackData: "nav_close",
};

// render каждого экрана — это прикладные данные: заголовок + кнопки.
function renderScreen(screen: Screen): { text: string; buttons: RawInlineButton[][] } {
  const footer = menuTree.buildFooterRow(screen, FOOTER_LABELS);

  switch (screen) {
    case "root":
      return {
        text: "Главное меню",
        buttons: [
          [{ text: "⚙️ Настройки", callback_data: "open:settings" }],
          [{ text: "ℹ️ О боте", callback_data: "open:about" }],
          footer,
        ],
      };
    case "settings":
      return {
        text: "Настройки",
        buttons: [[{ text: "🔔 Уведомления", callback_data: "open:notifications" }], footer],
      };
    case "notifications":
      return { text: "Уведомления: включены", buttons: [footer] };
    case "about":
      return { text: "Демо-бот на @solncebro/telegram-engine", buttons: [footer] };
  }
}

async function showScreen(ctx: Context, screen: Screen): Promise<void> {
  const { text, buttons } = renderScreen(screen);
  await menuReplacer.replaceMenu(ctx, {
    text,
    replyMarkup: { inline_keyboard: buttons },
  });
}
```

### Шаг 3. Привязка кнопок (это делает приложение)

Регистрация кнопок и сами обработчики — прикладной код. Они «передаются внутрь»: дергают канонические операции движка.

```typescript
// Открыть экран
bot.bot.action(/^open:(.+)/, async (ctx) => {
  await loadingController.startCallbackLoading(ctx, "strip-keyboard");
  const target = ctx.match[1];

  if (menuTree.isValidScreen(target)) {
    await showScreen(ctx, target);
  }
});

// Назад
bot.bot.action("nav_back", async (ctx) => {
  await loadingController.startCallbackLoading(ctx, "strip-keyboard");
  // приложение хранит текущий экран как ему удобно; здесь для примера — из callback
  const current = "notifications" as Screen;
  const parent = menuTree.getParent(current) ?? "root";
  await showScreen(ctx, parent);
});

// Закрыть меню
bot.bot.action("nav_close", async (ctx) => {
  await ctx.answerCbQuery();
  await menuReplacer.replaceMenu(ctx, { shouldCloseOnly: true });
});
```

### Шаг 4. Кнопки-заготовки с памятью значений

Готовый ряд кнопок из дефолтов + недавно введённых значений (история не дублируется).

```typescript
import {
  buildPresetKeyboard,
  buildPresetDisplayList,
  promoteToFront,
} from "@solncebro/telegram-engine";

let recentAmountList: number[] = [];

function buildAmountKeyboard() {
  const displayList = buildPresetDisplayList({
    recentList: recentAmountList,
    defaultList: [100, 500, 1000],
    maxCount: 5,
  });

  return buildPresetKeyboard({
    valueList: displayList,
    callbackPrefix: "amount",
    formatText: (value) => `$${value}`,
  });
}

// при выборе значения — продвинуть его в начало истории
function rememberAmount(value: number): void {
  recentAmountList = promoteToFront(recentAmountList, value, 5);
}
```

### Шаг 5. Пошаговый диалог (движок шагов)

Движок хранит текущий шаг и собранные данные и переключает шаги. Сами шаги, тексты и проверки — целиком в приложении. Тип состояния (`OrderState`) и набор шагов объявляет приложение.

```typescript
import { createWizard } from "@solncebro/telegram-engine";

interface OrderState {
  step: "name" | "amount" | "confirm";
  name?: string;
  amount?: number;
}

const wizard = createWizard<OrderState>();
const KEY = "order"; // один диалог на чат; для нескольких чатов — ключ = chatId

// Старт диалога (например, по reply-кнопке "Создать")
async function startCreate(ctx: Context): Promise<void> {
  wizard.start(KEY, { step: "name" });
  await menuReplacer.replaceMenu(ctx, { text: "Введите название:", isPlainText: true });
}

// Маршрутизация текстового ввода по текущему шагу (это решает приложение)
bot.bot.on("text", async (ctx) => {
  const state = wizard.get(KEY);

  if (state === undefined) {
    return; // диалог не активен
  }

  const value = ctx.message.text.trim();

  if (state.step === "name") {
    state.name = value; // движок хранит объект по ссылке — мутация сохраняется
    state.step = "amount";
    await menuReplacer.replaceMenu(ctx, {
      text: "Сумма:",
      isPlainText: true,
      replyMarkup: { inline_keyboard: buildAmountKeyboard() },
    });
    return;
  }

  if (state.step === "amount") {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0) {
      await menuReplacer.replaceMenu(ctx, { text: "Нужно положительное число. Сумма:", isPlainText: true });
      return; // остаёмся на том же шаге
    }
    rememberAmount(amount);
    wizard.patch(KEY, { step: "confirm", amount });
    await menuReplacer.replaceMenu(ctx, {
      text: `Создать «${state.name}» на $${amount}?`,
      replyMarkup: { inline_keyboard: [[
        { text: "✅ Да", callback_data: "order_confirm" },
        { text: "✖️ Отмена", callback_data: "order_cancel" },
      ]] },
    });
  }
});

// Кнопка из заготовок суммы
bot.bot.action(/^amount:(\d+)/, async (ctx) => {
  const state = wizard.get(KEY);
  if (state?.step !== "amount") {
    await ctx.answerCbQuery("Сессия истекла");
    return;
  }
  await loadingController.startCallbackLoading(ctx, "strip-keyboard");
  const amount = Number(ctx.match[1]);
  rememberAmount(amount);
  wizard.patch(KEY, { step: "confirm", amount });
  await menuReplacer.replaceMenu(ctx, {
    text: `Создать «${state.name}» на $${amount}?`,
    replyMarkup: { inline_keyboard: [[
      { text: "✅ Да", callback_data: "order_confirm" },
      { text: "✖️ Отмена", callback_data: "order_cancel" },
    ]] },
  });
});

bot.bot.action("order_confirm", async (ctx) => {
  const loading = await loadingController.startCallbackLoading(ctx, "replace-text");
  const state = wizard.get(KEY);
  // ...прикладное действие (сохранить, вызвать API и т.д.)...
  wizard.reset(KEY);
  await loading.finalize(`Создано: ${state?.name} ($${state?.amount})`);
});

bot.bot.action("order_cancel", async (ctx) => {
  await ctx.answerCbQuery();
  wizard.reset(KEY);
  await menuReplacer.replaceMenu(ctx, { shouldCloseOnly: true });
});
```

Этого набора достаточно, чтобы собрать любое меню и любой пошаговый диалог: приложение описывает экраны, кнопки и шаги как данные, а механика взаимодействия (появление/замена/закрытие сообщений, загрузка, навигация, хранение шагов) приходит из библиотеки в едином виде.

---

## API Reference

### Экспорты

| Функция | Модуль | Описание |
|---------|--------|----------|
| `createBotRegistry` | core | Реестр N ботов с общим access control |
| `createBot` | core | Одиночный Telegraf-инстанс (с crash guard) |
| `applyBotCrashGuard` | core | Защита long polling от падения одного handler'а |
| `createSender` | core | Примитивы отправки (`sendMessage` с `replyMarkup`, `editMessageReplyMarkup`), привязанные к боту |
| `runWithSendRetry` | core | Повтор вызова Telegram: при ответе 429 до 3 повторов с паузой, которую просит Telegram; при сетевом сбое до 2 повторов (1 с и 3 с). Тот же, что внутри `createSender().sendMessage` |
| `createAccessControl` | core | Белый список peer ID (`shouldAllowAllWhenEmpty`) |
| `createAccessGuard` | core | Единые ворота для всех видов обновлений: `guard`, `middleware`, журнал чужих чатов |
| `createCallbackEncoder` | menu | Кодирование callback_data (64-байтный лимит) |
| `createKeyboardBuilder` | menu | Построение inline-клавиатур: `build` (плоский список, раскладка по `columnCount`), `buildRows` (явные ряды) |
| `createNavigationSchema` | menu | Граф навигации с валидацией |
| `createMenuRouter` | menu | Роутер шагов меню |
| `createActionRouter` | menu | Роутер действий |
| `createMenuTree` | menu | Дерево экранов: родитель / валидация / ряд `[Назад][Закрыть]` |
| `createMenuReplacer` | menu | Жизненный цикл сообщений: заменить экран / закрыть / удалить отслеживаемые |
| `createLoadingController` | menu | Индикатор загрузки для callback- и reply-кнопок (`LoadingHandle`) |
| `buildDismissReplyMarkup` | menu | Клавиатура из одной кнопки «Закрыть» |
| `dismissKeyboard` | menu | Снять inline-клавиатуру, сообщение оставить |
| `createWizard` | menu | Движок шагов: хранит шаг + данные, переключает шаги |
| `buildPresetKeyboard` | menu | Ряд кнопок-заготовок из списка значений |
| `buildPresetDisplayList` | menu | Слияние «недавние + дефолты» без дублей |
| `promoteToFront` | menu | Продвинуть значение в начало истории |
| `buildMessageIdListToDelete` | menu | Список ID на удаление (трекинг + callback-сообщение) |
| `isBenignTelegramEditError` | message | Распознать безвредную ошибку правки/удаления |
| `editMessageWithFallback` | message | Правка caption → откат на правку текста |
| `applyIncomingMessageCleanup` | message | Middleware: удалять входящие сообщения пользователя в разрешённых чатах |
| `logFailedTelegramAlert` | message | Залогировать отклонённый Promise отправки, не прерывая поток |
| `createInputStateManager` | input | Состояние ввода пользователя |
| `validatePositiveNumber` | input | Проверка `> 0` |
| `validateIntegerAndPositive` | input | Проверка целое + положительное |
| `parseCommaSeparatedRange` | input | Парсинг `"from,to"` |
| `createNumericSettingInput` | input | Поток правки числовой настройки: подсказка → проверка → сохранение |
| `validateNumericSettingValue` | input | Проверка числа по `NumericSettingConfig` |
| `buildNumericSettingPromptText` | input | Текст подсказки для числовой настройки |
| `DEFAULT_NUMERIC_SETTING_TEXT_SET` | input | Английские тексты по умолчанию (переопределяются через `textSet`) |
| `createItemListEditor` | input | Экран списка с удалением по кнопке и добавлением вводом |
| `parseListItemInput` | input | Разбор ввода «через пробел или запятую» |
| `escapeMarkdownV2Text` | message | Экранирование спецсимволов |
| `escapeMarkdownV2WithFormatting` | message | Экранирование с сохранением разметки |
| `formatClickableText` | message | Оборачивание в backticks |
| `markdownV2Builder` | message | Билдер bold/italic/code/spoiler/link/escape |
| `splitMessageToChunkList` | message | Разбиение по лимиту (по строкам) |
| `splitMessageByBoundary` | message | Разбиение по абзацам, затем по строкам |
| `sendSplitMessage` | message | Разбить и отправить по частям (sender получает часть + индекс) |
| `createMessageTracker` | message | Трекинг message ID по чатам |
| `createChatMessageObserver` | message | Номер последнего исходящего сообщения чата |
| `deleteMessageListById` | message | Пакетное удаление |
| `broadcastToRecipients` | broadcast | Универсальный примитив per-recipient fan-out |
| `createBroadcaster` | broadcast | Рассылка всем получателям |
| `createReporter` | broadcast | Retry-обёртка для рассылки |
| `registerBotCommands` | command | Декларативная регистрация команд |
| `parseYesNoArgument` | command | `yes/true` → true, `no/false` → false, иначе null |
| `buildCommandNameFromKey` | command | `baseVolume` → `base_volume` |
| `createUserClient` | userClient | Клиент пользовательского аккаунта (gramjs) |
| `toBareChannelId` / `toMarkedChannelChatId` / `isSameChannelChatId` | userClient | Приведение id канала между «-100<id>» и голым видом |
| `normalizeTelegramUserMessage` / `extractMessageReplyInfo` | userClient | Модель сообщения / данные ответа и темы |
| `iterateAssembledPostList` / `createLiveAlbumAssembler` / `DEFAULT_ALBUM_WAIT_MS` | userClient | Склейка альбомов в истории и в потоке |
| `extractRequiredWaitSeconds` / `runTelegramRequestWithRetry` | userClient | Паузы Telegram и повторы |
| `iterateTelegramMessagePageList` | userClient | Постраничное чтение истории по возрастанию |
| `createConnectionWatchdog` / `DEFAULT_WATCHDOG_INTERVAL_MS` / `DEFAULT_PROBE_TIMEOUT_MS` | userClient | Сторож соединения |
| `pause` | utils | `setTimeout` в Promise |
| `TELEGRAM_MESSAGE_MAX_LENGTH` | utils | 3500 |
| `TELEGRAM_MESSAGE_SPLIT_LIMIT` | message | 3500 (лимит по умолчанию для разбиения по абзацам) |
| `DEFAULT_BROADCAST_PAUSE_MS` | utils | 300 |
| `DEFAULT_MAX_PINNED_COUNT` | utils | 10 |
