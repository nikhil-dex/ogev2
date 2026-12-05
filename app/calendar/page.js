import SiteNavbar from '../components/site-navbar.js';
import StudyCalendar from './study-calendar.js';
import { calendarToday } from '../../lib/study-calendar.js';

export const metadata = { title: 'Study Calendar' };
export const dynamic = 'force-dynamic';

export default function CalendarPage() {
  return <main className="shell"><SiteNavbar /><StudyCalendar today={calendarToday()} /></main>;
}
