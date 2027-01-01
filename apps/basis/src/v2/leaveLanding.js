/**
 * Where a person lands after leaving a circle, decided once for every shell. Leaving can start from the circle list
 * (the tile menu) or from inside the circle (the own row in the admin panel). Left inside, the open page shows a
 * circle the person is no longer in: the phone went back to that circle's page, the web stayed on the admin panel
 * (walk 2026-12-31). So: leaving the circle that is open, or leaving with no circle open, lands on the circle list;
 * leaving another circle than the open one leaves the open one alone.
 *
 * @param {{ leftCircleId: string, openCircleId?: string|null }} a
 * @returns {'circles'|'stay'} `circles`: close the open circle and show the circle list; `stay`: change nothing.
 */
export function whereLeaveLands({ leftCircleId, openCircleId = null } = {}) {
  if (openCircleId == null || openCircleId === leftCircleId) return 'circles';
  return 'stay';
}
