import { useState } from "react";
import { AppProvider, useApp } from "@/contexts/AppContext";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { HomePage } from "@/components/HomePage";
import { InstancePage } from "@/components/InstancePage";
import { PingConfigDrawer } from "@/components/PingConfigDrawer";

function Shell() {
  const { route } = useApp();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerNodeUuid, setDrawerNodeUuid] = useState<string | null>(null);

  const openPingConfig = (nodeUuid: string) => {
    setDrawerNodeUuid(nodeUuid);
    setDrawerOpen(true);
  };

  return (
    <div className="flex min-h-screen flex-col">
      <Header />

      <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 pt-4 pb-2 sm:px-6 lg:px-8">
        {route.name === "instance" ? (
          <InstancePage uuid={route.uuid} onOpenPingConfig={openPingConfig} />
        ) : (
          <HomePage />
        )}
      </main>

      <Footer />

      <PingConfigDrawer
        open={drawerOpen}
        nodeUuid={drawerNodeUuid}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
