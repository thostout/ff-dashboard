// Card.tsx — the two building blocks every section of the page is made of.
//   <Card>  one section: a number ("01"), an uppercase title, an optional
//           note on the right, then content. Since Step 10 each card sits on
//           its own slightly lighter "surface" with small rounded corners
//           and real space between cards, instead of the old wall of 1px
//           lines (see index.css, section 5).
//           The number comes from a CSS counter, so each tab numbers its own
//           sections 01, 02, 03 in reading order, with nothing to keep in sync.
//           `compact`: an empty state on ONE line (title + note), e.g. "Upcoming
//           byes · No bye conflicts left", so empty sections don't take up room.
//   <Badge> a short status marker like BYE, OUT, Q: monospace, on a soft fill.
// Using these everywhere is what makes the page look consistent: change the
// style here (or in index.css) and every section updates together.
import type { ReactNode } from "react";

// "danger" = red title and a red edge (something to fix). Leave it out for a
// normal section.
type Tone = "danger" | "ok";

// Props are a component's inputs, like a function's parameters.
// `?` means optional. `ReactNode` = anything React can display (text,
// elements, lists of elements...).
type CardProps = {
  title: string;
  note?: ReactNode; // small text on the right of the title, e.g. "WK 14"
  tone?: Tone;
  area: string; // which slot of the tab's grid this card sits in (see index.css)
  compact?: boolean; // one line only: title + note, no body
  children?: ReactNode; // whatever is written between <Card> and </Card>
};

export function Card({ title, note, tone, area, compact, children }: CardProps) {
  // Builds e.g. "card area-fix card-danger". `filter(Boolean)` drops the
  // empty entries (Python: [c for c in classes if c]).
  const className = ["card", `area-${area}`, tone && `card-${tone}`, compact && "card-compact"]
    .filter(Boolean)
    .join(" ");
  return (
    // <section> = a meaningful chunk of the page (helps screen readers).
    // `style={{ gridArea: area }}` places the card in the named grid slot.
    <section className={className} style={{ gridArea: area }}>
      <header className="card-head">
        {/* Empty on purpose: CSS fills in "01", "02"... (index.css, .idx::before). */}
        <span className="idx" aria-hidden="true" />
        <h2>{title}</h2>
        {note && <span className="card-note">{note}</span>}
      </header>
      {!compact && children}
    </section>
  );
}

// Marker colors: red = won't play, ink = might not play / needs a look,
// gray = just info.
export type BadgeTone = "danger" | "warn" | "muted" | "ok";

export function Badge({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}
