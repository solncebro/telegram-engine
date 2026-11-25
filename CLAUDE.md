## Обязательное оформление названий инструментов

В приложениях для криптовалют любое название инструмента в текстах сообщений и подписях фотографий обязательно проходит через `formatClickableText` из этой библиотеки. Это правило действует для сигналов, меню создания заявок, позиций, истории, списков, результатов действий и фоновых извещений. Вместе с форматированием должен быть включён MarkdownV2; простой текст с названием инструмента не позволяет копирование и запрещён. Кавычки вручную не собирать, собственный форматтер не создавать. Остальную часть текста экранировать средствами библиотеки.

Нативные кнопки Telegram не поддерживают оформление текста. Не помещать в них буквальные маркеры разметки; копируемое название должно находиться в тексте или подписи соответствующей карточки.

# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Команды

```bash
yarn build              # Lint + компиляция TypeScript → dist/
yarn build:watch        # Компиляция в watch-режиме
yarn type-check         # Проверка типов (без emit)
yarn test               # Запустить все Jest-тесты
yarn test -- --testPathPattern=sender  # Запустить тесты по паттерну
yarn test:watch         # Тесты в watch-режиме
yarn test:coverage      # Тесты с отчётом по покрытию
yarn lint               # ESLint src/ test/
```

Последовательность верификации: `yarn type-check && yarn test && yarn build`

## Архитектура

`@solncebro/telegram-engine` — универсальная TypeScript-библиотека для Telegram ботов на базе Telegraf v4.16.3. Извлечена из `kliner-autotrade-funding` — все модули domain-agnostic, потребитель определяет свои enum'ы, типы и обработчики через дженерики и фабрики.

Runtime-зависимости: `telegraf` (боты) и `telegram` / gramjs (клиент пользовательского аккаунта, слой `userClient/`, с 0.6.0). Нет привязки к логгеру, `process.env` или доменной логике.

### Слои и поток данных

```
Потребитель
  │
  ▼
src/index.ts (barrel exports — единственная точка входа)
  │
 ├─ core/     Жизненный цикл ботов, crash guard, отправка, контроль доступа
 ├─ menu/     Inline-меню: callback_data, клавиатуры, роутинг, lifecycle, wizard
  ├─ input/    Управление вводом: состояние + валидация
  ├─ message/  Форматирование, разбиение, трекинг, удаление сообщений
  ├─ broadcast/ Рассылка всем пользователям, retry-логика
  ├─ command/  Декларативная регистрация команд бота, разбор аргументов
  ├─ userClient/ Клиент пользовательского аккаунта (gramjs): поток, история, альбомы, приглашения, сторож
  └─ utils/    pause(), describeError(), константы
```

### Ключевые архитектурные принципы

- **Функциональные фабрики** — `createX(args) → Interface`. Не классы. Состояние инкапсулировано в замыкании.
- **onLog callback** — логирование инжектируется потребителем, нет зависимости от конкретного логгера.
- **Нет process.env** — всё передаётся через конфиг явно.
- **Дженерики в menu/** — потребитель определяет свои `TStep`, `TAction`, `TData` enum'ы и типы.
- **Типы изолированы** — `src/types/*.types.ts`. Inline-типы в implementation-файлах запрещены.
- **Barrel export** — единственная точка входа `src/index.ts`, все публичные API экспортируются оттуда.

## Детальная документация

Подробные описания модулей, типов, тестирования и графа зависимостей находятся в `.claude/rules/`:

| Файл | Содержание |
|------|-----------|
| [core-layer.md](.claude/rules/core-layer.md) | createBot, markdownV2Guard, botRegistry, sender, accessControl, accessGuard — жизненный цикл ботов |
| [menu-layer.md](.claude/rules/menu-layer.md) | callbackEncoder, keyboardBuilder, navigationSchema, menuRouter, actionRouter |
| [message-and-input.md](.claude/rules/message-and-input.md) | escapeMarkdownV2Text, escapeMarkdownV2WithFormatting, formatClickableText, markdownV2Builder, repairMarkdownV2, stripMarkdownV2, splitMessage, messageTracker, deleteMessageList, inputStateManager, inputValidator, numericSettingInput, itemListEditor |
| [broadcast-and-command.md](.claude/rules/broadcast-and-command.md) | broadcaster, reporter, commandRegistrar, parseYesNoArgument, buildCommandNameFromKey |
| [types-and-dependencies.md](.claude/rules/types-and-dependencies.md) | Все типы, граф зависимостей между модулями |
| [user-client.md](.claude/rules/user-client.md) | createUserClient (gramjs): модель сообщения, диспетчер, альбомы, история, приглашения, сторож соединения |
| [testing-patterns.md](.claude/rules/testing-patterns.md) | Мокирование Telegraf, структура тестов, паттерны |

## Стиль кода

Во время разработки **обязательно** опирайся на скилл `code-style` — он содержит все правила форматирования, именования, типизации и структуры кода. Применяй его при написании, редактировании и ревью любого кода.

После завершения любой задачи (фича, багфикс, рефакторинг) **обязательно** запусти агент `code-style-enforcer` для проверки всех изменённых файлов на соответствие стилю кода.

### Message модуль — дополнительно

При работе с `src/message/markdownV2.ts`:
- `escapeMarkdownV2Text` — базовое экранирование, используется в `markdownV2Builder.*` методах и как fallback в `escapeMarkdownV2WithFormatting`
- `escapeMarkdownV2WithFormatting` — умное экранирование, требует точности в распознавании маркеров. Тесты включают реальные паттерны из `kliner-autotrade-funding`
- `markdownV2Builder` объект — чистые функции без побочных эффектов, каждый метод изолирован и тестируется отдельно
- Константа `FORMATTING_MARKER_LIST` — порядок маркеров критичен (`` ``` `` проверяется раньше `` ` ``)
