import { useEffect, useRef } from 'react';

export interface MenuItem {
  label: string;
  hint?: string;
  action?: () => void;
  disabled?: boolean;
}

export interface MenuState {
  /** position relative to the host element */
  x: number;
  y: number;
  title?: string;
  items: MenuItem[];
}

/** a small right-click menu; closes on any outside pointer press, Esc, wheel or blur */
export function ContextMenu({ menu, onClose }: { menu: MenuState; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: Event) => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('wheel', away, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', onClose);
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('wheel', away, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  // keep the menu inside its host
  useEffect(() => {
    const el = ref.current;
    const host = el?.offsetParent as HTMLElement | null;
    if (!el || !host) return;
    const dx = Math.min(0, host.clientWidth - (menu.x + el.offsetWidth) - 4);
    const dy = Math.min(0, host.clientHeight - (menu.y + el.offsetHeight) - 4);
    el.style.transform = `translate(${dx}px, ${dy}px)`;
  }, [menu]);

  const move = (e: React.KeyboardEvent, dir: number) => {
    const list = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    list[(i + dir + list.length) % list.length]?.focus();
    e.preventDefault();
  };

  return (
    <div
      ref={ref}
      className="ctxmenu"
      role="menu"
      style={{ left: menu.x, top: menu.y }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') move(e, 1);
        if (e.key === 'ArrowUp') move(e, -1);
      }}
    >
      {menu.title && <div className="ctx-title">{menu.title}</div>}
      {menu.items.map((it, i) => (
        <button
          key={i}
          role="menuitem"
          disabled={it.disabled || !it.action}
          onClick={() => {
            onClose();
            it.action?.();
          }}
        >
          {it.label}
          {it.hint && <span className="ctx-hint">{it.hint}</span>}
        </button>
      ))}
    </div>
  );
}
