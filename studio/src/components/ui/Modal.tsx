import type { ReactNode } from "react";
import { Dialog } from "./components/dialog/Dialog";
import { IconButton } from "./IconButton";
import { X } from "lucide-react";

type Props = {
  title: string;
  open: boolean;
  children: ReactNode;
  headerContent?: ReactNode;
  hideHeader?: boolean;
  hideCloseButton?: boolean;
  onClose: () => void;
  className?: string;
  overlayClassName?: string;
};

export function Modal({ title, open, children, headerContent, hideHeader = false, hideCloseButton = false, onClose, className = "", overlayClassName = "" }: Props) {
  const customHeader = hideHeader || headerContent != null;
  return (
    <Dialog
      title={title}
      open={open}
      onOpenChange={next => { if (!next) onClose(); }}
      hideClose={hideCloseButton || customHeader}
      size="lg"
      className={["studio-modal", className, overlayClassName, customHeader && "studio-modal--custom-header"].filter(Boolean).join(" ")}
    >
      {!hideHeader && headerContent != null ? (
        <header className="ui-modal__header">
          {headerContent}
          {!hideCloseButton && <IconButton icon={X} label="Close" onClick={onClose} />}
        </header>
      ) : null}
      {open ? children : null}
    </Dialog>
  );
}
