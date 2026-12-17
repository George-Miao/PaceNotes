import { Skeleton } from "~/components/ui/Skeleton";
import { useTripText } from "~/features/trip/language";
import loading from "./Loading.module.css";
import styles from "./Panel.module.css";

export function PanelSkeleton({ listing }: { listing: boolean }) {
  return (
    <div className={styles.panel}>
      {listing ? (
        <ListingSkeleton />
      ) : (
        <>
          <div className={styles.summary}>
            <Skeleton className={loading.name} />
            <Skeleton className={loading.action} />
            <Skeleton className={loading.action} />
            <div className={styles.metadata}>
              <Skeleton className={loading.short} />
              <Skeleton className={loading.short} />
            </div>
          </div>
          <div className={styles.sectionHeading}>
            <Skeleton className={loading.short} />
          </div>
          <Skeleton className={loading.control} />
          <ReviewsSkeleton />
        </>
      )}
    </div>
  );
}

export function ReviewsSkeleton() {
  const text = useTripText();
  return (
    <div className={styles.posts} role="status" aria-label={text("loadingPlaceDetails")}>
      <div className={styles.sectionHeading}>
        <Skeleton className={loading.short} />
      </div>
      {[0, 1, 2].map((row) => (
        <div key={row} className={styles.stack}>
          <div className={styles.row}>
            <Skeleton className={loading.short} />
            <Skeleton className={loading.short} />
          </div>
          <Skeleton className={loading.line} />
          <Skeleton className={loading.excerpt} />
        </div>
      ))}
    </div>
  );
}

function FieldSkeleton() {
  return (
    <div className="field">
      <Skeleton className={loading.short} />
      <Skeleton className={loading.control} />
    </div>
  );
}

export function ListingSkeleton() {
  const text = useTripText();
  return (
    <div className={styles.listing} role="status" aria-label={text("loadingPlaceDetails")}>
      <div className={styles.venue}>
        <FieldSkeleton />
        <Skeleton className={loading.excerpt} />
      </div>
      <div className={styles.fields}>
        <FieldSkeleton />
        <FieldSkeleton />
      </div>
      <div className={`${styles.row} ${styles.actions}`}>
        <Skeleton className={loading.short} />
        <Skeleton className={loading.submit} />
      </div>
    </div>
  );
}
