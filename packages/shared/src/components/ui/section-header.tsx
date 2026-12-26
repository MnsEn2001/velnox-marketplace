import React from "react";
import { Link } from "react-router";
import { cn } from "@velnox/shared/lib/utils";
import { ArrowRight, type LucideIcon } from "lucide-react";

interface SectionHeaderProps {
  /** Leading icon (emerald background circle) */
  icon?: LucideIcon;
  /** Section title */
  title: string;
  /** Optional subtitle/description */
  description?: string;
  /** "View all" link destination */
  viewAllHref?: string;
  /** "View all" link label (i18n key or plain text) */
  viewAllLabel?: string;
  /** Additional className */
  className?: string;
  /** Title color variant */
  titleVariant?: "default" | "emerald" | "slate";
}

export function SectionHeader({
  icon,
  title,
  description,
  viewAllHref,
  viewAllLabel,
  className,
  titleVariant = "default",
}: SectionHeaderProps) {
  const titleClasses = {
    default: "text-slate-900",
    emerald: "text-emerald-700",
    slate: "text-slate-600",
  }[titleVariant];

  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-4", className)}>
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        {icon && (
          <span className="flex size-8 shrink-0 items-center justify-center rounded-squircle-sm bg-accent text-brand-deep">
            {React.createElement(icon, { className: "size-4", strokeWidth: 2.5, "aria-hidden": true })}
          </span>
        )}
        <div className="min-w-0">
          <h2 className={cn("text-base font-bold tracking-tight", titleClasses)}>
            {title}
          </h2>
          {description && (
            <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
          )}
        </div>
      </div>
      {viewAllHref && viewAllLabel && (
        <Link
          to={viewAllHref}
          className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-medium text-brand-deep hover:text-slate-900 transition-colors"
        >
          {viewAllLabel}
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      )}
    </div>
  );
}
