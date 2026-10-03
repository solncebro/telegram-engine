import type { RawInlineButton } from "./keyboard.types";

interface InputState<TAction extends string, TData> {
  action: TAction;
  callbackData?: Partial<TData>;
  messageId?: number;
}

interface InputStateManager<TAction extends string, TData> {
  get: (chatId: string) => InputState<TAction, TData> | undefined;
  set: (chatId: string, state: InputState<TAction, TData>) => void;
  delete: (chatId: string) => void;
  has: (chatId: string) => boolean;
}

interface ValidateIntegerAndPositiveResult {
  isInteger: boolean;
  isPositive: boolean;
}

interface ParseCommaSeparatedRangeResult {
  isValid: boolean;
  errorMessage?: string;
  values?: {
    from?: number;
    to?: number;
  };
}

interface NumericSettingConfig {
  label: string;
  hint?: string;
  isZeroAllowed?: boolean;
  isIntegerRequired?: boolean;
  min?: number;
  max?: number;
}

interface NumericSettingTextSet {
  numberRequired: string;
  zeroOrMoreRequired: string;
  positiveRequired: string;
  wholeRequired: string;
  atLeast: (min: number) => string;
  atMost: (max: number) => string;
  sendAgain: string;
  prompt: (config: NumericSettingConfig) => string;
}

interface NumericSettingValueArgs<TKey extends string> {
  chatId: string;
  key: TKey;
  value: number;
}

interface CreateNumericSettingInputArgs<TKey extends string> {
  settingConfigByKey: Record<TKey, NumericSettingConfig>;
  saveValue: (args: NumericSettingValueArgs<TKey>) => Promise<void>;
  onSaved?: (args: NumericSettingValueArgs<TKey>) => void | Promise<void>;
  /** Overrides for the prompt/error texts (defaults are English); merged over the defaults key by key. */
  textSet?: Partial<NumericSettingTextSet>;
  /** "0,1" read as 0.1 — people type the decimal comma; off by default so existing bots keep their behaviour. */
  isCommaDecimalAccepted?: boolean;
}

interface HandleSettingTextArgs {
  chatId: string;
  text: string;
}

interface InputNotPendingResult {
  kind: "notPending";
}

interface NumericSettingInvalidResult<TKey extends string> {
  kind: "invalid";
  key: TKey;
  errorText: string;
}

interface NumericSettingSavedResult<TKey extends string> {
  kind: "saved";
  key: TKey;
  value: number;
}

type NumericSettingInputResult<TKey extends string> =
  | InputNotPendingResult
  | NumericSettingInvalidResult<TKey>
  | NumericSettingSavedResult<TKey>;

interface NumericSettingInput<TKey extends string> {
  beginEdit: (chatId: string, key: TKey) => string | null;
  handleText: (
    args: HandleSettingTextArgs,
  ) => Promise<NumericSettingInputResult<TKey>>;
  cancel: (chatId: string) => void;
  getPendingKey: (chatId: string) => TKey | null;
}

interface WriteItemListArgs {
  listKey: string;
  itemList: string[];
}

interface CreateItemListEditorArgs {
  readItemList: (listKey: string) => string[] | Promise<string[]>;
  writeItemList: (args: WriteItemListArgs) => Promise<void>;
  getListTitle: (listKey: string) => string;
  normalizeItem?: (item: string) => string;
  addButtonText?: string;
  addCallbackPrefix?: string;
  deleteCallbackPrefix?: string;
}

interface ItemListScreen {
  text: string;
  inlineKeyboard: RawInlineButton[][];
  itemList: string[];
}

interface ItemListAddCallbackAction {
  kind: "add";
  listKey: string;
}

interface ItemListDeleteCallbackAction {
  kind: "delete";
  listKey: string;
  item: string;
}

type ItemListCallbackAction =
  | ItemListAddCallbackAction
  | ItemListDeleteCallbackAction;

interface ItemListAddedResult {
  kind: "added";
  listKey: string;
  addedItemList: string[];
  itemList: string[];
}

type ItemListEditorTextResult = InputNotPendingResult | ItemListAddedResult;

interface ItemListEditor {
  renderList: (listKey: string) => Promise<ItemListScreen>;
  beginAdd: (chatId: string, listKey: string) => string;
  handleText: (args: HandleSettingTextArgs) => Promise<ItemListEditorTextResult>;
  deleteItem: (listKey: string, item: string) => Promise<string[]>;
  cancel: (chatId: string) => void;
  getPendingListKey: (chatId: string) => string | null;
  parseCallbackData: (data: string) => ItemListCallbackAction | null;
  buildAddCallbackData: (listKey: string) => string;
  buildDeleteCallbackData: (listKey: string, item: string) => string;
}

export type {
  NumericSettingConfig,
  NumericSettingTextSet,
  NumericSettingValueArgs,
  CreateNumericSettingInputArgs,
  HandleSettingTextArgs,
  InputNotPendingResult,
  NumericSettingInvalidResult,
  NumericSettingSavedResult,
  NumericSettingInputResult,
  NumericSettingInput,
  WriteItemListArgs,
  CreateItemListEditorArgs,
  ItemListScreen,
  ItemListAddCallbackAction,
  ItemListDeleteCallbackAction,
  ItemListCallbackAction,
  ItemListAddedResult,
  ItemListEditorTextResult,
  ItemListEditor,
  InputState,
  InputStateManager,
  ValidateIntegerAndPositiveResult,
  ParseCommaSeparatedRangeResult,
};
