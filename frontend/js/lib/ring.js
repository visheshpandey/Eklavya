// The mastery ring: size and colour.
const RADIUS = 44;
export const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
export const ringColor = (percent) => (percent < 60 ? 'var(--terracotta)' : percent < 80 ? 'var(--ochre)' : 'var(--ok-fill)');   // the same scale as the map legend
