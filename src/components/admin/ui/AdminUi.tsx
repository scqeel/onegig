import { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

/*
 * Shared building blocks for every admin console page, so all tabs share one look:
 * 12px-radius cards on `bg-card`, a quiet header row, small status badges and compact tables.
 */

export function AdminPanel({
  title,
  description,
  icon: PanelIcon,
  actions,
  children,
  className,
  bodyClassName,
  divided = false,
}: {
  title?: ReactNode;
  description?: ReactNode;
  icon?: LucideIcon;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  /** Draws a rule between the header and the body, for lists and tables that run edge to edge. */
  divided?: boolean;
}) {
  const hasHeader = Boolean(title || description || actions);
  return (
    <section className={cn("flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card", className)}>
      {hasHeader && (
        <header
          className={cn(
            "flex flex-col gap-3 px-5 pb-3 pt-4 sm:flex-row sm:items-start sm:justify-between",
            divided && "border-b border-border pb-4",
          )}
        >
          <div className="flex min-w-0 items-start gap-3">
            {PanelIcon && (
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground">
                <PanelIcon className="h-4 w-4" />
              </span>
            )}
            <div className="min-w-0">
              {title && <h2 className="text-sm font-semibold text-foreground">{title}</h2>}
              {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
            </div>
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn("min-w-0 flex-1", bodyClassName)}>{children}</div>
    </section>
  );
}

export type AdminTone = "neutral" | "primary" | "success" | "warning" | "danger" | "info";

export const ADMIN_TONE_STYLES: Record<AdminTone, string> = {
  neutral: "bg-secondary text-muted-foreground",
  primary: "bg-primary/10 text-primary",
  success: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  warning: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  danger: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
  info: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
};

export function AdminBadge({ tone = "neutral", children, className }: { tone?: AdminTone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold",
        ADMIN_TONE_STYLES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const ORDER_LIKE_STATUS_TONES: Record<string, AdminTone> = {
  delivered: "success", paid: "success", approved: "success", success: "success", completed: "success", active: "success",
  processing: "info", sent: "info",
  pending: "warning", queued: "warning", scheduled: "warning",
  failed: "danger", rejected: "danger", cancelled: "danger", canceled: "danger", expired: "danger", error: "danger",
  refunded: "neutral", inactive: "neutral", paused: "neutral",
};

/** A badge whose colour follows a status word (delivered, pending, failed…). */
export function AdminStatusBadge({ status, label }: { status: string | null | undefined; label?: string }) {
  const normalizedStatus = String(status ?? "unknown").toLowerCase();
  return (
    <AdminBadge tone={ORDER_LIKE_STATUS_TONES[normalizedStatus] ?? "neutral"} className="capitalize">
      {label ?? normalizedStatus.replace(/_/g, " ")}
    </AdminBadge>
  );
}

export function AdminStatTile({
  label,
  value,
  icon: StatIcon,
  hint,
  tone = "neutral",
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  icon?: LucideIcon;
  hint?: ReactNode;
  /** Colours the icon chip only; the number always stays in the text colour. */
  tone?: AdminTone;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 rounded-xl border border-border bg-card p-4", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-medium text-muted-foreground">{label}</span>
        {StatIcon && (
          <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-md", ADMIN_TONE_STYLES[tone])}>
            <StatIcon className="h-3.5 w-3.5" />
          </span>
        )}
      </div>
      <p className="mt-2 truncate font-display text-xl font-bold tabular-nums tracking-tight text-foreground md:text-2xl">{value}</p>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

export function AdminStatGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4", className)}>{children}</div>;
}

export function AdminSearchInput({
  value,
  onChange,
  placeholder = "Search…",
  className,
}: {
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <label className={cn("relative block w-full sm:w-64", className)}>
      <span className="sr-only">{placeholder}</span>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        type="search"
        value={value}
        onChange={(changeEvent) => onChange(changeEvent.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-primary/20"
      />
    </label>
  );
}

/** Segmented control for filters such as status or date range. */
export function AdminSegmentedControl<OptionValue extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
}: {
  // NoInfer: the option type comes only from `value`. Inferring from a `useState` setter
  // (whose parameter also accepts an updater function) would widen it to `string`.
  options: { value: NoInfer<OptionValue>; label: ReactNode; count?: number }[];
  value: OptionValue;
  onChange: (nextValue: NoInfer<OptionValue>) => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label={ariaLabel} className={cn("flex max-w-full overflow-x-auto rounded-lg border border-border bg-secondary/50 p-0.5", className)}>
      {options.map((option) => {
        const isSelected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
              isSelected ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
            {option.count !== undefined && (
              <span className={cn("tabular-nums", isSelected ? "text-muted-foreground" : "text-muted-foreground/70")}>{option.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function AdminEmptyState({
  icon: EmptyIcon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-14 text-center", className)}>
      {EmptyIcon && (
        <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-secondary text-muted-foreground">
          <EmptyIcon className="h-5 w-5" />
        </span>
      )}
      <p className="text-sm font-medium text-foreground">{title}</p>
      {description && <p className="mt-1 max-w-sm text-xs text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function AdminSkeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-lg bg-border/50", className)} />;
}

/** Placeholder for a list or table panel while it loads. */
export function AdminListSkeleton({ rowCount = 5 }: { rowCount?: number }) {
  return (
    <div className="divide-y divide-border rounded-xl border border-border bg-card" aria-busy="true">
      <div className="space-y-2 px-5 py-4">
        <AdminSkeleton className="h-4 w-40" />
        <AdminSkeleton className="h-3 w-64" />
      </div>
      {Array.from({ length: rowCount }).map((_, rowIndex) => (
        <div key={rowIndex} className="flex items-center gap-4 px-5 py-4">
          <AdminSkeleton className="h-9 w-9 shrink-0" />
          <div className="flex-1 space-y-2">
            <AdminSkeleton className="h-3.5 w-40" />
            <AdminSkeleton className="h-3 w-56" />
          </div>
          <AdminSkeleton className="h-7 w-20" />
        </div>
      ))}
    </div>
  );
}

/** Class names for plain tables inside an AdminPanel. */
export const adminTable = {
  wrapper: "overflow-x-auto",
  table: "w-full text-sm",
  headRow: "border-b border-border text-left",
  headCell: "whitespace-nowrap px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground first:pl-5 last:pr-5",
  body: "divide-y divide-border",
  row: "transition-colors hover:bg-accent/50",
  cell: "px-4 py-3 align-middle first:pl-5 last:pr-5",
};

/** Small label shown above a form field. */
export function AdminFieldLabel({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-xs font-medium text-muted-foreground">
      {children}
    </label>
  );
}

/** Shared input look for the console's plain `<input>` and `<select>` fields. */
export const adminInputClassName =
  "h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-primary/20 disabled:opacity-50";
