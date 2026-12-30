import type { LucideIcon } from "lucide-react";
import { Badge } from "./components/badge/Badge";

type Props = {
  icon: LucideIcon;
  label: string;
  tone?: "neutral" | "success";
};

export function StatusBadge({ icon: Icon, label, tone = "neutral" }: Props) {
  return <Badge tone={tone} leadingIcon={<Icon aria-hidden="true" />}>{label}</Badge>;
}
