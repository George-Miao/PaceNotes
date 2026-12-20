import type { Meta } from "@storybook/react-vite";
import { type CSSProperties, useState } from "react";
import { useAmountVisibility } from "~/features/expense/visibility";
import * as fixedShades from "~/styles/palette";
import palette from "~/styles/palette.css?raw";
import source from "~/styles/tokens.css?raw";
import styles from "./Tokens.module.css";

export default {
  title: "Design Token/Reference",
  parameters: { controls: { disable: true } },
} satisfies Meta;

// The declarations and adjacent usage comments belong to the production stylesheet.
const groups = source.split(/\/\* ([A-Z][a-z ]+) \*\//);
function tokens(group: string) {
  const declarations = groups[groups.indexOf(group) + 1]?.split("}")[0] ?? "";
  const entries = Array.from(
    declarations.matchAll(/(--[\w-]+):\s*([^;]+);\s*\/\*\s*([^*]+?)\s*\*\//g),
    ([, name, value, usage]) => ({
      name: name ?? "",
      value: value?.replace(/\s+/g, " "),
      usage,
    }),
  );
  if (!entries.length || entries.length !== declarations.match(/--[\w-]+:/g)?.length)
    throw new Error(`Missing token guidance: ${group}`);
  return entries;
}

function Example({ name }: { name: string }) {
  const { visible } = useAmountVisibility();
  const [moved, move] = useState(false);
  const value = `var(${name})`;
  if (name.startsWith("--finance-")) {
    const hidden = !visible || name.endsWith("-hidden");
    if (
      visible &&
      ["--finance-track", "--finance-comparison", "--finance-bar-height"].includes(name)
    ) {
      return (
        <span className={styles.bar}>
          <span />
        </span>
      );
    }
    const amount = name.endsWith("-settled")
      ? "$0.00"
      : name.endsWith("-debit")
        ? "-$84.52"
        : "+$84.52";
    const style: CSSProperties = name.endsWith("-size")
      ? { fontSize: value }
      : name.endsWith("-numerals")
        ? { fontVariantNumeric: value }
        : { color: value };
    return (
      <strong data-amount={hidden ? "hidden" : "visible"} style={hidden ? undefined : style}>
        {hidden ? "••••" : amount}
      </strong>
    );
  }
  if (name.startsWith("--motion-")) {
    const transition: CSSProperties = name.startsWith("--motion-duration")
      ? { transitionDuration: value }
      : name.startsWith("--motion-ease")
        ? { transitionTimingFunction: value }
        : { transition: `transform ${value}` };
    return (
      <button
        type="button"
        aria-label={`Play ${name}`}
        className={styles.track}
        onClick={() => move(!moved)}
      >
        <span style={{ ...transition, transform: moved ? "translateX(300%)" : "none" }} />
      </button>
    );
  }
  if (name.startsWith("--font-")) {
    const style: CSSProperties = name.includes("weight")
      ? { fontWeight: value }
      : name.includes("leading")
        ? { lineHeight: value }
        : name.includes("tracking")
          ? { letterSpacing: value }
          : name.endsWith("family")
            ? { fontFamily: value }
            : { fontSize: value };
    return (
      <span style={style}>
        {name.includes("leading") ? (
          <>
            Tokyo
            <br />
            Kyoto
          </>
        ) : (
          "Aa"
        )}
      </span>
    );
  }
  if (name.startsWith("--space-"))
    return (
      <span className={styles.gap} style={{ gap: value }}>
        <span />
        <span />
      </span>
    );
  if (name.startsWith("--size-"))
    return <span className={styles.measure} style={{ width: value }} />;
  if (name.startsWith("--opacity-"))
    return (
      <span
        className={styles.swatch}
        style={{ background: "var(--color-action)", opacity: value }}
      />
    );
  if (name === "--elevation-caption") return <span style={{ textShadow: value }}>Kyoto</span>;
  const style: CSSProperties = name.startsWith("--radius-")
    ? { borderRadius: value, background: "var(--color-action)" }
    : name.startsWith("--elevation-")
      ? { boxShadow: value }
      : name.startsWith("--border-width")
        ? { borderWidth: value, borderColor: "var(--color-text)" }
        : name.startsWith("--border-")
          ? { border: value }
          : { background: value };
  if (name.endsWith("-rating")) style.color = "var(--color-rating-good)";
  return <span className={styles.swatch} style={style} />;
}

function gallery(group: string, guidance: string) {
  const entries = tokens(group);
  return (
    <main className={styles.gallery}>
      <span className="eyebrow">PaceNotes / Design Token</span>
      <h1>{group}</h1>
      <p>{guidance}</p>
      <ul>
        {entries.map(({ name, value, usage }) => (
          <li key={name}>
            <div className={styles.example}>
              <Example name={name} />
            </div>
            <div>
              <code>{name}</code>
              <samp>{value}</samp>
            </div>
            <span>{usage}</span>
          </li>
        ))}
      </ul>
    </main>
  );
}

const primitives = new Map<string, { name: string; hex: string; color: string }>();
for (const [, name, family, step, value] of palette.matchAll(
  /(--palette-([a-z]+)-(\d+)):\s*([^;]+);/g,
)) {
  if (name && family && step && value)
    primitives.set(family + step, { name, hex: value, color: `var(${name})` });
}
for (const [name, hex] of Object.entries(fixedShades)) {
  const css = primitives.get(name);
  if (css) css.hex = hex;
  else primitives.set(name, { name, hex, color: hex });
}
const shades = Map.groupBy(primitives, ([key]) => key.replace(/\d+$/, ""));
const order = new Intl.Collator("en", { numeric: true });
for (const scale of shades.values()) scale.sort(([a], [b]) => order.compare(a, b));

export const Color = {
  render: () => (
    <main className={styles.gallery}>
      <span className="eyebrow">PaceNotes / Design Token</span>
      <h1>Color</h1>
      <p>
        Shades run from light to dark and stay fixed across themes. Use semantic tokens in UI
        components. The shorter names are hex exports for data and images that cannot use CSS.
      </p>
      {Array.from(shades, ([family, scale]) => (
        <section key={family} className={styles.scale}>
          <h2>{family}</h2>
          <ul>
            {scale.map(([, { name, color, hex }]) => (
              <li key={name}>
                <span aria-hidden="true" style={{ backgroundColor: color }} />
                <code>{name}</code>
                <samp>{hex}</samp>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  ),
};

export const Surfaces = {
  render: () =>
    gallery(
      "Surfaces",
      "Stack neutral surfaces from canvas to raised. Use the scrim only behind a blocking interaction.",
    ),
};
export const Typography = {
  render: () =>
    gallery(
      "Typography",
      "Use rem for the app scale and relative units only within zoomable calendar tracks.",
    ),
};
export const Spacing = {
  render: () =>
    gallery(
      "Spacing",
      "The gap between the markers is the actual spacing. Use smaller gaps within a group and larger gaps between groups.",
    ),
};
export const Sizing = {
  render: () =>
    gallery(
      "Sizing",
      "Size the action target independently of its glyph. Long measures are clipped to the sample width.",
    ),
};
export const Borders = {
  render: () =>
    gallery(
      "Borders",
      "Prefer composite borders on fields and cards. Never remove the focus outline without a visible replacement.",
    ),
};
export const Radius = {
  render: () =>
    gallery(
      "Radius",
      "Keep dense UI crisp. Reserve fully rounded shapes for markers, avatars and badges.",
    ),
};
export const Elevation = {
  render: () =>
    gallery(
      "Elevation",
      "Use a shadow when content floats above another surface, not as a substitute for contrast.",
    ),
};
export const Motion = {
  render: () =>
    gallery(
      "Motion",
      "Press a track to replay the transition. Reduced motion uses zero durations and static loading indicators.",
    ),
};
export const Opacity = {
  render: () =>
    gallery(
      "Opacity",
      "Fade unavailable actions and temporary markers. Keep form values and the item being dragged fully opaque.",
    ),
};
export const FinancialData = {
  render: () =>
    gallery(
      "Financial data",
      "Pair color with signed amounts and align digits. Try the amount visibility control to mask values.",
    ),
};
