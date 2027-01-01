import { analyticsRanges, getWorkspaceAnalytics } from '../../lib/oge-admin-analytics.js';
import styles from './analytics-dashboard.module.css';

const count = new Intl.NumberFormat('en-IN');
const percent = new Intl.NumberFormat('en-IN', { style: 'percent', maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fullDate = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });
const date = (day, formatter = shortDate) => formatter.format(new Date(day + 'T00:00:00.000Z'));
const value = number => number == null ? '—' : count.format(number);

function Trend({ days }) {
  const peak = Math.max(1, ...days.flatMap(day => [day.active ?? 0, day.newUsers]));
  const stride = Math.ceil(days.length / 7);
  return (
    <article className={styles.card}>
      <h3>Daily activity and signups</h3>
      <div className={styles.legend}>
        <span><i className={styles.activitySwatch} />Active users</span>
        <span><i className={styles.signupSwatch} />New users</span>
      </div>
      <div className={styles.trendScroll}>
        <div className={styles.trend} role="img" aria-label="Daily active users and new signups. Exact counts are in the daily data table below.">
          <div className={styles.scale} aria-hidden="true"><span>{value(peak)}</span><span>0</span></div>
          <div className={styles.columns} style={{ '--days': days.length }} aria-hidden="true">
            {days.map((day, index) => (
              <div key={day.day} className={styles.column} title={`${date(day.day)} · ${value(day.active)} active · ${value(day.newUsers)} new`}>
                <div className={styles.bars}>
                  <span className={styles.activitySwatch} style={{ height: day.active ? (day.active / peak * 100) + '%' : 0 }} />
                  <span className={styles.signupSwatch} style={{ height: day.newUsers ? (day.newUsers / peak * 100) + '%' : 0 }} />
                </div>
                <span className={styles.tick}>{index % stride === 0 ? date(day.day) : ''}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <details className={styles.data}>
        <summary>View daily counts</summary>
        <div className={styles.tableWrap}>
          <table>
            <thead><tr><th scope="col">Date</th><th scope="col">Active users</th><th scope="col">New users</th></tr></thead>
            <tbody>{[...days].reverse().map(day => <tr key={day.day}>
              <th scope="row"><time dateTime={day.day}>{date(day.day, fullDate)}</time></th>
              <td>{day.active === null ? 'No tracking data' : value(day.active)}</td><td>{value(day.newUsers)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </article>
  );
}

function ModuleUsage({ modules, active }) {
  return (
    <article className={styles.card}>
      <h3>Most-used modules</h3>
      <p>Unique users who opened each module in this period.</p>
      {modules.length ? (
        <ul className={styles.ranks}>{modules.map(module => (
          <li key={module.id}>
            <div><span>{module.label}</span><strong>{value(module.users)}</strong></div>
            <meter min="0" max={active} value={module.users} aria-label={module.label + ' users'} />
          </li>
        ))}</ul>
      ) : <p>No module activity recorded for this period.</p>}
    </article>
  );
}

function Retention({ retention }) {
  return (
    <article className={styles.card}>
      <h3>Signup retention</h3>
      <p>Share of new accounts that returned on the exact day shown after signup. Only cohorts whose return day falls on a completed day in this period are included.</p>
      <ul className={styles.ranks}>{retention.map(row => (
        <li key={row.day}>
          <div><span>Day {row.day}</span><strong>{row.rate === null ? 'Not enough data' : percent.format(row.rate)}</strong></div>
          {row.rate !== null && <>
            <meter min="0" max="1" value={row.rate} aria-label={'Day ' + row.day + ' retention'} />
            <small>{value(row.returned)} of {value(row.accounts)} new users returned</small>
          </>}
        </li>
      ))}</ul>
    </article>
  );
}

export default async function AnalyticsDashboard({ db, range, search, page }) {
  let stats;
  try {
    stats = await getWorkspaceAnalytics(db, range);
  } catch (error) {
    console.error('Admin analytics read failed:', error?.name);
  }
  const metrics = stats ? [
    ['Active today', value(stats.todayActive)],
    ['Active in period', stats.trackingSince ? value(stats.active) : '—'],
    ['New users', value(stats.newUsers)],
    ['Active on 2+ days', stats.trackingSince ? value(stats.repeat) : '—'],
    ['New user setup rate', stats.newUsers ? percent.format(stats.onboarded / stats.newUsers) : '—'],
  ] : [];
  return (
    <section className={'oge-admin-section ' + styles.section} aria-labelledby="analytics-heading" id="analytics">
      <div className="oge-admin-heading">
        <div><h2 id="analytics-heading">Usage analytics</h2><p>Signed-in web activity by India time. Today is still in progress.</p></div>
        <nav className={styles.ranges} aria-label="Analytics date range">{analyticsRanges.map(days => {
          const query = new URLSearchParams({ range: days, ...(search ? { q: search } : {}), ...(page > 1 ? { page } : {}) });
          return <a href={'/ogeadmin?' + query + '#analytics'} key={days} aria-current={days === range ? 'true' : undefined}>{days} days</a>;
        })}</nav>
      </div>
      {stats ? <>
        <dl className={styles.metrics}>{metrics.map(([label, number]) => <div key={label}><dt>{label}</dt><dd>{number}</dd></div>)}</dl>
        <p className={styles.coverage}>{stats.trackingSince
          ? 'Web activity is available from ' + date(stats.trackingSince, fullDate) + '. Signup counts come from current account records.'
          : 'Web activity will appear as signed-in users open workspace pages. Signup history is already available from current account records.'}</p>
        <Trend days={stats.trend} />
        <div className={styles.breakdown}>
          <ModuleUsage modules={stats.modules} active={stats.active} />
          <Retention retention={stats.retention} />
        </div>
      </> : <p role="status">Usage analytics is temporarily unavailable. Account management is available below.</p>}
    </section>
  );
}
