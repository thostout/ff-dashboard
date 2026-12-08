// Card.tsx — the two building blocks every section of the page is made of.
//   <Card>  one flat section of the page grid: an index number ("01"), an
//           uppercase title, an optional note on the right, then content.
//           No rounded corners or shadows: the grid's 1px lines separate
//           sections (see index.css).
//   <Badge> a plain-text marker like [BYE], [OUT], [Q], set in monospace.
// Using these everywhere is what makes the page look consistent: change the
// style here (or in index.css) and every section updates together.
import type { ReactNode } from "react";

// "danger" = title in red plus a red rule on the left (something to fix).
// Leave it out for a normal section.
type Tone = "danger" | "ok";

// Props are a component's inputs, like a function's parameters.
// `?` means optional. `ReactNode` = anything React can display (text,
// elements, lists of elements...).
type CardProps = {
  index: number; // section number shown as "01", "02", ...
  title: string;
  note?: ReactNode; // small text on the right of the title, e.g. "WK 14"
  tone?: Tone;
  area: string; // which slot of the page grid this card sits in (see index.css)
  children: ReactNode; // whatever is written between <Card> and </Card>
};

export function Card({ index, title, note, tone, area, children }: CardProps) {
  // Builds e.g. "card area-fix card-danger". `filter(Boolean)` drops the
  // empty entry when there's no tone (Python: [c for c in classes if c]).
  const className = ["card", `area-${area}`, tone && `card-${tone}`].filter(Boolean).join(" ");
  return (
    // <section> = a meaningful chunk of the page (helps screen readers).
    // `style={{ gridArea: area }}` places the card in the named grid slot.
    <section className={className} style={{ gridArea: area }}>
      <header className="card-head">
        {/* padStart(2, "0") turns 1 into "01". Python: f"{index:02d}" */}
        <span className="idx">{String(index).padStart(2, "0")}</span>
        <h2>{title}</h2>
        {note && <span className="card-note">{note}</span>}
      </header>
      {children}
    </section>
  );
}

// Marker colors: red = won't play, bold ink = might not play / needs a look,
// gray = just info.
export type BadgeTone = "danger" | "warn" | "muted" | "ok";

export function Badge({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  // The brackets are real text, so they also show up when copying the page.
  return <span className={`badge badge-${tone}`}>[{children}]</span>;
}
