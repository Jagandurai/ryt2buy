"use client";
import { useEffect } from "react";

/**
 * Adds a red * to the label of every required field, site-wide (storefront and admin).
 * A field counts as required when it has the `required` attribute or `data-req`.
 */
const SEL = "input[required],select[required],textarea[required],[data-req]";

function mark(label: HTMLElement) {
  if (label.querySelector(":scope > .req-star") || label.dataset.starred) return;
  if (!label.querySelector(SEL)) return;
  const text = Array.from(label.childNodes).find((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
  if (!text || /\*\s*$/.test(text.textContent!.trim())) return;
  const star = document.createElement("span");
  star.className = "req-star";
  star.setAttribute("aria-hidden", "true");
  star.textContent = " *";
  text.parentNode!.insertBefore(star, text.nextSibling);
  label.dataset.starred = "1";
}
const scan = (root: ParentNode) => root.querySelectorAll<HTMLElement>("label,.sf-lab,.ct-f,.rq").forEach(mark);

export function RequiredMarks() {
  useEffect(() => {
    scan(document);
    const mo = new MutationObserver((list) => {
      for (const m of list) m.addedNodes.forEach((n) => { if (n instanceof HTMLElement) { scan(n); const l = n.closest("label,.sf-lab,.ct-f,.rq"); if (l) mark(l as HTMLElement); } });
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);
  return null;
}
