import { forwardRef, type ButtonHTMLAttributes, type CSSProperties } from "react";
import type { LucideIcon } from "lucide-react";
import { IconButton as SurfaceIconButton } from "./components/button/Button";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  icon: LucideIcon;
  label: string;
  size?: number;
};

export const IconButton = forwardRef<HTMLButtonElement, Props>(
  function IconButton({ className = "", icon: Icon, label, size = 17, title, ...props }, ref) {
    return (
      <SurfaceIconButton
        {...props}
        ref={ref}
        size="sm"
        variant="ghost"
        label={label}
        title={title ?? label}
        className={["ui-icon-button", className].filter(Boolean).join(" ")}
        style={{ ...props.style, "--ss-icon-size-sm": size + "px" } as CSSProperties}
      >
        <Icon aria-hidden="true" />
      </SurfaceIconButton>
    );
  },
);
