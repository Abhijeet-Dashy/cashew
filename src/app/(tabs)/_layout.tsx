import { TabList, TabSlot, TabTrigger, Tabs } from 'expo-router/ui';

import { AddButton, TabItem, useFloatingBarStyle } from '@/components/floating-tab-bar';

/**
 * Expo Router discovers tabs by finding a literal <TabList> (with <TabTrigger> children)
 * directly under <Tabs>, so the bar is composed here rather than inside a wrapper component.
 * The "+" is not a trigger, so the router ignores it and it simply renders in place.
 */
export default function TabsLayout() {
  const barStyle = useFloatingBarStyle();
  return (
    <Tabs>
      <TabSlot />
      <TabList style={barStyle}>
        <TabTrigger name="index" href="/" asChild>
          <TabItem label="Home" icon="home-outline" iconActive="home" />
        </TabTrigger>
        <TabTrigger name="activity" href="/activity" asChild>
          <TabItem label="Activity" icon="receipt-outline" iconActive="receipt" />
        </TabTrigger>
        <AddButton />
        <TabTrigger name="people" href="/people" asChild>
          <TabItem label="People" icon="people-outline" iconActive="people" />
        </TabTrigger>
        <TabTrigger name="insights" href="/insights" asChild>
          <TabItem label="Insights" icon="stats-chart-outline" iconActive="stats-chart" />
        </TabTrigger>
      </TabList>
    </Tabs>
  );
}
