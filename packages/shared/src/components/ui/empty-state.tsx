import { cn } from "@velnox/shared/lib/utils";
import { type LucideIcon } from "lucide-react";
import { Button } from "@velnox/shared/components/ui/button";

interface EmptyStateProps {
  /** Icon to display in the circle */
  icon: LucideIcon;
  /** Main title */
  title: string;
  /** Description text */
  description?: string;
  /** Optional CTA button */
  action?: {
    label: string;
    onClick: () => void;
    variant?: "default" | "outline" | "ghost";
  };
  /** Additional className */
  className?: string;
  /** Size variant */
  size?: "sm" | "md" | "lg";
}

const sizeClasses = {
  sm: "size-10 rounded-squircle",
  md: "size-14 rounded-squircle-lg",
  lg: "size-20 rounded-squircle-lg",
};

const titleSizes = {
  sm: "text-base",
  md: "text-lg",
  lg: "text-xl",
};

const descSizes = {
  sm: "text-xs",
  md: "text-sm",
  lg: "text-base",
};

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
  size = "md",
}: EmptyStateProps) {
  return (
    <div className={cn("flex flex-col items-center justify-center text-center", className)}>
      <span className={cn("flex items-center justify-center shrink-0 bg-accent text-brand-deep mb-4", sizeClasses[size])}>
        <Icon aria-hidden="true" className="size-6" strokeWidth={2} />
      </span>
      <h3 className={cn("font-semibold text-slate-900 mb-1", titleSizes[size])}>
        {title}
      </h3>
      {description && (
        <p className={cn("text-muted-foreground max-w-sm mx-auto mb-6", descSizes[size])}>
          {description}
        </p>
      )}
      {action && (
        <Button
          variant={action.variant ?? "default"}
          size={size === "sm" ? "sm" : size === "lg" ? "lg" : "default"}
          onClick={action.onClick}
          className="min-h-11"
        >
          {action.label}
        </Button>
      )}
    </div>
  );
}
