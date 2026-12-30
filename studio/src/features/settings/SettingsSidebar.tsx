import { ArrowLeft, Settings2 } from "lucide-react";

import {
  Sidebar, SidebarBrand, SidebarContent, SidebarHeader, SidebarItem,
} from "../../components/ui/components/sidebar/Sidebar";

export type SettingsSectionId = "general" | "configuration" | "runtimes";

type Props = {
  selected: SettingsSectionId;
  onSelect: (section: SettingsSectionId) => void;
  onBack: () => void;
};

const sections: { id: SettingsSectionId; title: string; description: string }[] = [
  { id: "general", title: "General", description: "Theme, language, and preferences." },
  { id: "configuration", title: "Configuration", description: "Storage paths and application configuration." },
  { id: "runtimes", title: "Runtimes", description: "Inference engines and hardware acceleration." },
];

export function SettingsSidebar({ selected, onSelect, onBack }: Props) {
  return (
    <Sidebar label="Settings" className="studio-settings-sidebar" background="transparent" width="100%" padding={8} itemGap={4} iconSize={16} border={false}>
      <SidebarHeader keepVisible>
        <SidebarItem icon={<ArrowLeft />} onClick={onBack}>Back to app</SidebarItem>
        <SidebarBrand icon={<Settings2 />}>Settings</SidebarBrand>
      </SidebarHeader>
      <SidebarContent aria-label="Settings navigation">
        {sections.map((section) => (
          <SidebarItem
            key={section.id}
            active={selected === section.id}
            description={section.description}
            onClick={() => onSelect(section.id)}
          >
            {section.title}
          </SidebarItem>
        ))}
      </SidebarContent>
    </Sidebar>
  );
}
