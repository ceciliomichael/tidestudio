import type { LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Accordion } from "./components/accordion/Accordion";

type Props = {
  title: string;
  icon?: LucideIcon;
  children: ReactNode;
  defaultOpen?: boolean;
};

export function CollapsibleSection({ title, icon: Icon, children, defaultOpen = true }: Props) {
  const [value, setValue] = useState<string[]>(defaultOpen ? ["section"] : []);
  return (
    <Accordion
      className="studio-collapsible-section"
      variant="flush"
      value={value}
      onValueChange={setValue}
      items={[{ id: "section", title, icon: Icon ? <Icon aria-hidden="true" /> : undefined, content: value.includes("section") ? children : null }]}
    />
  );
}
