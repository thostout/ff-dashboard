// useDragScroll.ts — lets a mouse user click and drag a sideways-scrolling
// strip, since we hide its scrollbar. (Trackpad two-finger swipes and
// touch screens already scroll natively; this adds the mouse.)
//
// Usage:  const { ref, className, tabIndex, handlers } = useDragScroll<HTMLOListElement>();
//         <ol ref={ref} className={className} tabIndex={tabIndex} {...handlers}>
import { useEffect, useRef, useState, type MouseEvent } from "react";

export function useDragScroll<T extends HTMLElement>() {
  // useRef = a box that holds a value WITHOUT re-rendering when it changes.
  // `ref` will point at the real DOM element (the <ol> on the page).
  const ref = useRef<T>(null);
  // Where the current drag started: mouse x and the scroll position then.
  // null = not dragging.
  const start = useRef<{ x: number; scrollLeft: number } | null>(null);

  const [dragging, setDragging] = useState(false); // changes the cursor
  const [canScroll, setCanScroll] = useState(false); // is the content wider than the box?

  // Watch the element's size. Content wider than the box = scrollable, so
  // show the grab cursor; otherwise dragging would do nothing, and a grab
  // cursor would be a lie. ResizeObserver calls `check` once right away and
  // again whenever the size changes (e.g. you resize the window).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setCanScroll(el.scrollWidth > el.clientWidth);
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect(); // cleanup when the strip leaves the page
  }, []);

  function onMouseDown(e: MouseEvent<T>) {
    const el = ref.current;
    if (!el || !canScroll || e.button !== 0) return; // left button only
    e.preventDefault(); // stops the browser from starting a text selection
    start.current = { x: e.clientX, scrollLeft: el.scrollLeft };
    setDragging(true);
  }

  function onMouseMove(e: MouseEvent<T>) {
    const el = ref.current;
    if (!el || !start.current) return;
    // Drag left -> content moves left -> scroll position goes UP. So we
    // subtract how far the mouse moved from where the drag began.
    el.scrollLeft = start.current.scrollLeft - (e.clientX - start.current.x);
  }

  // Releasing the button OR leaving the strip ends the drag.
  function endDrag() {
    start.current = null;
    setDragging(false);
  }

  const className = [canScroll && "can-scroll", dragging && "dragging"].filter(Boolean).join(" ");

  return {
    ref,
    className,
    // tabIndex 0 = reachable with the Tab key, so keyboard users can scroll
    // with the arrow keys now that there's no scrollbar to grab.
    tabIndex: canScroll ? 0 : undefined,
    handlers: { onMouseDown, onMouseMove, onMouseUp: endDrag, onMouseLeave: endDrag },
  };
}
