import { useSyncExternalStore } from 'react';
import ActivityCalendar from '../../components/ActivityCalendar';
import PageHeader from '../../components/PageHeader';
import { getDisplayPreferences, subscribeDisplayPreferences } from '../../utils/format';
import { deviceZone } from '../../utils/timeZones';

/** The dashboard's activity calendar as a page of its own: what happened on which day. */
export default function ActivityCalendarPage() {
  const display = useSyncExternalStore(subscribeDisplayPreferences, getDisplayPreferences);
  return (
    <>
      <PageHeader title="Activity calendar" subtitle="What happened on each day: form submissions, posts and pages going live, edits and uploads." />
      <ActivityCalendar timeZone={display.timeZone || deviceZone()} />
    </>
  );
}
