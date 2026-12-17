import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { noChoices, useAlternatives } from "~/components/alternatives/useAlternatives";
import { readTripDocument } from "~/features/collaboration/document";
import { useTripDocument } from "~/features/collaboration/use-trip-document";
import { googleLibraryLanguage } from "~/features/google/google";
import { useTripTitle } from "~/features/google/use-trip-title";
import { projectTrip } from "~/features/trip/alternatives";
import { preferredUiLanguage } from "~/features/trip/browser-language";
import { createTripText, useUiLanguage } from "~/features/trip/language";
import { effectiveTripLanguage } from "~/features/trip/model";

export function usePlannerSession(tripId: string, signedIn: boolean) {
  const {
    document,
    snapshot: canonicalSnapshot,
    syncState,
    hasSynced,
    collaborators,
    setPresenceIdentity,
    undo: undoEdit,
    redo: redoEdit,
    canUndo,
    canRedo,
  } = useTripDocument(tripId, signedIn);
  const choices = canonicalSnapshot.choices ?? noChoices;
  const alternatives = useAlternatives(choices);
  const { displayed, local } = alternatives;
  const { snapshot, owners } = useMemo(() => {
    const owners = new Map<string, string>();
    return { snapshot: projectTrip(canonicalSnapshot, displayed, owners), owners };
  }, [canonicalSnapshot, displayed]);
  const readDisplayed = () => projectTrip(readTripDocument(document), displayed);
  const undo = useCallback(() => {
    undoEdit();
    local(readTripDocument(document).choices ?? noChoices);
  }, [document, local, undoEdit]);
  const redo = useCallback(() => {
    redoEdit();
    local(readTripDocument(document).choices ?? noChoices);
  }, [document, local, redoEdit]);
  const [opened, setOpened] = useState(false);
  const paused = signedIn && !hasSynced;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  useEffect(() => {
    if (hasSynced) setOpened(true);
  }, [hasSynced]);
  const [uiLanguage, setUiLanguage] = useState(useUiLanguage());
  const tripLanguage = effectiveTripLanguage(uiLanguage, snapshot.tripLanguage);
  const title = useTripTitle(snapshot.title, snapshot.destination.placeId, tripLanguage);

  useEffect(() => {
    setUiLanguage(preferredUiLanguage(signedIn));
  }, [signedIn]);

  useEffect(() => {
    window.document.title = `${title} - PaceNotes`;
  }, [title]);

  useEffect(() => {
    const loadedLanguage = googleLibraryLanguage();
    if (loadedLanguage && loadedLanguage !== tripLanguage && syncState === "synced") {
      location.reload();
    }
  }, [syncState, tripLanguage]);

  useEffect(() => {
    if (!snapshot.id) return;
    const recent = readRecentTrips().filter((trip) => trip.id !== snapshot.id);
    recent.unshift({
      id: snapshot.id,
      title: snapshot.title,
      destinationPlaceId: snapshot.destination.placeId,
      href: location.href,
      openedAt: new Date().toISOString(),
    });
    localStorage.setItem("pacenotes-recent-trips", JSON.stringify(recent.slice(0, 12)));
  }, [snapshot.id, snapshot.title, snapshot.destination.placeId]);

  useEffect(() => {
    if (paused) return;
    const handleKey = (event: KeyboardEvent) => {
      if (
        (!event.ctrlKey && !event.metaKey) ||
        event.altKey ||
        event.isComposing ||
        event.defaultPrevented
      )
        return;
      if (
        event
          .composedPath()
          .some(
            (target) =>
              target instanceof HTMLElement &&
              (target.isContentEditable ||
                target.matches(
                  "input, textarea, select, [role=textbox], [role=combobox], gmp-place-autocomplete",
                )),
          )
      )
        return;
      const key = event.key.toLowerCase();
      const isUndo = key === "z" && !event.shiftKey;
      const isRedo = key === "y" || (key === "z" && event.shiftKey);
      if (!isUndo && !isRedo) return;
      event.preventDefault();
      if (isUndo && canUndo) undo();
      if (isRedo && canRedo) redo();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [undo, redo, canUndo, canRedo, paused]);

  return {
    trip: {
      document,
      canonicalSnapshot,
      snapshot,
      owners,
      choices,
      displayed,
      readDisplayed,
      paused,
      pausedRef,
      tripLanguage,
      text: createTripText(uiLanguage),
    },
    alternatives,
    history: { undo, redo, canUndo, canRedo, syncState },
    presence: { tripId, hasSynced, opened, collaborators, setPresenceIdentity },
    settings: { tripId, signedIn, title, uiLanguage, setUiLanguage },
  };
}

export type PlannerSession = ReturnType<typeof usePlannerSession>;
export type PlannerTrip = PlannerSession["trip"];

function readRecentTrips(): Array<{
  id: string;
  title: string;
  destinationPlaceId?: string;
  href: string;
  openedAt: string;
}> {
  try {
    return JSON.parse(localStorage.getItem("pacenotes-recent-trips") ?? "[]");
  } catch {
    return [];
  }
}
