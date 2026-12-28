/**
 * Whose a circle this device holds is, for a read that keeps to ONE self (the box assistant's door): a persona's when
 * the persona was joined to it, the general self's when the general self's memberships name it, and otherwise NO
 * self's (`null`), which is never read. It does not fall back to the general self, as the agent's key choice does: a
 * circle that cannot be placed stays unread.
 * @param {{ personaOf: (circleId: string) => (string|undefined|null), general: Iterable<string> }} a
 * @returns {(circleId: string) => (string|null)}
 */
export function heldCircleSelf({ personaOf, general }) {
  const generalIds = new Set([...(general ?? [])].filter((id) => typeof id === 'string' && id));
  return (circleId) => {
    const persona = typeof personaOf === 'function' ? personaOf(circleId) : null;
    if (typeof persona === 'string' && persona) return persona;
    return generalIds.has(circleId) ? 'default' : null;
  };
}
