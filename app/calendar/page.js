import SiteNavbar from '../components/site-navbar.js';
import StudyCalendar from './study-calendar.js';
import { calendarToday, validCalendarDate } from '../../lib/study-calendar.js';

export const metadata = { title: 'Study Calendar' };
export const dynamic = 'force-dynamic';

export default async function CalendarPage({ searchParams }) {
  const date = (await searchParams)?.date;
  const today = calendarToday();
  return <main className="shell"><SiteNavbar /><StudyCalendar key={date || today} today={today} initialDate={validCalendarDate(date) ? date : today} /></main>;
}
