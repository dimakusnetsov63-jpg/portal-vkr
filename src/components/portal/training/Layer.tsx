import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { findTarget, visible, selector } from "./model";
import css from "./training.module.css";

export function Layer({
  children,
  target,
  close,
  missing,
  wide = false,
  pick,
}: {
  children: ReactNode;
  target?: string;
  close: () => void;
  missing?: () => void;
  wide?: boolean;
  pick?: (el: HTMLElement) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    card = useRef<HTMLDivElement>(null),
    ring = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const d = dialog.current!;
    if (!d) return;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    const d = dialog.current!;
    if (!d) return;
    function keyboard(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        if (!(
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement ||
          e.target instanceof HTMLSelectElement
        ))
          d.querySelector<HTMLButtonElement>(
            e.key === "ArrowRight" ? "[data-next]" : "[data-back]",
          )?.click();
      }
      e.stopPropagation();
    }
    window.addEventListener("keydown", keyboard, true);
    return () => window.removeEventListener("keydown", keyboard, true);
  }, [close]);
  useLayoutEffect(() => {
    if (!card.current) return;
    const box = card.current!,
      spot = ring.current!;
    box.focus();
    box.scrollTop = 0;
    box.style.left = box.style.top = "";
    spot.hidden = true;
    box.toggleAttribute("data-waiting", Boolean(target && missing));
    let timer = 0,
      frame = 0,
      element: HTMLElement | undefined;
    const start = performance.now();
    function position() {
      if (!element) return;
      if (!visible(element)) {
        box.removeAttribute("data-waiting");
        spot.hidden = true;
        return;
      }
      const r = element.getBoundingClientRect(),
        w = innerWidth,
        h = innerHeight;
      const left = Math.max(4, r.left),
        right = Math.min(w - 4, r.right);
      let top = Math.max(4, r.top),
        bottom = Math.min(h - 4, r.bottom);
      const bw = box.offsetWidth,
        bh = box.offsetHeight;
      let x = Math.max(8, Math.min(w - bw - 8, (left + right - bw) / 2));
      let y = bottom + 14;
      if (y + bh > h - 8) {
        if (top > bh + 22) y = top - bh - 14;
        else if (left > bw + 22 || right + bw + 22 < w) {
          x = left > bw + 22 ? left - bw - 14 : right + 14;
          y = Math.max(8, Math.min(h - bh - 8, (top + bottom - bh) / 2));
        } else if ((top + bottom) / 2 < h / 2 || bottom - top > h / 2) {
          y = h - bh - 8;
          bottom = Math.min(bottom, y - 12);
        } else {
          y = 8;
          top = Math.max(top, bh + 20);
        }
      }
      Object.assign(box.style, { left: x + "px", top: y + "px" });
      Object.assign(spot.style, {
        left: left - 3 + "px",
        top: top - 3 + "px",
        width: right - left + 6 + "px",
        height: Math.max(0, bottom - top + 6) + "px",
      });
      box.removeAttribute("data-waiting");
      spot.hidden = false;
    }
    function locate() {
      element = findTarget(target!);
      if (!element) {
        if (performance.now() - start > 4000) {
          missing?.();
          return;
        }
        timer = window.setTimeout(locate, 120);
        return;
      }
      if (!["content", "menu"].includes(target!))
        element.scrollIntoView({
          block: "center",
          inline: "nearest",
          behavior: "instant",
        });
      frame = requestAnimationFrame(position);
      timer = window.setTimeout(position, 360);
    }
    if (target) locate();
    const observer = new ResizeObserver(position);
    observer.observe(box);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [target, missing]);
  // A transparent shield intercepts pointer actions before the underlying control sees them.
  if (pick)
    return createPortal(<Shield pick={pick} close={close} />, document.body);
  return createPortal(
    <dialog
      ref={dialog}
      aria-label="Обучение"
      className={css.layer}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div ref={ring} hidden className={css.ring} />
      <div ref={card} tabIndex={-1} className={wide ? css.wide : css.card}>
        {children}
      </div>
    </dialog>,
    document.body,
  );
}
function Shield({
  pick,
  close,
}: {
  pick: (el: HTMLElement) => void;
  close: () => void;
}) {
  const shield = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    shield.current?.focus();
    function stop(e: KeyboardEvent) {
      e.stopPropagation();
      e.preventDefault();
      if (e.key === "Escape") close();
    }
    window.addEventListener("keydown", stop, true);
    return () => window.removeEventListener("keydown", stop, true);
  }, [close]);
  return (
    <div
      ref={shield}
      className={css.shield}
      tabIndex={0}
      onKeyDown={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        const node = shield.current!;
        node.style.pointerEvents = "none";
        const el = document
          .elementFromPoint(e.clientX, e.clientY)
          ?.closest<HTMLElement>(selector);
        node.style.pointerEvents = "";
        if (el && el !== node && !node.contains(el)) pick(el);
      }}
    >
      <button
        onClick={(e) => {
          e.stopPropagation();
          close();
        }}
      >
        Выберите элемент · Выйти (Esc)
      </button>
    </div>
  );
}
