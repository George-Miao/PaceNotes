import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { Expense, Settlement } from "../expense/model";
import { balances } from "../expense/money";
import { prepareCurrencyChange } from "../expense/rebase.server";
import { observeTripChanges } from "../external/changes.server";
import { itemForCreate } from "../trip/model";
import {
  addTripItem,
  beginExpenseEdit,
  createTripSnapshotStore,
  createTripUndoManager,
  normalizeTripDocument,
  readTripDocument,
  removeExpense,
  removeSettlement,
  removeTripItem,
  removeTripmate,
  setTripCurrency,
  setTripSettings,
  updateTripItem,
  upsertExpense,
  upsertFriend,
  upsertFriends,
  upsertSettlement,
} from "./document";
import { copyOf, expenseFor, financeIds, financialDocument, friendFor } from "./document-fixtures";

describe("financial document records", () => {
  it("reads legacy trips with empty finance defaults without erasing existing records", () => {
    const document = financialDocument();
    upsertExpense(document, expenseFor(financeIds.meal));
    document.getMap("metadata").delete("currency");

    expect(readTripDocument(document)).toMatchObject({
      currency: null,
      friends: { [financeIds.alice]: { name: "Alice" } },
      expenses: { [financeIds.meal]: { description: "Lunch" } },
      settlements: {},
    });
    normalizeTripDocument(document);
    expect(readTripDocument(document).expenses[financeIds.meal]?.amountMinor).toBe(1000);
    expect(readTripDocument(new Y.Doc())).toMatchObject({
      currency: null,
      friends: {},
      expenses: {},
      settlements: {},
    });
  });

  it("keeps names unique across archived friends and prevents new archived participation", () => {
    const document = financialDocument();
    upsertExpense(document, expenseFor(financeIds.historical));
    upsertFriend(document, friendFor(financeIds.bob, "Bob", true));

    expect(() => upsertFriend(document, friendFor(financeIds.other, " bOb "))).toThrow(
      "already exists",
    );
    expect(() =>
      upsertExpense(document, { ...expenseFor(financeIds.newPayer), payerId: financeIds.bob }),
    ).toThrow();
    expect(() =>
      upsertExpense(document, {
        ...expenseFor(financeIds.newShare),
        split: { kind: "equal", friendIds: [financeIds.bob] },
      }),
    ).toThrow();
    upsertExpense(document, { ...expenseFor(financeIds.historical), description: "Dinner" });
    expect(readTripDocument(document).expenses[financeIds.historical]?.description).toBe("Dinner");
    expect(() => setTripCurrency(document, "USD")).toThrow("Rebase");
    expect(readTripDocument(document).currency).toBe("EUR");
  });

  it("applies valid tripmate renames together and rejects an invalid set without changes", () => {
    const document = financialDocument();
    const alice = friendFor(financeIds.alice, "Alice");
    const bob = friendFor(financeIds.bob, "Bob");

    upsertFriends(document, [
      { ...alice, name: "Bob" },
      { ...bob, name: "Alice" },
    ]);
    expect(readTripDocument(document).friends[alice.id]?.name).toBe("Bob");
    expect(readTripDocument(document).friends[bob.id]?.name).toBe("Alice");

    expect(() =>
      upsertFriends(document, [
        { ...alice, name: "Same" },
        { ...bob, name: "Same" },
      ]),
    ).toThrow("A tripmate with this name already exists");
    expect(readTripDocument(document).friends[alice.id]?.name).toBe("Bob");
    expect(readTripDocument(document).friends[bob.id]?.name).toBe("Alice");
    document.destroy();
  });

  it("resolves concurrent case-insensitive friend names, including archived reservations", () => {
    const source = financialDocument();
    upsertFriend(source, friendFor(financeIds.manual, "Casey (2)", true));
    const seed = Y.encodeStateAsUpdate(source);
    const first = new Y.Doc();
    const second = new Y.Doc();
    Y.applyUpdate(first, seed);
    Y.applyUpdate(second, seed);
    upsertFriend(first, friendFor(financeIds.other, "cAsEy", true));
    upsertFriend(second, friendFor(financeIds.newPayer, "Casey"));
    const firstUpdate = Y.encodeStateAsUpdate(first);
    const secondUpdate = Y.encodeStateAsUpdate(second);
    Y.applyUpdate(first, secondUpdate);
    Y.applyUpdate(second, firstUpdate);

    expect(readTripDocument(first).friends[financeIds.other]?.name).toBe("cAsEy");
    expect(readTripDocument(first).friends[financeIds.newPayer]?.name).toBe("Casey (3)");
    expect(readTripDocument(second).friends).toEqual(readTripDocument(first).friends);
    expect(() => upsertFriend(first, friendFor(financeIds.newShare, "casey (3)"))).toThrow(
      "already exists",
    );
    normalizeTripDocument(first);
    normalizeTripDocument(second);
    expect(first.getMap<Y.Map<unknown>>("friends").get(financeIds.newPayer)?.get("name")).toBe(
      "Casey (3)",
    );
    expect(readTripDocument(second).friends).toEqual(readTripDocument(first).friends);
  });

  it("preserves independent concurrent edits to different expense fields", () => {
    const source = financialDocument();
    upsertExpense(source, expenseFor(financeIds.shared));
    const seed = Y.encodeStateAsUpdate(source);
    const first = new Y.Doc();
    const second = new Y.Doc();
    Y.applyUpdate(first, seed);
    Y.applyUpdate(second, seed);

    upsertExpense(first, {
      ...expenseFor(financeIds.shared),
      description: "Edited lunch",
    });
    upsertExpense(second, {
      ...expenseFor(financeIds.shared),
      category: "transport",
    });
    const firstUpdate = Y.encodeStateAsUpdate(first);
    const secondUpdate = Y.encodeStateAsUpdate(second);
    Y.applyUpdate(first, secondUpdate);
    Y.applyUpdate(second, firstUpdate);

    expect(readTripDocument(first).expenses[financeIds.shared]).toMatchObject({
      description: "Edited lunch",
      category: "transport",
    });
    expect(readTripDocument(second).expenses[financeIds.shared]).toEqual(
      readTripDocument(first).expenses[financeIds.shared],
    );
  });

  it("applies a quoted amount over synced metadata without including it in local undo", () => {
    const document = financialDocument();
    const original = expenseFor(financeIds.meal);
    upsertExpense(document, original);
    const remote = copyOf(document);
    const undo = createTripUndoManager(document);
    const edit = beginExpenseEdit(document, original);
    const draft = {
      ...original,
      amountMinor: 1200,
      currency: "USD",
      conversion: { ...original.conversion, source: "test", rate: 0.9, amountMinor: 1080 },
    };
    const updated = { ...original, description: "Breakfast", payerId: financeIds.bob };
    upsertExpense(remote, updated);
    Y.applyUpdate(document, Y.encodeStateAsUpdate(remote));

    expect(edit.save(draft)).toBe(true);
    expect(readTripDocument(document).expenses[original.id]).toEqual({
      ...draft,
      description: updated.description,
      payerId: updated.payerId,
    });
    undo.undo();
    expect(readTripDocument(document).expenses[original.id]).toEqual(updated);
    undo.destroy();
    remote.destroy();
    document.destroy();
  });

  it("rejects stale deletes and competing edits to one field or to the total and shares", () => {
    const document = financialDocument();
    const original = expenseFor(financeIds.meal);
    upsertExpense(document, original);
    const edit = beginExpenseEdit(document, original);
    const changed: Expense = {
      ...original,
      description: "Breakfast",
      split: { kind: "exact", shares: { [financeIds.alice]: 600, [financeIds.bob]: 400 } },
    };
    upsertExpense(document, changed);
    const undo = createTripUndoManager(document);
    const rename = { ...original, description: "Dinner" };
    const increase = {
      ...original,
      amountMinor: 1500,
      conversion: { ...original.conversion, amountMinor: 1500 },
    };
    expect(edit.save(rename)).toBe(false);
    expect(edit.save(increase)).toBe(false);
    expect(edit.remove()).toBe(false);
    expect(undo.canUndo()).toBe(false);
    expect(readTripDocument(document).expenses[original.id]).toEqual(changed);
    const matching = { ...original, description: changed.description };
    expect(edit.save(matching)).toBe(true);
    expect(undo.canUndo()).toBe(false);
    undo.destroy();
    document.destroy();
  });

  it("distinguishes explicit payer and split choices from untouched or convergent edits", () => {
    const document = financialDocument();
    const original = expenseFor(financeIds.meal);
    upsertExpense(document, original);
    const edit = beginExpenseEdit(document, original);
    const current: Expense = { ...original, payerId: financeIds.bob, split: { kind: "payer" } };
    upsertExpense(document, current);
    const draft = { ...original, description: "Breakfast" };
    expect(edit.save(draft, { payer: true })).toBe(false);
    expect(edit.save(draft, { split: true })).toBe(false);
    expect(readTripDocument(document).expenses[original.id]).toEqual(current);
    const converged = { ...current, description: draft.description };
    expect(edit.save(converged, { payer: true, split: true })).toBe(true);
    expect(readTripDocument(document).expenses[original.id]).toEqual(converged);
    document.destroy();
  });

  it("does not reuse a quote after the linked day changes or overwrite a refreshed rate", () => {
    const document = financialDocument();
    addTripItem(document, itemForCreate("note", "2027-01-01", { id: "visit" }));
    const original = expenseFor(financeIds.meal, "visit");
    upsertExpense(document, original);
    const edit = beginExpenseEdit(document, original);
    const draft = {
      ...original,
      currency: "USD",
      conversion: { ...original.conversion, rate: 0.9, amountMinor: 900, source: "test" },
    };
    updateTripItem(document, "visit", { dayId: "2027-01-02" });
    expect(edit.save(draft)).toBe(false);
    expect(readTripDocument(document).expenses[original.id]).toMatchObject({
      date: "2027-01-02",
      currency: "EUR",
    });

    const foreign = { ...draft, itemId: null, followsItemDate: false, date: null };
    upsertExpense(document, foreign);
    const changeCategory = beginExpenseEdit(document, foreign);
    const refreshed = { ...foreign.conversion, rate: 0.8, amountMinor: 800 };
    upsertExpense(document, { ...foreign, conversion: refreshed });
    const recategorized = { ...foreign, category: "fees" } satisfies Expense;
    expect(changeCategory.save(recategorized)).toBe(true);
    expect(readTripDocument(document).expenses[original.id]).toEqual({
      ...recategorized,
      conversion: refreshed,
    });
    document.destroy();
  });

  it("never recreates or retargets a draft when another expense takes its entry", () => {
    const document = financialDocument();
    addTripItem(document, itemForCreate("note", "2027-01-01", { id: "visit" }));
    const original = expenseFor(financeIds.first, "visit");
    const replacement = expenseFor(financeIds.second, "visit");
    const draft = { ...original, description: "Late edit" };
    upsertExpense(document, original);
    const edit = beginExpenseEdit(document, original, "visit");
    removeExpense(document, original.id);
    expect(edit.save(draft)).toBe(false);
    expect(readTripDocument(document).expenses).toEqual({});
    const create = beginExpenseEdit(document, null, "visit");
    upsertExpense(document, replacement);
    expect(edit.save(draft)).toBe(false);
    expect(create.save(draft)).toBe(false);
    expect(readTripDocument(document).expenses).toEqual({ [replacement.id]: replacement });

    removeExpense(document, replacement.id);
    upsertExpense(document, original);
    const linked = beginExpenseEdit(document, original, "visit");
    const detached = { ...original, itemId: null, date: null, followsItemDate: false };
    upsertExpense(document, detached);
    expect(linked.save(draft)).toBe(false);
    expect(readTripDocument(document).expenses[original.id]).toEqual(detached);
    document.destroy();
  });

  it("does not attach a pending expense to a replacement itinerary item on the same day", async () => {
    const local = financialDocument();
    const day = "2027-01-01";
    const id = "visit";
    addTripItem(local, itemForCreate("note", day, { id, title: "Train" }));
    const remote = copyOf(local);
    const inline = beginExpenseEdit(local, null, id);
    const ledger = beginExpenseEdit(local, null).selectItem(id);
    const quote = Promise.withResolvers<Expense>();
    const saving = quote.promise.then((draft) => inline.save(draft));
    removeTripItem(remote, id);
    addTripItem(remote, itemForCreate("note", day, { id, title: "Boat" }));
    Y.applyUpdate(local, Y.encodeStateAsUpdate(remote));
    const draft = expenseFor(financeIds.meal, id);
    quote.resolve(draft);
    expect(await saving).toBe(false);
    expect(ledger.save(draft)).toBe(false);
    expect(readTripDocument(local).items[id]?.title).toBe("Boat");
    expect(readTripDocument(local).expenses).toEqual({});
    remote.destroy();
    local.destroy();
  });

  it("refuses a pending quote and a stale delete after a peer reuses the expense UUID", async () => {
    const local = financialDocument();
    const original = expenseFor(financeIds.meal);
    upsertExpense(local, original);
    const remote = copyOf(local);
    const edit = beginExpenseEdit(local, original);
    const quote = Promise.withResolvers<Expense["conversion"]>();
    const saving = quote.promise.then((conversion) =>
      edit.save({ ...original, amountMinor: 1900, conversion }),
    );
    removeExpense(remote, original.id);
    const replacement = { ...original, description: "Replacement" };
    upsertExpense(remote, replacement);
    Y.applyUpdate(local, Y.encodeStateAsUpdate(remote));
    quote.resolve({ ...original.conversion, amountMinor: 1900 });
    expect(await saving).toBe(false);
    expect(readTripDocument(local).expenses[original.id]).toEqual(replacement);
    upsertExpense(remote, original);
    Y.applyUpdate(local, Y.encodeStateAsUpdate(remote));
    expect(edit.remove()).toBe(false);
    expect(readTripDocument(local).expenses[original.id]).toEqual(original);
    remote.destroy();
    local.destroy();
  });

  it("merges a description when a mixed split is rebuilt in participant order", () => {
    const document = financialDocument();
    const { alice, bob, other } = financeIds;
    upsertFriend(document, friendFor(other, "Cara"));
    const original = {
      ...expenseFor(financeIds.meal),
      split: {
        kind: "mixed",
        friendIds: [alice, bob, other],
        shares: { [bob]: 300, [alice]: 200 },
      },
    } satisfies Expense;
    upsertExpense(document, original);
    const edit = beginExpenseEdit(document, original);
    const updated = {
      ...original,
      amountMinor: 1900,
      conversion: { ...original.conversion, amountMinor: 1900 },
    };
    upsertExpense(document, updated);
    const draft = {
      ...original,
      description: "Lunch with Cara",
      split: { ...original.split, shares: { [alice]: 200, [bob]: 300 } },
    };
    expect(edit.save(draft)).toBe(true);
    expect(readTripDocument(document).expenses[original.id]).toEqual({
      ...updated,
      description: draft.description,
    });
    expect(balances(readTripDocument(document))[other]).toBe(-1400);
    document.destroy();
  });

  it("keeps totals, quotes and exact shares together after competing edits", () => {
    const first = financialDocument();
    const meal = expenseFor(financeIds.meal);
    upsertExpense(first, meal);
    const second = copyOf(first);
    upsertExpense(first, {
      ...meal,
      amountMinor: 1200,
      conversion: { ...meal.conversion, amountMinor: 1200 },
    });
    upsertExpense(second, {
      ...meal,
      split: { kind: "exact", shares: { [financeIds.alice]: 600, [financeIds.bob]: 400 } },
    });
    Y.applyUpdate(first, Y.encodeStateAsUpdate(second));
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
    const snapshot = readTripDocument(first);
    const saved = snapshot.expenses[meal.id];
    expect(saved).toEqual(readTripDocument(second).expenses[meal.id]);
    expect(saved?.amountMinor).toBe(saved?.split.kind === "exact" ? 1000 : 1200);
    expect(saved?.conversion.amountMinor).toBe(saved?.amountMinor);
    expect(balances(snapshot)[financeIds.bob]).toBe(saved?.split.kind === "exact" ? -400 : -600);
  });

  it("restores an archived payer when an expense arrives after removal or returns on undo", () => {
    const document = financialDocument();
    const remote = copyOf(document);
    const expense = expenseFor(financeIds.meal);
    upsertExpense(remote, expense);
    removeTripmate(document, financeIds.alice);
    expect(readTripDocument(document).friends[financeIds.alice]).toBeUndefined();
    Y.applyUpdate(document, Y.encodeStateAsUpdate(remote));
    const restored = readTripDocument(document);
    expect(restored.friends[financeIds.alice]).toMatchObject({ name: "Alice", archived: true });
    expect(balances(restored)[financeIds.alice]).toBe(500);
    const undo = createTripUndoManager(document);
    removeExpense(document, expense.id);
    expect(readTripDocument(document).friends[financeIds.alice]).toBeUndefined();
    undo.undo();
    expect(balances(readTripDocument(document))[financeIds.alice]).toBe(500);
    undo.destroy();
  });

  it("rejects pending quotes for the old currency and invalidates late synchronized quotes", async () => {
    const document = financialDocument();
    const peer = copyOf(document);
    const expense = expenseFor(financeIds.meal);
    setTripCurrency(document, "USD");
    expect(() => upsertExpense(document, expense, "EUR")).toThrow(/currency/);
    upsertExpense(peer, expense, "EUR");
    Y.applyUpdate(document, Y.encodeStateAsUpdate(peer));
    const stale = readTripDocument(document);
    expect(stale.expenses[expense.id]?.conversion.stale).toBe(true);
    expect(() => balances(stale)).toThrow(/rates/);
    const commit = await prepareCurrencyChange(stale, "EUR");
    setTripSettings(document, { ...stale, distanceUnit: "imperial" });
    expect(commit(document, readTripDocument(document))).toBe(false);
    expect(readTripDocument(document).currency).toBe("USD");
    const current = readTripDocument(document);
    const retry = await prepareCurrencyChange(current, "EUR");
    expect(retry(document, current)).toBe(true);
    expect(balances(readTripDocument(document))[financeIds.bob]).toBe(-500);
  });

  it("notifies subscribers of an implicit detachment after a concurrent item deletion", () => {
    const document = financialDocument();
    addTripItem(document, itemForCreate("note", "2027-01-01", { id: "lunch" }));
    const remote = copyOf(document);
    removeTripItem(remote, "lunch");
    upsertExpense(document, expenseFor(financeIds.meal, "lunch"));
    const notices: string[][] = [];
    const unsubscribe = observeTripChanges(document, (change) => notices.push(change.expenses));
    Y.applyUpdate(document, Y.encodeStateAsUpdate(remote));
    unsubscribe();
    expect(readTripDocument(document).expenses[financeIds.meal]?.itemId).toBeNull();
    removeExpense(document, financeIds.meal);
    expect(notices).toEqual([[financeIds.meal]]);
  });

  it("rejects an occupied item, follows item dates, and detaches on deletion", () => {
    const document = financialDocument();
    addTripItem(document, itemForCreate("note", "2027-01-01", { id: "visit" }));
    const foreign = {
      ...expenseFor(financeIds.first, "visit"),
      currency: "USD",
      conversion: {
        amountMinor: 900,
        rate: 0.9,
        requestedDate: "2027-01-01",
        observedDate: "2027-01-01",
        source: "frankfurter",
        stale: false,
      },
    } satisfies Expense;
    upsertExpense(document, foreign);
    expect(() => upsertExpense(document, expenseFor(financeIds.second, "visit"))).toThrow(
      "already has",
    );

    updateTripItem(document, "visit", { dayId: "2027-01-02" });
    expect(readTripDocument(document).expenses[financeIds.first]).toMatchObject({
      date: "2027-01-02",
      conversion: { stale: true },
    });
    removeTripItem(document, "visit");
    expect(readTripDocument(document).expenses[financeIds.first]).toMatchObject({
      itemId: null,
      followsItemDate: false,
      date: null,
      category: "food",
      conversion: { stale: true },
    });
    addTripItem(document, itemForCreate("note", "2027-01-01", { id: "other-visit" }));
    upsertExpense(document, {
      ...expenseFor(financeIds.manualDate, "other-visit"),
      date: "2027-01-04",
      followsItemDate: false,
      category: "lodging",
    });
    removeTripItem(document, "other-visit");
    expect(readTripDocument(document).expenses[financeIds.manualDate]).toMatchObject({
      itemId: null,
      date: "2027-01-04",
      category: "lodging",
    });
  });

  it("clears a followed date on explicit detachment and stales its conversion", () => {
    const document = financialDocument();
    addTripItem(document, itemForCreate("note", "2027-01-01", { id: "visit" }));
    const linkedExpense: Expense = {
      ...expenseFor(financeIds.linked, "visit"),
      currency: "USD",
      conversion: {
        amountMinor: 900,
        rate: 0.9,
        requestedDate: "2027-01-01",
        observedDate: "2027-01-01",
        source: "frankfurter",
        stale: false,
      },
    };
    upsertExpense(document, linkedExpense);
    upsertExpense(document, {
      ...linkedExpense,
      itemId: null,
      followsItemDate: false,
    });
    expect(readTripDocument(document).expenses[financeIds.linked]).toMatchObject({
      itemId: null,
      date: null,
      followsItemDate: false,
      conversion: { stale: true },
    });
  });

  it("keeps manual and inbox-attached expenses undated until an item receives a date", () => {
    const document = financialDocument();
    addTripItem(document, itemForCreate("note", null, { id: "inbox" }));
    upsertExpense(document, { ...expenseFor(financeIds.manual), date: null });
    upsertExpense(document, expenseFor(financeIds.attached, "inbox"));
    expect(readTripDocument(document).expenses[financeIds.manual]?.date).toBeNull();
    expect(readTripDocument(document).expenses[financeIds.attached]?.date).toBeNull();

    updateTripItem(document, "inbox", { dayId: "2027-01-03" });
    expect(readTripDocument(document).expenses[financeIds.attached]?.date).toBe("2027-01-03");
    updateTripItem(document, "inbox", { dayId: null });
    expect(readTripDocument(document).expenses[financeIds.attached]?.date).toBeNull();
    expect(readTripDocument(document).expenses[financeIds.manual]?.date).toBeNull();
  });

  it("resolves concurrent attachments by the lowest expense ID and persists the loser as manual", () => {
    const source = financialDocument();
    addTripItem(source, itemForCreate("note", "2027-01-01", { id: "visit" }));
    const seed = Y.encodeStateAsUpdate(source);
    const first = new Y.Doc();
    const second = new Y.Doc();
    Y.applyUpdate(first, seed);
    Y.applyUpdate(second, seed);
    upsertExpense(first, expenseFor(financeIds.zExpense, "visit"));
    upsertExpense(second, expenseFor(financeIds.aExpense, "visit"));
    const firstUpdate = Y.encodeStateAsUpdate(first);
    const secondUpdate = Y.encodeStateAsUpdate(second);
    Y.applyUpdate(first, secondUpdate);
    Y.applyUpdate(second, firstUpdate);

    expect(readTripDocument(first).expenses[financeIds.zExpense]).toMatchObject({
      itemId: null,
      followsItemDate: false,
      date: null,
    });
    normalizeTripDocument(first);
    normalizeTripDocument(second);
    expect(
      first.getMap<Y.Map<unknown>>("expenses").get(financeIds.zExpense)?.get("itemId"),
    ).toBeNull();
    expect(readTripDocument(first).expenses[financeIds.aExpense]?.itemId).toBe("visit");
    expect(readTripDocument(second).expenses).toEqual(readTripDocument(first).expenses);
  });

  it("undoes a local field edit without reversing another editor's field on the same expense", () => {
    const source = financialDocument();
    upsertExpense(source, expenseFor(financeIds.shared));
    const seed = Y.encodeStateAsUpdate(source);
    const local = new Y.Doc();
    const remote = new Y.Doc();
    Y.applyUpdate(local, seed);
    Y.applyUpdate(remote, seed);
    const undo = createTripUndoManager(local);
    upsertExpense(local, { ...expenseFor(financeIds.shared), description: "Local description" });
    upsertExpense(remote, { ...expenseFor(financeIds.shared), category: "transport" });
    Y.applyUpdate(local, Y.encodeStateAsUpdate(remote), "upsert-expense");

    undo.undo();

    expect(readTripDocument(local).expenses[financeIds.shared]).toMatchObject({
      description: "Lunch",
      category: "transport",
    });
    expect(undo.canUndo()).toBe(false);
    undo.redo();
    expect(readTripDocument(local).expenses[financeIds.shared]).toMatchObject({
      description: "Local description",
      category: "transport",
    });
    local.destroy();
  });

  it("does not restore a removed expense after a local currency change", () => {
    const document = financialDocument();
    upsertExpense(document, expenseFor(financeIds.meal));
    const history = createTripUndoManager(document);
    removeExpense(document, financeIds.meal);
    expect(history.canUndo()).toBe(true);
    setTripCurrency(document, "USD");
    history.undo();
    const saved = readTripDocument(document);
    expect(saved.currency).toBe("USD");
    expect(saved.expenses).toEqual({});
    expect(history.canUndo()).toBe(false);
    document.destroy();
  });

  it("discards undo and redo when another editor changes the trip currency", () => {
    const local = financialDocument();
    const history = createTripUndoManager(local);
    upsertFriend(local, friendFor(financeIds.bob, "Robert"));
    history.stopCapturing();
    upsertExpense(local, expenseFor(financeIds.meal));
    history.undo();
    expect(history.canUndo()).toBe(true);
    expect(history.canRedo()).toBe(true);

    const remote = new Y.Doc();
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(local));
    setTripCurrency(remote, "USD");
    Y.applyUpdate(local, Y.encodeStateAsUpdate(remote));
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
    history.redo();
    expect(readTripDocument(local).expenses).toEqual({});
    upsertFriend(local, friendFor(financeIds.bob, "Bob"));
    history.undo();
    expect(readTripDocument(local).friends[financeIds.bob]?.name).toBe("Robert");
    local.destroy();
  });

  it("shares a typed snapshot until a local or remote transaction changes the trip", () => {
    const local = financialDocument();
    const store = createTripSnapshotStore(local);
    const before = store.getSnapshot();
    expect(store.getSnapshot()).toBe(before);
    const remote = new Y.Doc();
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(local));
    upsertExpense(remote, expenseFor(financeIds.meal));
    let observed = before;
    const unsubscribe = store.subscribe(() => {
      observed = store.getSnapshot();
    });
    const update = Y.encodeStateAsUpdate(remote);
    Y.applyUpdate(local, update);
    expect(observed.expenses[financeIds.meal]?.description).toBe("Lunch");
    expect(before.expenses).toEqual({});
    const projected = observed;
    Y.applyUpdate(local, update);
    expect(store.getSnapshot()).toBe(projected);
    unsubscribe();
    removeExpense(local, financeIds.meal);
    expect(store.getSnapshot().expenses).toEqual({});
    expect(observed.expenses[financeIds.meal]?.description).toBe("Lunch");
    store.destroy();
  });

  it("rejects invalid settlements and requires an empty ledger to change currency", () => {
    const document = financialDocument();
    const settlement: Settlement = {
      id: financeIds.payment,
      fromId: financeIds.bob,
      toId: financeIds.alice,
      amountMinor: 300,
      currency: "EUR",
      conversion: {
        amountMinor: 300,
        rate: 1,
        requestedDate: null,
        observedDate: "2027-01-02",
        source: "identity",
        stale: false,
      },
      note: "",
      paidAt: "2027-01-02T12:00:00Z",
    };
    expect(() => upsertSettlement(document, { ...settlement, toId: financeIds.bob })).toThrow();
    expect(() => upsertSettlement(document, { ...settlement, amountMinor: -1 })).toThrow();
    upsertSettlement(document, settlement);
    expect(readTripDocument(document).settlements[financeIds.payment]?.amountMinor).toBe(300);
    expect(() => setTripCurrency(document, "USD")).toThrow("Rebase");
    removeSettlement(document, settlement.id);
    upsertExpense(document, expenseFor(financeIds.meal));
    removeExpense(document, financeIds.meal);
    setTripCurrency(document, "USD");
    expect(readTripDocument(document).currency).toBe("USD");
  });
});
