import type { RawInlineButton } from "../types/keyboard.types";
import type {
  CreateItemListEditorArgs,
  HandleSettingTextArgs,
  ItemListCallbackAction,
  ItemListEditor,
  ItemListEditorTextResult,
  ItemListScreen,
} from "../types/input.types";
import { createInputStateManager } from "./inputStateManager";

const ADD_LIST_ITEM_ACTION = "addListItem";
const COMMAND_PREFIX = "/";
const DEFAULT_ADD_CALLBACK_PREFIX = "la:";
const DEFAULT_DELETE_CALLBACK_PREFIX = "ld:";
const CALLBACK_SEPARATOR = ":";
const ITEM_SEPARATOR_PATTERN = /[\s,]+/;

const parseListItemInput = (
  text: string,
  normalizeItem: (item: string) => string = (item) => item,
): string[] => {
  const itemList = text
    .split(ITEM_SEPARATOR_PATTERN)
    .map((item) => normalizeItem(item.trim()))
    .filter((item) => item.length > 0);

  return Array.from(new Set(itemList));
};

const createItemListEditor = (args: CreateItemListEditorArgs): ItemListEditor => {
  const addCallbackPrefix = args.addCallbackPrefix ?? DEFAULT_ADD_CALLBACK_PREFIX;
  const deleteCallbackPrefix =
    args.deleteCallbackPrefix ?? DEFAULT_DELETE_CALLBACK_PREFIX;
  const addButtonText = args.addButtonText ?? "➕ Add";
  const inputStateManager = createInputStateManager<
    typeof ADD_LIST_ITEM_ACTION,
    Record<"listKey", string>
  >();

  const buildAddCallbackData = (listKey: string): string =>
    `${addCallbackPrefix}${listKey}`;

  const buildDeleteCallbackData = (listKey: string, item: string): string =>
    `${deleteCallbackPrefix}${listKey}${CALLBACK_SEPARATOR}${item}`;

  const parseCallbackData = (data: string): ItemListCallbackAction | null => {
    if (data.startsWith(addCallbackPrefix)) {
      const listKey = data.slice(addCallbackPrefix.length);

      return listKey === "" ? null : { kind: "add", listKey };
    }

    if (!data.startsWith(deleteCallbackPrefix)) {
      return null;
    }

    const payload = data.slice(deleteCallbackPrefix.length);
    const separatorIndex = payload.indexOf(CALLBACK_SEPARATOR);

    if (separatorIndex <= 0 || separatorIndex === payload.length - 1) {
      return null;
    }

    return {
      kind: "delete",
      listKey: payload.slice(0, separatorIndex),
      item: payload.slice(separatorIndex + 1),
    };
  };

  const renderList = async (listKey: string): Promise<ItemListScreen> => {
    const itemList = await args.readItemList(listKey);
    const hintLine =
      itemList.length > 0
        ? `${itemList.length} item(s). Tap an item to remove it.`
        : "No items yet. Tap ➕ to add.";
    const inlineKeyboard: RawInlineButton[][] = itemList.map((item) => [
      { text: `❌ ${item}`, callback_data: buildDeleteCallbackData(listKey, item) },
    ]);

    inlineKeyboard.push([
      { text: addButtonText, callback_data: buildAddCallbackData(listKey) },
    ]);

    return {
      text: `${args.getListTitle(listKey)}\n\n${hintLine}`,
      inlineKeyboard,
      itemList,
    };
  };

  const beginAdd = (chatId: string, listKey: string): string => {
    inputStateManager.set(chatId, {
      action: ADD_LIST_ITEM_ACTION,
      callbackData: { listKey },
    });

    return `✏️ Send item(s) to add to "${args.getListTitle(listKey)}" — one or several, separated by space or comma.`;
  };

  const handleText = async ({
    chatId,
    text,
  }: HandleSettingTextArgs): Promise<ItemListEditorTextResult> => {
    const listKey = inputStateManager.get(chatId)?.callbackData?.listKey;
    const trimmedText = text.trim();

    if (listKey === undefined || trimmedText.startsWith(COMMAND_PREFIX)) {
      return { kind: "notPending" };
    }

    inputStateManager.delete(chatId);

    const inputItemList = parseListItemInput(trimmedText, args.normalizeItem);
    const currentItemList = await args.readItemList(listKey);
    const addedItemList = inputItemList.filter(
      (item) => !currentItemList.includes(item),
    );

    if (addedItemList.length === 0) {
      return { kind: "added", listKey, addedItemList, itemList: currentItemList };
    }

    const itemList = [...currentItemList, ...addedItemList];

    await args.writeItemList({ listKey, itemList });

    return { kind: "added", listKey, addedItemList, itemList };
  };

  const deleteItem = async (listKey: string, item: string): Promise<string[]> => {
    const currentItemList = await args.readItemList(listKey);
    const itemList = currentItemList.filter((currentItem) => currentItem !== item);

    if (itemList.length !== currentItemList.length) {
      await args.writeItemList({ listKey, itemList });
    }

    return itemList;
  };

  const cancel = (chatId: string): void => {
    inputStateManager.delete(chatId);
  };

  const getPendingListKey = (chatId: string): string | null =>
    inputStateManager.get(chatId)?.callbackData?.listKey ?? null;

  return {
    renderList,
    beginAdd,
    handleText,
    deleteItem,
    cancel,
    getPendingListKey,
    parseCallbackData,
    buildAddCallbackData,
    buildDeleteCallbackData,
  };
};

export { parseListItemInput, createItemListEditor };
