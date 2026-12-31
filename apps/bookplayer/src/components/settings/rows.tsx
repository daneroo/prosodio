/**
 * What the settings panel's groups are made of: a titled group, and one row
 * per setting with its icon and name at the left and its control at the right.
 */

import { Minus, Plus } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useId } from "react";
import type { ReactNode } from "react";

export function SettingsGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="px-4 py-2.5">
      <h2 className="text-xs font-semibold text-faint">{title}</h2>
      {children}
    </section>
  );
}

interface RowProps {
  icon: LucideIcon;
  name: string;
}

const ROW = "flex min-h-10 w-full items-center gap-2.5 whitespace-nowrap";
/** A row that is itself the control. */
const PRESSABLE = `${ROW} text-left transition-colors hover:text-content focus-visible:ring-2 focus-visible:ring-focus disabled:text-faint`;

/** Something to do once. While `busy` it spins and can't be pressed. */
export function ActionRow({
  icon,
  name,
  busy = false,
  onPress,
}: RowProps & { busy?: boolean; onPress: () => void }) {
  return (
    <button
      type="button"
      onClick={onPress}
      disabled={busy}
      className={PRESSABLE}
    >
      <IconAndName icon={icon} name={name} spin={busy} />
    </button>
  );
}

export function LinkRow({ icon, name, href }: RowProps & { href: string }) {
  return (
    <a href={href} className={PRESSABLE}>
      <IconAndName icon={icon} name={name} />
    </a>
  );
}

export function SwitchRow({
  icon,
  name,
  on,
  onChange,
}: RowProps & { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={PRESSABLE}
    >
      <IconAndName icon={icon} name={name} />
      <span
        aria-hidden
        className={`flex h-4.5 w-8 rounded-full p-0.5 transition-colors ${
          on ? "justify-end bg-primary" : "bg-raised"
        }`}
      >
        <span
          className={`h-3.5 w-3.5 rounded-full ${on ? "bg-on-primary" : "bg-quiet"}`}
        />
      </span>
    </button>
  );
}

export interface Choice<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  /** The face the label is drawn in. */
  fontFamily?: string;
}

/** One of a few values, all shown. Disabled, none is marked as on. */
export function ChoiceRow<T extends string>({
  icon,
  name,
  choices,
  value,
  onChange,
  disabled = false,
}: RowProps & {
  choices: ReadonlyArray<Choice<T>>;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const group = useId();
  return (
    <div className={`${ROW} ${disabled ? "text-faint" : ""}`}>
      <IconAndName icon={icon} name={name} />
      <div role="radiogroup" aria-label={name} className="flex gap-0.5">
        {choices.map(({ value: choice, label, icon: Icon, fontFamily }) => (
          <label
            key={choice}
            style={{ fontFamily }}
            className={`relative flex touch-manipulation flex-col items-center gap-0.5 rounded px-2 py-1 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-focus ${
              disabled
                ? ""
                : choice === value
                  ? "bg-primary-tint text-primary"
                  : "cursor-pointer hover:text-content"
            }`}
          >
            <input
              type="radio"
              name={group}
              checked={choice === value}
              onChange={() => onChange(choice)}
              disabled={disabled}
              className="sr-only"
            />
            {Icon && <Icon className="h-4 w-4" aria-hidden />}
            <span className={Icon ? "text-[11px]" : ""}>{label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

export function StepperRow({
  icon,
  name,
  value,
  canStep,
  onStep,
}: RowProps & {
  /** As shown between the buttons. */
  value: string;
  canStep: { down: boolean; up: boolean };
  onStep: (direction: 1 | -1) => void;
}) {
  return (
    <div className={ROW}>
      <IconAndName icon={icon} name={name} />
      <div role="group" aria-label={name} className="flex items-center">
        <StepButton
          icon={Minus}
          label={`${name}: less`}
          disabled={!canStep.down}
          onPress={() => onStep(-1)}
        />
        <span className="w-16 text-center tabular-nums">{value}</span>
        <StepButton
          icon={Plus}
          label={`${name}: more`}
          disabled={!canStep.up}
          onPress={() => onStep(1)}
        />
      </div>
    </div>
  );
}

/** A value from 0 to 1. */
export function SliderRow({
  icon,
  name,
  value,
  onChange,
}: RowProps & { value: number; onChange: (value: number) => void }) {
  return (
    <label className={ROW}>
      <IconAndName icon={icon} name={name} />
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={value}
        onChange={(event) => onChange(event.target.valueAsNumber)}
        className="h-1 w-32 cursor-pointer appearance-none rounded-full bg-raised accent-primary focus-visible:ring-2 focus-visible:ring-focus"
      />
    </label>
  );
}

function StepButton({
  icon: Icon,
  label,
  disabled,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPress}
      disabled={disabled}
      className="touch-manipulation p-2 transition-colors hover:text-content focus-visible:ring-2 focus-visible:ring-focus disabled:text-faint"
      aria-label={label}
    >
      <Icon className="h-4 w-4" aria-hidden />
    </button>
  );
}

function IconAndName({
  icon: Icon,
  name,
  spin = false,
}: RowProps & { spin?: boolean }) {
  return (
    <>
      <Icon
        className={`h-4 w-4 shrink-0 ${spin ? "animate-spin" : ""}`}
        aria-hidden
      />
      <span className="flex-1">{name}</span>
    </>
  );
}
