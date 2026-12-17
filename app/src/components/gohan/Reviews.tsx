import type { RestaurantDetail } from "~/features/gohan/model";
import { useTripText, useUiLanguage } from "~/features/trip/language";
import styles from "./Panel.module.css";
import { VerdictBadge } from "./Verdict";

export function Reviews({ restaurant }: { restaurant: RestaurantDetail }) {
  const text = useTripText();
  const language = useUiLanguage();
  if (!restaurant.reviews.length) {
    return (
      <div className={styles.sectionHeading}>
        <span className={styles.muted}>{text("gohanNoReviews")}</span>
      </div>
    );
  }
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium" });
  return (
    <div className={styles.posts}>
      <div className={styles.sectionHeading}>
        <strong>{text("gohanReviewCount", { count: restaurant.reviewCount })}</strong>
      </div>
      {restaurant.reviews.map((review) => (
        <article key={review.id} className={styles.stack}>
          <header className={styles.row}>
            <strong dir="auto">{review.author}</strong>
            {review.verdict ? <VerdictBadge verdict={review.verdict} /> : null}
            {review.mine ? (
              <a href={restaurant.url} target="_blank" rel="noreferrer">
                {text("gohanManageReview")}
              </a>
            ) : null}
            <span className={styles.muted}>{date.format(review.createdAt * 1000)}</span>
          </header>
          {review.body ? (
            <p dir="auto" className={styles.body}>
              {review.body}
            </p>
          ) : null}
          {review.photos.length > 0 ? (
            <div className={styles.photos}>
              {review.photos.map((url, index) => (
                <a key={url} href={url} target="_blank" rel="noreferrer">
                  <img
                    src={url}
                    loading="lazy"
                    alt={text("gohanReviewPhoto", { number: index + 1, name: review.author })}
                  />
                </a>
              ))}
            </div>
          ) : null}
        </article>
      ))}
    </div>
  );
}
