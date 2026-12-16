import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { TripmateJoinDialog } from "~/components/tripmates/JoinDialog";
import { createTripmate } from "~/features/collaboration/document";
import type { PlannerSession, PlannerTrip } from "./usePlannerSession";

// Tripmate details stay outside the initial planner bundle.
const TripmatesDialog = lazy(async () => {
  const module = await import("~/components/expenses/TripmatesDialog");
  return { default: module.TripmatesDialog };
});
const guestIdentity = "guest";

export function usePlannerTripmates(
  { snapshot, document }: PlannerTrip,
  { tripId, hasSynced, opened, collaborators, setPresenceIdentity }: PlannerSession["presence"],
) {
  const [identityChoice, setIdentityChoice] = useState<string | null | undefined>(undefined);
  const [dialog, setDialog] = useState<"join" | "manage" | null>(null);
  const selectedFriendId =
    identityChoice && identityChoice !== guestIdentity ? identityChoice : null;
  const identityLoaded = identityChoice !== undefined;
  const selectedTripmate = selectedFriendId ? snapshot.friends[selectedFriendId] : null;
  const tripmateId = selectedTripmate?.id;
  const tripmateName = selectedTripmate?.name;
  const tripmateColor = selectedTripmate?.color;
  const tripmateArchived = selectedTripmate?.archived;
  const current = selectedTripmate && !tripmateArchived ? selectedTripmate : null;
  const needsIdentity =
    (hasSynced || opened) && identityLoaded && identityChoice !== guestIdentity && !current;
  const onlineIds = new Set(collaborators.map((person) => person.tripmateId));
  if (current) onlineIds.delete(current.id);
  const others = [...onlineIds].flatMap((id) => {
    const friend = snapshot.friends[id];
    return friend && !friend.archived ? [friend] : [];
  });

  useEffect(() => {
    if (needsIdentity) setDialog(null);
  }, [needsIdentity]);

  const selectTripmate = useCallback(
    (id: string | null) => {
      const choice = id ?? guestIdentity;
      setIdentityChoice(choice);
      localStorage.setItem(`pacenotes-tripmate:${tripId}`, choice);
    },
    [tripId],
  );

  useEffect(() => {
    setIdentityChoice(localStorage.getItem(`pacenotes-tripmate:${tripId}`));
  }, [tripId]);

  useEffect(() => {
    if (!hasSynced || !identityLoaded) return;
    if (selectedFriendId && (!tripmateId || tripmateArchived)) {
      setPresenceIdentity(null);
      localStorage.removeItem(`pacenotes-tripmate:${tripId}`);
      setIdentityChoice(null);
      return;
    }
    setPresenceIdentity(
      tripmateId && tripmateName && tripmateColor
        ? { tripmateId, name: tripmateName, color: tripmateColor }
        : null,
    );
  }, [
    hasSynced,
    identityLoaded,
    selectedFriendId,
    tripmateId,
    tripmateName,
    tripmateColor,
    tripmateArchived,
    tripId,
    setPresenceIdentity,
  ]);

  const renderManager = (onClose: () => void) => (
    <Suspense fallback={null}>
      <TripmatesDialog
        document={document}
        snapshot={snapshot}
        selectedFriendId={current?.id ?? null}
        onSelectFriend={selectTripmate}
        onClose={onClose}
      />
    </Suspense>
  );

  return {
    selectedFriendId,
    controls: {
      current,
      others,
      ready: hasSynced && identityLoaded,
      open: () => setDialog(current ? "manage" : "join"),
    },
    dialogs:
      needsIdentity || (dialog === "join" && !current) ? (
        <TripmateJoinDialog
          friends={snapshot.friends}
          renderManager={renderManager}
          onCreate={(name, color) => {
            const id = crypto.randomUUID();
            createTripmate(document, { id, name, color, archived: false });
            return id;
          }}
          onClose={(id) => {
            selectTripmate(id);
            setDialog(null);
          }}
        />
      ) : dialog === "manage" ? (
        renderManager(() => setDialog(null))
      ) : null,
  };
}

export type TripmateControls = ReturnType<typeof usePlannerTripmates>["controls"];
