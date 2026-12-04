import React, { cloneElement, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../lib/utils';

export function Dropdown({ trigger, children, align = 'right', className, panelClassName, floating = false }: {
  trigger: React.ReactElement<{ 'aria-expanded'?: boolean; onClick?: React.MouseEventHandler }>;
  children: React.ReactNode;
  align?: 'left' | 'right';
  className?: string;
  panelClassName?: string;
  floating?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [portal, setPortal] = useState<Element | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !floating || !anchor.current || !panel.current) return;
    const triggerRect = anchor.current.getBoundingClientRect();
    const menu = panel.current.getBoundingClientRect();
    const left = align === 'right' ? triggerRect.right - menu.width : triggerRect.left;
    const top = triggerRect.bottom + 8 + menu.height > window.innerHeight ? triggerRect.top - menu.height - 8 : triggerRect.bottom + 8;
    panel.current.style.left = `${Math.max(8, Math.min(left, window.innerWidth - menu.width - 8))}px`;
    panel.current.style.top = `${Math.max(8, top)}px`;
    panel.current.querySelector('button')?.focus({ preventScroll: true });
  }, [align, floating, open]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!anchor.current?.contains(target) && !panel.current?.contains(target)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      anchor.current?.querySelector('button')?.focus();
    };
    const close = () => setOpen(false);
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    if (floating) {
      window.addEventListener('scroll', close, true);
      window.addEventListener('resize', close);
    }
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [floating, open]);

  const content = open && (
    <div ref={panel} className={cn(
      'z-50 min-w-[200px] rounded-lg border bg-popover p-1.5 shadow-lift animate-fade-in',
      floating ? 'fixed' : cn('absolute mt-2', align === 'right' ? 'right-0' : 'left-0'),
      panelClassName,
    )} onClick={() => setOpen(false)}>
      {children}
    </div>
  );
  return (
    <div ref={anchor} className={cn('relative inline-block', className)}>
      {cloneElement(trigger, {
        'aria-expanded': open,
        onClick: (e) => {
          trigger.props.onClick?.(e);
          if (e.defaultPrevented) return;
          if (floating) setPortal(anchor.current?.closest('.workspace') ?? document.body);
          setOpen((value) => !value);
        },
      })}
      {portal ? createPortal(content, portal) : content}
    </div>
  );
}

export function DropdownItem({ icon, label, desc, danger, onClick }: {
  icon?: React.ReactNode; label: string; desc?: string; danger?: boolean; onClick?: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors',
        danger ? 'text-destructive hover:bg-destructive/10' : 'hover:bg-accent',
      )}
    >
      {icon && <span className="text-muted-foreground">{icon}</span>}
      <span>
        <span className="block font-medium">{label}</span>
        {desc && <span className="block text-xs text-muted-foreground">{desc}</span>}
      </span>
    </button>
  );
}

export function DropdownSeparator() {
  return <div className="my-1.5 h-px bg-border" />;
}

export function DropdownLabel({ children }: { children: React.ReactNode }) {
  return <div className="px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{children}</div>;
}
