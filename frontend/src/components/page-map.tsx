"use client";

import { useEffect, useRef } from "react";
import { BrandMark } from "./brand";
import styles from "./page-map.module.css";

const parts = [["top", "Drawer"], ["privacy", "Two reports"], ["why", "Questions"], ["free-pin", "Free pin"]] as const;

/** The home page as a drawer of four compartments. The beetle walks to the part on screen. */
export function PageMap({ inline = false }: { inline?: boolean }) {
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (inline) return;
    let frame = 0;
    function place() {
      frame = 0;
      const line = innerHeight * .45;
      const boxes = parts.map(([id]) => document.getElementById(id)?.getBoundingClientRect());
      // The sections follow each other, so the last one above the line is also their number.
      const index = Math.max(0, boxes.filter(box => box && box.top <= line).length - 1), box = boxes[index];
      if (!box) return;
      const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
      const inside = box.height ? Math.min(1, Math.max(0, (line - box.top) / box.height)) : 0;
      const spot = atEnd ? parts.length : index + inside;
      nav.current?.style.setProperty("--spot", String(spot / parts.length));
      nav.current?.querySelectorAll("a").forEach((link, i) => {
        if (i === Math.min(parts.length - 1, atEnd ? parts.length : index)) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
    }
    const request = () => { frame ||= requestAnimationFrame(place); };
    place();
    addEventListener("scroll", request, { passive: true });
    addEventListener("resize", request);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("scroll", request);
      removeEventListener("resize", request);
    };
  }, [inline]);
  return <nav ref={nav} aria-label="On this page" className={inline ? styles.inline : styles.map}>
    {parts.map(([id, label]) => <a key={id} href={"#" + id}>{label}</a>)}
    {!inline && <span className={styles.walker} aria-hidden="true"><BrandMark size={16} small/></span>}
  </nav>;
}
