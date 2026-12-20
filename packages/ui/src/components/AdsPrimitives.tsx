import React from 'react';

export type LozengeAppearance =
  | 'default'
  | 'inprogress'
  | 'moved'
  | 'removed'
  | 'success'
  | 'new';

const LOZENGE_CLASSES: Record<LozengeAppearance, string> = {
  default: 'bg-[var(--ds-background-neutral)] text-[var(--ds-text-subtle)]',
  inprogress: 'bg-[var(--ds-background-brand-subtlest)] text-[var(--ds-link)]',
  moved: 'bg-[var(--ds-background-warning)] text-[var(--ds-text-warning)]',
  removed: 'bg-[var(--ds-background-danger)] text-[var(--ds-text-danger)]',
  success: 'bg-[var(--ds-background-success)] text-[var(--ds-text-success)]',
  new: 'bg-[var(--ds-background-discovery)] text-[var(--ds-text-discovery)]',
};

const LOZENGE_BOLD_CLASSES: Record<LozengeAppearance, string> = {
  default: 'bg-[var(--ds-text-subtle)] text-[var(--ds-text-inverse)]',
  inprogress: 'bg-[var(--ds-background-brand-bold)] text-[var(--ds-text-inverse)]',
  moved: 'bg-[var(--ds-background-warning-bold)] text-[#172B4D]',
  removed: 'bg-[var(--ds-background-danger-bold)] text-[var(--ds-text-inverse)]',
  success: 'bg-[var(--ds-background-success-bold)] text-[var(--ds-text-inverse)]',
  new: 'bg-[var(--ds-background-discovery-bold)] text-[var(--ds-text-inverse)]',
};

export function Lozenge({
  children,
  appearance = 'default',
  isBold = false,
  className = '',
}: {
  children: React.ReactNode;
  appearance?: LozengeAppearance;
  isBold?: boolean;
  className?: string;
}) {
  const palette = isBold ? LOZENGE_BOLD_CLASSES[appearance] : LOZENGE_CLASSES[appearance];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-[3px] px-1.5 py-[1px] text-[11px] font-bold uppercase tracking-[0.03em] leading-4 whitespace-nowrap ${palette} ${className}`}
    >
      {children}
    </span>
  );
}

export function Badge({
  children,
  appearance = 'default',
}: {
  children: React.ReactNode;
  appearance?: 'default' | 'important' | 'primary' | 'added';
}) {
  const cls =
    appearance === 'important'
      ? 'bg-[var(--ds-background-danger-bold)] text-[var(--ds-text-inverse)]'
      : appearance === 'primary'
        ? 'bg-[var(--ds-background-brand-bold)] text-[var(--ds-text-inverse)]'
        : appearance === 'added'
          ? 'bg-[var(--ds-background-success)] text-[var(--ds-text-success)]'
          : 'bg-[var(--ds-background-neutral)] text-[var(--ds-text)]';
  return (
    <span
      className={`inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold leading-4 tabular-nums ${cls}`}
    >
      {children}
    </span>
  );
}

export type ButtonAppearance = 'default' | 'primary' | 'subtle' | 'danger' | 'warning';

export function Button({
  children,
  appearance = 'default',
  size = 'medium',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  appearance?: ButtonAppearance;
  size?: 'compact' | 'medium';
}) {
  const sizeCls = size === 'compact' ? 'px-2.5 py-1 text-[12px] leading-4' : 'px-3 py-1.5 text-[13px] leading-5';
  const styleCls: Record<ButtonAppearance, string> = {
    default:
      'bg-[var(--ds-background-neutral)] text-[var(--ds-text)] hover:bg-[var(--ds-background-neutral-hovered)] border border-[var(--ds-border)]',
    primary:
      'bg-[var(--ds-background-brand-bold)] text-[var(--ds-text-inverse)] hover:bg-[var(--ds-background-brand-bold-hovered)] border border-transparent',
    subtle:
      'bg-transparent text-[var(--ds-text-subtle)] hover:bg-[var(--ds-background-neutral)] border border-transparent',
    danger:
      'bg-[var(--ds-background-danger-bold)] text-[var(--ds-text-inverse)] hover:opacity-90 border border-transparent',
    warning:
      'bg-[var(--ds-background-warning-bold)] text-[#172B4D] hover:opacity-90 border border-transparent',
  };

  return (
    <button
      type={props.type ?? 'button'}
      className={`inline-flex items-center justify-center gap-1.5 rounded-[4px] font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${sizeCls} ${styleCls[appearance]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function SectionMessage({
  appearance = 'information',
  title,
  children,
  actions,
  onDismiss,
  className = '',
}: {
  appearance?: 'information' | 'warning' | 'error' | 'success' | 'discovery';
  title: React.ReactNode;
  children?: React.ReactNode;
  actions?: React.ReactNode;
  onDismiss?: () => void;
  className?: string;
}) {
  const styles = {
    information: {
      bg: 'bg-[var(--ds-background-brand-subtlest)] border-[var(--ds-link)]/30',
      icon: 'text-[var(--ds-link)]',
      glyph: 'i',
    },
    warning: {
      bg: 'bg-[var(--ds-background-warning)] border-[var(--ds-background-warning-bold)]/60',
      icon: 'text-[var(--ds-text-warning)]',
      glyph: '!',
    },
    error: {
      bg: 'bg-[var(--ds-background-danger)] border-[var(--ds-background-danger-bold)]/50',
      icon: 'text-[var(--ds-text-danger)]',
      glyph: '×',
    },
    success: {
      bg: 'bg-[var(--ds-background-success)] border-[var(--ds-background-success-bold)]/50',
      icon: 'text-[var(--ds-text-success)]',
      glyph: '✓',
    },
    discovery: {
      bg: 'bg-[var(--ds-background-discovery)] border-[var(--ds-background-discovery-bold)]/50',
      icon: 'text-[var(--ds-text-discovery)]',
      glyph: '◆',
    },
  }[appearance];

  return (
    <div
      role={appearance === 'error' ? 'alert' : 'status'}
      className={`flex gap-3 rounded-[6px] border p-3 ${styles.bg} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current text-[12px] font-bold leading-none ${styles.icon}`}
      >
        {styles.glyph}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold text-[var(--ds-text)]">{title}</div>
        {children && <div className="mt-1 text-[12px] leading-4 text-[var(--ds-text-subtle)]">{children}</div>}
        {actions && <div className="mt-2 flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="h-5 w-5 shrink-0 cursor-pointer rounded-[3px] border-0 bg-transparent text-[14px] leading-none text-[var(--ds-text-subtle)] hover:bg-[var(--ds-background-neutral)] hover:text-[var(--ds-text)]"
        >
          ×
        </button>
      )}
    </div>
  );
}

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-[8px] border border-[var(--ds-border)] bg-[var(--ds-surface-raised)] ads-raised ${className}`}
    >
      {children}
    </div>
  );
}

export function PreviewModePill({ isPreview }: { isPreview: boolean }) {
  if (!isPreview) return null;
  return (
    <Lozenge appearance="moved" className="normal-case tracking-normal font-semibold">
      Local Preview Mode
    </Lozenge>
  );
}

export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="2" y="2" width="60" height="60" rx="14" fill="var(--ds-background-brand-bold)" />
      <path
        d="M32 12 L47 17.5 V31.5 C47 41.5 40.5 48.5 32 52 C23.5 48.5 17 41.5 17 31.5 V17.5 Z"
        fill="#FFFFFF"
      />
      <path
        d="M24.5 32 L29.5 37 L40 26.5"
        fill="none"
        stroke="#36B37E"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
