import {
  addTripItem,
  applyAlternativeChange,
  moveTripItem,
  readTripDocument,
  removeTripItem,
  setTripOrder,
  updateTripItem,
} from "../collaboration/document";
import { optionOwners } from "../trip/alternatives";
import { type TripItem, tripItemSchema } from "../trip/model";
import { ExternalError } from "./contract";
import { idempotentRecord } from "./idempotency.server";
import { apply, type LiveActions } from "./live-actions.server";
import { alternativesRecord, alternativesResult, itemResult } from "./results.server";
import {
  assertItem,
  assertItemSchedule,
  assertItemTimes,
  assertOrder,
  assertVersion,
  canonical,
  displayedOptions,
  itinerary,
  orderVersion,
} from "./state.server";

export const itineraryActions = {
  "alternatives.update"(p, { connection }) {
    return apply(connection, (doc, saved) => {
      assertVersion(alternativesRecord(saved), p.expected);
      applyAlternativeChange(doc, p.change);
      return alternativesResult(readTripDocument(doc));
    });
  },

  "item.create"(p, { connection, tripId }) {
    return idempotentRecord(
      "item.create",
      tripId,
      p.idempotencyKey,
      p,
      p.item.id,
      connection,
      async () => (doc, saved) => {
        if (saved.order.length >= 500)
          throw new ExternalError("INVALID_PARAMS", "The trip already has 500 items");
        const selection = displayedOptions(saved, p.displayed, p.optionId);
        const record = tripItemSchema.parse({ ...p.item, timeChoice: p.timeChoice ?? null });
        if (p.optionId && !record.dayId)
          throw new ExternalError("INVALID_PARAMS", "An option item needs a day");
        assertItemSchedule(record, saved);
        addTripItem(doc, record, undefined, selection, p.optionId);
        return itemResult(itinerary(readTripDocument(doc), selection), record.id, true);
      },
    );
  },

  "item.update"(p, { connection }) {
    return apply(connection, (doc, saved) => {
      const route = itinerary(saved, p.displayed);
      const current = assertItem(route, p.id, p.expected);
      const changedTime =
        (p.patch.startTime !== undefined && p.patch.startTime !== current.startTime) ||
        (p.patch.lodging !== undefined &&
          canonical(p.patch.lodging) !== canonical(current.lodging));
      const choice = p.timeChoice ?? (changedTime ? null : (current.timeChoice ?? null));
      const next = tripItemSchema.parse({ ...current, ...p.patch, timeChoice: choice });
      if (changedTime || p.timeChoice) assertItemTimes(next, saved.timeZone);
      updateTripItem(
        doc,
        p.id,
        { ...(p.patch as Partial<TripItem>), timeChoice: choice },
        route.selection,
      );
      return itemResult(itinerary(readTripDocument(doc), route.selection), p.id);
    });
  },

  "item.move"(p, { connection }) {
    return apply(connection, (doc, saved) => {
      const route = itinerary(saved, p.displayed);
      const current = assertItem(route, p.id, p.expected);
      assertOrder(route, p.orderExpected);
      const remaining = route.snapshot.order.filter((id) => id !== p.id);
      if (p.beforeId && !remaining.includes(p.beforeId)) {
        throw new ExternalError("INVALID_PARAMS", "Item position is not in the displayed order");
      }
      if (p.dayId === null && optionOwners(saved.choices ?? [], p.id).length > 1) {
        throw new ExternalError(
          "INVALID_PARAMS",
          "This item is linked to more than one option. Use alternatives.update with remove to unlink a placement",
        );
      }
      const changedTime = p.dayId !== current.dayId || p.startTime !== current.startTime;
      const choice = p.timeChoice ?? (changedTime ? null : (current.timeChoice ?? null));
      const next = tripItemSchema.parse({
        ...current,
        dayId: p.dayId,
        startTime: p.startTime,
        timeChoice: choice,
      });
      if (changedTime || p.timeChoice) assertItemSchedule(next, saved);
      remaining.splice(p.beforeId ? remaining.indexOf(p.beforeId) : remaining.length, 0, p.id);
      moveTripItem(doc, p.id, p.dayId, p.startTime, remaining, undefined, choice, route.selection);
      return itemResult(itinerary(readTripDocument(doc), route.selection), p.id, true);
    });
  },

  "item.reorder"(p, { connection }) {
    return apply(connection, (doc, saved) => {
      const route = itinerary(saved, p.displayed);
      assertOrder(route, p.expected);
      const savedIds = new Set(route.snapshot.order);
      if (
        p.order.length !== savedIds.size ||
        new Set(p.order).size !== p.order.length ||
        p.order.some((id) => !savedIds.has(id))
      ) {
        throw new ExternalError(
          "INVALID_PARAMS",
          "Order must contain every displayed item exactly once",
        );
      }
      setTripOrder(doc, p.order, route.selection);
      const { snapshot, owners } = itinerary(readTripDocument(doc), route.selection);
      return { order: snapshot.order, version: orderVersion(snapshot.order, owners) };
    });
  },

  "item.remove"(p, { connection }) {
    return apply(connection, (doc, saved) => {
      const route = itinerary(saved, p.displayed);
      assertItem(route, p.id, p.expected);
      removeTripItem(doc, p.id);
      const { snapshot, owners } = itinerary(readTripDocument(doc), route.selection);
      return { removed: true as const, orderVersion: orderVersion(snapshot.order, owners) };
    });
  },
} satisfies Partial<LiveActions>;
