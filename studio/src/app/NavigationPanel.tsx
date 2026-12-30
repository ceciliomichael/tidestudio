import {
  Download,
  LibraryBig,
  Search,
  Server,
  Settings,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarItem,
} from "../components/ui/components/sidebar/Sidebar";

export type ActivePage = "server" | "models" | "modelSearch" | "downloads" | "settings";

type Props = {
  activePage: ActivePage;
  onPageChange: (page: ActivePage) => void;
  activeDownloadCount: number;
};

const items = [
  {
    id: "server" as const,
    label: "Server",
    icon: Server,
  },
  {
    id: "models" as const,
    label: "Models",
    icon: LibraryBig,
  },
  {
    id: "modelSearch" as const,
    label: "Model Search",
    icon: Search,
  },
  {
    id: "downloads" as const,
    label: "Downloads",
    icon: Download,
  },
];

export function NavigationPanel({ activePage, onPageChange, activeDownloadCount }: Props) {
  return (
    <Sidebar
      className="studio-navigation"
      label="TideStudio navigation"
      width="100%"
      size="md"
      padding={8}
      itemGap={3}
      iconSize={17}
      tileSize={34}
      itemRadius={6}
      background="var(--color-sidebar)"
      border={false}
    >
      <SidebarContent aria-label="Workspace navigation">
        <SidebarGroup label="Workspace">
          {items.map((item) => {
            const Icon = item.icon;
            const isActive = item.id === activePage;

            return (
              <SidebarItem
                key={item.id}
                active={isActive}
                icon={<Icon strokeWidth={1.75} />}
                badge={
                  item.id === "downloads" && activeDownloadCount > 0
                    ? activeDownloadCount
                    : undefined
                }
                onClick={() => onPageChange(item.id)}
              >
                {item.label}
              </SidebarItem>
            );
          })}
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarItem
          icon={<Settings strokeWidth={1.75} />}
          onClick={() => onPageChange("settings")}
        >
          Settings
        </SidebarItem>
      </SidebarFooter>
    </Sidebar>
  );
}
