import { cn } from '../../lib/utils';

export function Tabs<T extends string>({ tabs, value, onChange, className }: {
  tabs: { value: T; label: string; icon?: React.ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={cn('inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-muted p-1', className)}>
      {tabs.map((t) => (
        <button
          key={t.value} type="button" aria-pressed={value === t.value}
          onClick={() => onChange(t.value)}
          className={cn(
            'inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-all',
            value === t.value
              ? 'bg-card text-foreground shadow-soft'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {t.icon}
          {t.label}
        </button>
      ))}
    </div>
  );
}
