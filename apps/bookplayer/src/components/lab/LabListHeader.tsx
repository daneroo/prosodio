/**
 * The line above a lab list: what it lists, the choices that filter it, and on
 * the right how the list was made, with its action.
 */
import type { ReactNode } from "react";

export function LabListHeader({
  title,
  children,
  right,
}: {
  title: string;
  /** The filters. */
  children?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-quiet">
      <h1 className="text-sm font-medium">{title}</h1>
      {children}
      <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-2 tabular-nums">
        {right}
      </div>
    </div>
  );
}

export function FilterButton({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded border border-border px-2 py-0.5 transition-colors ${
        on ? "bg-raised text-primary" : "text-quiet hover:text-content"
      }`}
    >
      {children}
    </button>
  );
}

export interface FilterChoice<TValue extends string> {
  value: TValue;
  label: string;
  /** Rows this choice shows. */
  count: number;
}

/** One filter: exactly one of its choices is on. */
export function LabFilter<TValue extends string>({
  choices,
  value,
  onChange,
}: {
  choices: ReadonlyArray<FilterChoice<TValue>>;
  value: TValue;
  onChange: (value: TValue) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1 tabular-nums">
      {choices.map((choice) => (
        <FilterButton
          key={choice.value}
          on={choice.value === value}
          onClick={() => onChange(choice.value)}
        >
          {choice.label} {choice.count}
        </FilterButton>
      ))}
    </div>
  );
}
