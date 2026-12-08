import { TabList, TabSlot, TabTrigger, Tabs } from 'expo-router/ui';

import { AddButton, DockPill, TabItem, useDockStyle } from '@/components/floating-tab-bar';

/**
 * Expo Router discovers tabs by finding a literal <TabList> (with <TabTrigger> children)
 * directly under <Tabs>, so the dock is composed here rather than inside a wrapper component.
 * The pill and the "+" are not triggers, so the router ignores them and they render in place.
 */
export default function TabsLayout() {
  const dockStyle = useDockStyle();
  return (
    <Tabs>
      <TabSlot />
      <TabList style={dockStyle}>
        <DockPill />
        <TabTrigger name="index" href="/" asChild>
          <TabItem label="Home" icon="home-outline" iconActive="home" />
        </TabTrigger>
        <TabTrigger name="activity" href="/activity" asChild>
          <TabItem label="Activity" icon="receipt-text-outline" iconActive="receipt-text" />
        </TabTrigger>
        <TabTrigger name="people" href="/people" asChild>
          <TabItem label="People" icon="account-multiple-outline" iconActive="account-multiple" />
        </TabTrigger>
        <TabTrigger name="insights" href="/insights" asChild>
          <TabItem label="Insights" icon="chart-box-outline" iconActive="chart-box" />
        </TabTrigger>
        <AddButton />
      </TabList>
    </Tabs>
  );
}
