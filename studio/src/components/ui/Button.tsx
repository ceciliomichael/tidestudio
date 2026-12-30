import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Button as SurfaceButton } from "./components/button/Button";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "default" | "compact";
  fullWidth?: boolean;
};

export function Button({ children, className = "", variant = "secondary", size = "default", fullWidth = false, ...props }: Props) {
  return (
    <SurfaceButton
      {...props}
      variant={variant === "danger" ? "destructive" : variant}
      size={size === "compact" ? "sm" : "md"}
      className={["ui-button", `ui-button--${variant}`, size === "compact" && "ui-button--compact", fullWidth && "ui-button--full", className].filter(Boolean).join(" ")}
    >
      {children}
    </SurfaceButton>
  );
}
