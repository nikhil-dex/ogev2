// Delhi/New Delhi central government office schedules, Annexures I and II.
// 2026: https://www.cgca.gov.in/ccadl/list-of-holiday
// 2027: https://cdnbbsr.s3waas.gov.in/s32d2ca7eedf739ef4c3800713ec482e1a/uploads/2026/11/2026112510.pdf
// Each entry gives the published month-day in 2026 and 2027 respectively.
const dates = new Map();
function register(kind, entries) {
  for (const [name, first, second] of entries) {
    for (const [year, day] of [[2026, first], [2027, second]]) {
      const key = year + '-' + day;
      if (!dates.has(key)) dates.set(key, []);
      dates.get(key).push({ kind, name });
    }
  }
}
register('gazetted', [
  ['Republic Day','01-26','01-26'], ['Holi','03-04','03-23'],
  ['Eid al-Fitr','03-21','03-10'], ['Ram Navami','03-26','04-15'],
  ['Mahavir Jayanti','03-31','04-19'], ['Good Friday','04-03','03-26'],
  ['Buddha Purnima','05-01','05-20'], ['Bakrid','05-27','05-17'],
  ['Muharram','06-26','06-16'], ['Independence Day','08-15','08-15'],
  ['Milad-un-Nabi','08-26','08-15'], ['Janmashtami','09-04','08-25'],
  ['Gandhi Jayanti','10-02','10-02'], ['Dussehra','10-20','10-09'],
  ['Diwali','11-08','10-29'], ['Guru Nanak Jayanti','11-24','11-14'],
  ['Christmas Day','12-25','12-25'],
]);
register('festival', [
  ["New Year's Day",'01-01','01-01'], ['Hazrat Ali Jayanti','01-03','12-12'],
  ['Makar Sankranti / Magha Bihu','01-14','01-14'], ['Pongal','01-14','01-15'],
  ['Basant Panchami','01-23','02-11'], ['Guru Ravidas Jayanti','02-01','02-20'],
  ['Dayananda Saraswati Jayanti','02-12','03-02'], ['Maha Shivaratri','02-15','03-06'],
  ['Shivaji Jayanti','02-19','02-19'], ['Holika Dahan / Dolyatra','03-03','03-22'],
  ['Chaitra Sukladi / Gudi Padwa / Ugadi / Cheti Chand','03-19','04-07'],
  ['Jamat-ul-Vida','03-20','03-05'], ['Easter Sunday','04-05','03-28'],
  ['Vaisakhi / Vishu / Tamil New Year','04-14','04-14'], ['Vaisakhadi / Bahag Bihu','04-15','04-15'],
  ['Rabindra Jayanti','05-09','05-09'], ['Rath Yatra','07-16','07-05'],
  ['Parsi New Year','08-15','08-15'], ['Onam','08-26','09-12'],
  ['Raksha Bandhan','08-28','08-17'], ['Ganesh Chaturthi','09-14','09-04'],
  ['Durga Saptami','10-18','10-06'], ['Maha Ashtami','10-19','10-07'],
  ['Maha Navami','10-20','10-08'], ['Valmiki Jayanti','10-26','10-15'],
  ['Karva Chauth','10-29','10-18'], ['Naraka Chaturdashi','11-08','10-28'],
  ['Govardhan Puja','11-09','10-30'], ['Bhai Dooj','11-11','10-31'],
  ['Chhath Puja','11-15','11-04'], ['Guru Tegh Bahadur Martyrdom Day','11-24','11-24'],
  ['Christmas Eve','12-24','12-24'],
]);
dates.get('2027-01-15').push({ kind:'festival', name:'Guru Gobind Singh Jayanti' });

export const observanceKinds = { gazetted:'Government holiday', festival:'Festival / restricted holiday', sunday:'Sunday' };

export function dayObservances(date) {
  const entries = dates.get(date) || [];
  return new Date(date + 'T00:00:00Z').getUTCDay() === 0
    ? [...entries, { kind:'sunday', name:'Sunday' }] : entries;
}
