import { Client } from '../types';

/**
 * Calculates the actual most recent visit date.
 * Under the hood, this merges the user's manually entered 'mostRecentVisit' date (required at registration)
 * with any auto-calculated scheduled visit dates that have successfully occurred from 'startDate'
 * up to 'today' (inclusive). It returns the latest of these dates in YYYY-MM-DD format.
 */
export function getActualMostRecentVisit(client: Client): string {
  const visits: string[] = [];

  // 1. If any initial manually entered/filled mostRecentVisit is present, add it
  if (client.mostRecentVisit) {
    visits.push(client.mostRecentVisit);
  }

  const effectiveStartDate = client.startDate || client.mostRecentVisit;
  if (effectiveStartDate) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const start = client.mostRecentVisit ? new Date(client.mostRecentVisit) : new Date(effectiveStartDate);
    start.setHours(0, 0, 0, 0);

    // Stop checking at contract end date or today
    const limitDate = client.endDate ? new Date(client.endDate) : new Date();
    limitDate.setHours(0, 0, 0, 0);
    const stopDate = limitDate < today ? limitDate : today;

    let daysInterval = 30;
    const freqNum = parseInt(client.frequency, 10);
    if (!isNaN(freqNum)) {
      daysInterval = Math.max(1, Math.round(30 / freqNum));
    } else if ((client.frequency as string) === 'weekly') {
      daysInterval = 7;
    } else if ((client.frequency as string) === 'bi-weekly') {
      daysInterval = 14;
    } else if ((client.frequency as string) === 'monthly') {
      daysInterval = 30;
    }

    let current = new Date(start);
    let iterations = 0;
    while (current <= stopDate && iterations < 100) {
      const yyyy = current.getFullYear();
      const mm = String(current.getMonth() + 1).padStart(2, '0');
      const dd = String(current.getDate()).padStart(2, '0');
      const dateStr = `${yyyy}-${mm}-${dd}`;
      visits.push(dateStr);
      
      current.setDate(current.getDate() + daysInterval);
      iterations++;
    }
  }

  const uniqueVisits = Array.from(new Set(visits));

  if (uniqueVisits.length === 0) {
    return 'None';
  }

  // Sort descending to get the latest YYYY-MM-DD date
  uniqueVisits.sort((a, b) => b.localeCompare(a));
  return uniqueVisits[0];
}
