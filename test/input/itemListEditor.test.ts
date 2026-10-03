import { createItemListEditor, parseListItemInput } from "../../src/input/itemListEditor";

const createEditor = (initialItemList: string[] = []) => {
  const itemListByKey = new Map<string, string[]>([["blacklist", initialItemList]]);
  const writeItemList = jest.fn(async ({ listKey, itemList }: { listKey: string; itemList: string[] }) => {
    itemListByKey.set(listKey, itemList);
  });
  const editor = createItemListEditor({
    readItemList: (listKey) => itemListByKey.get(listKey) ?? [],
    writeItemList,
    getListTitle: (listKey) => `🚫 ${listKey}`,
    normalizeItem: (item) => item.toUpperCase(),
  });

  return { editor, writeItemList, itemListByKey };
};

describe("parseListItemInput", () => {
  it("splits by spaces and commas, drops empties and duplicates", () => {
    expect(parseListItemInput("btcusdt, ethusdt  BTCUSDT,,", (item) => item.toUpperCase())).toEqual(["BTCUSDT", "ETHUSDT"]);
    expect(parseListItemInput(" a b ")).toEqual(["a", "b"]);
  });
});

describe("createItemListEditor", () => {
  it("renders the list with a delete button per item and an add button", async () => {
    const { editor } = createEditor(["BTCUSDT"]);

    expect(await editor.renderList("blacklist")).toEqual({
      text: "🚫 blacklist\n\n1 item(s). Tap an item to remove it.",
      inlineKeyboard: [
        [{ text: "❌ BTCUSDT", callback_data: "ld:blacklist:BTCUSDT" }],
        [{ text: "➕ Add", callback_data: "la:blacklist" }],
      ],
      itemList: ["BTCUSDT"],
    });
  });

  it("renders an empty list hint", async () => {
    const { editor } = createEditor();

    expect((await editor.renderList("blacklist")).text).toBe("🚫 blacklist\n\nNo items yet. Tap ➕ to add.");
  });

  it("adds parsed items after the prompt and skips existing ones", async () => {
    const { editor, writeItemList } = createEditor(["BTCUSDT"]);

    expect(editor.beginAdd("1", "blacklist")).toContain('"🚫 blacklist"');

    const result = await editor.handleText({ chatId: "1", text: "btcusdt solusdt" });

    expect(result).toEqual({
      kind: "added",
      listKey: "blacklist",
      addedItemList: ["SOLUSDT"],
      itemList: ["BTCUSDT", "SOLUSDT"],
    });
    expect(writeItemList).toHaveBeenCalledWith({ listKey: "blacklist", itemList: ["BTCUSDT", "SOLUSDT"] });
    expect(editor.getPendingListKey("1")).toBeNull();
  });

  it("does not write when nothing new was sent", async () => {
    const { editor, writeItemList } = createEditor(["BTCUSDT"]);

    editor.beginAdd("1", "blacklist");
    await editor.handleText({ chatId: "1", text: "BTCUSDT" });

    expect(writeItemList).not.toHaveBeenCalled();
  });

  it("ignores text without a pending add and commands", async () => {
    const { editor } = createEditor();

    expect(await editor.handleText({ chatId: "1", text: "BTC" })).toEqual({ kind: "notPending" });

    editor.beginAdd("1", "blacklist");

    expect(await editor.handleText({ chatId: "1", text: "/menu" })).toEqual({ kind: "notPending" });
    expect(editor.getPendingListKey("1")).toBe("blacklist");

    editor.cancel("1");

    expect(editor.getPendingListKey("1")).toBeNull();
  });

  it("deletes an item", async () => {
    const { editor, writeItemList } = createEditor(["BTCUSDT", "ETHUSDT"]);

    expect(await editor.deleteItem("blacklist", "BTCUSDT")).toEqual(["ETHUSDT"]);
    expect(await editor.deleteItem("blacklist", "XRPUSDT")).toEqual(["ETHUSDT"]);
    expect(writeItemList).toHaveBeenCalledTimes(1);
  });

  it("parses its own callback data and rejects foreign data", () => {
    const { editor } = createEditor();

    expect(editor.parseCallbackData(editor.buildAddCallbackData("blacklist"))).toEqual({ kind: "add", listKey: "blacklist" });
    expect(editor.parseCallbackData(editor.buildDeleteCallbackData("blacklist", "BTCUSDT"))).toEqual({
      kind: "delete",
      listKey: "blacklist",
      item: "BTCUSDT",
    });
    expect(editor.parseCallbackData("menu:main")).toBeNull();
    expect(editor.parseCallbackData("ld:blacklist")).toBeNull();
    expect(editor.parseCallbackData("la:")).toBeNull();
  });
});
