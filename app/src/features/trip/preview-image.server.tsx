import { execFile } from "node:child_process";
import calendarIcon from "@iconify-icons/lucide/calendar";
import { renderToStaticMarkup } from "react-dom/server";
import logo from "../../../public/logo.svg?raw";
import artwork from "../../../public/opengraph.svg?raw";
import { blue540, slate600, slate625, slate855 } from "../../styles/palette";
import { type MapPlan, previewMapSize } from "../google/preview-plan.server";
import type { TripPreview } from "./preview.server";

function svgImage(svg: string) {
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

const wordmark = svgImage(logo);
const calendar = svgImage(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" color="${blue540}">${calendarIcon.body}</svg>`,
);
const splitAt = 1200 - previewMapSize.width;
const margin = 52;
const textWidth = splitAt - margin * 2;

// Approximate advances in em for Inter Display and full-width CJK type.
function units(char: string) {
  if (/\s|[ilI.,:;'!|]/.test(char)) return 0.3;
  if (/[frt()]/.test(char)) return 0.42;
  if (/[a-z0-9]/.test(char) && char !== "m" && char !== "w") return 0.59;
  if (/[A-Z&]/.test(char) && char !== "W" && char !== "M") return 0.73;
  return 1;
}

function width(value: string) {
  let total = 0;
  for (const char of value) total += units(char);
  return total;
}

function truncate(value: string, limit: number) {
  if (width(value) <= limit) return value;
  let end = 0;
  let used = 1;
  for (const char of value) {
    used += units(char);
    if (used > limit) break;
    end += char.length;
  }
  return `${value.slice(0, end).trimEnd()}…`;
}

function titleLayout(
  title: string,
  language: string,
  column: number,
  maxSize: number,
  maxLines: number,
) {
  const capacity = column / 32;
  let rest = truncate(title, capacity * maxLines);
  const count = Math.min(maxLines, Math.ceil((width(rest) * (maxSize - 6)) / column));
  if (count <= 1)
    return { lines: [rest], size: Math.min(maxSize, Math.floor(column / width(rest))) };

  // Prefer a word boundary near the average line width. Keep punctuation with the preceding word.
  const words = new Intl.Segmenter(language, { granularity: "word" });
  const lines: string[] = [];
  for (let left = count; left > 1; left--) {
    const target = width(rest) / left;
    let used = 0;
    let end = 0;
    let best = target / 2;
    for (const { index, segment, isWordLike } of words.segment(rest)) {
      if (used > capacity || used > target + best + 1) break;
      if (index && isWordLike) {
        const pause = /[:：,，、]\s*$/.test(rest.slice(0, index));
        const distance = Math.abs(used - target) - (pause ? 1 : 0);
        if (distance < best) {
          best = distance;
          end = index;
        }
      }
      used += width(segment);
    }
    if (!end) {
      used = 0;
      for (const char of rest) {
        end += char.length;
        used += units(char);
        if (used >= target) break;
      }
    }
    lines.push(rest.slice(0, end).trimEnd());
    rest = rest.slice(end).trimStart();
  }
  lines.push(truncate(rest, capacity));
  const size = Math.min(maxSize, Math.floor(column / Math.max(...lines.map(width))));
  return { lines, size };
}

function script(language: string) {
  return language === "ja" ? "JP" : language === "zh-TW" ? "TC" : "SC";
}

function Title({ title, language, split }: { title: string; language: string; split: boolean }) {
  const column = split ? textWidth : 1040;
  const { lines, size } = titleLayout(title, language, column, split ? 51 : 72, split ? 4 : 2);
  const spacing = size * 1.25;
  const baseline = (split ? 302 : 300) + size * 0.35 - (spacing * (lines.length - 1)) / 2;
  return (
    <g
      fontFamily={`Inter Display, Inter, Noto Sans CJK ${script(language)}, sans-serif`}
      fontWeight="700"
      fontSize={size}
      letterSpacing={size * -0.012}
      fill={slate855}
    >
      {lines.map((line, index) => {
        const y = baseline + spacing * index;
        return (
          <text key={y} x={split ? margin : 600} y={y}>
            {line}
          </text>
        );
      })}
    </g>
  );
}

export function renderTripImage({ language, period, duration, title, summary }: TripPreview) {
  const date = [period, duration].filter(Boolean).join("   ·   ");
  return render(
    <g
      xmlnsXlink="http://www.w3.org/1999/xlink"
      fontFamily={`Inter, Noto Sans CJK ${script(language)}, sans-serif`}
      textAnchor="middle"
      fill={slate600}
    >
      <image x="470" y="72" width="260" height="74" xlinkHref={wordmark} />
      <Title title={title} language={language} split={false} />
      <text x="600" y="454" fontSize={Math.min(32, Math.floor(1040 / width(date)))}>
        {date}
      </text>
      {summary ? (
        <text x="600" y="525" fontSize="24">
          {truncate(summary, 42)}
        </text>
      ) : null}
    </g>,
  );
}

export function renderMapImage({ title, language, date }: MapPlan, png: Buffer) {
  return render(
    <g xmlnsXlink="http://www.w3.org/1999/xlink">
      <image x="42" y="43" width="218" height="62" xlinkHref={wordmark} />
      <Title title={title} language={language} split />
      <g transform={`translate(${margin} 534)`}>
        <image xlinkHref={calendar} width="24" height="24" />
        <text
          x="39"
          y="21"
          fontFamily={`Inter, Noto Sans CJK ${script(language)}, sans-serif`}
          fontSize={Math.min(25, Math.floor((textWidth - 39) / width(date)))}
          fontWeight="500"
          fill={slate625}
        >
          {date}
        </text>
      </g>
      <image
        x={splitAt}
        y="0"
        width={previewMapSize.width}
        height={previewMapSize.height}
        xlinkHref={`data:image/png;base64,${png.toString("base64")}`}
      />
    </g>,
  );
}

function render(content: React.ReactElement): Promise<Buffer> {
  const svg = artwork.replace(/<image href="logo\.svg"[^>]*\/>/, () =>
    renderToStaticMarkup(content),
  );
  return new Promise((resolve, reject) => {
    const child = execFile(
      "rsvg-convert",
      [],
      { encoding: "buffer", timeout: 10000, maxBuffer: 999999 },
      (error, png) => {
        if (error) reject(new Error("Trip image rendering failed"));
        else resolve(png);
      },
    );
    child.stdin?.on("error", reject);
    child.stdin?.end(svg);
  });
}
