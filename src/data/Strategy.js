/**
 * The "pick one of these" nodes.
 *
 * A surprising amount of the level format is a strategy object with one or two
 * numbers in it: how fast a brick orbits, how long a leg of a two-point move
 * takes, how a spawned brick is scaled, which way a brick faces. They are
 * grouped here because they are all read the same way — hand the node and the
 * current state to a function, get a number back.
 *
 * @module game/Strategy
 */

/**
 * Degrees a brick has turned, given the strategy it was given.
 *
 * @param {Record<string, any> | undefined} node `C*OrbitSpeed` node.
 * @param {number} seconds Seconds the brick has been orbiting.
 * @returns {number} Degrees.
 */
export function orbitAngle(node, seconds) {
  switch (node?.__class__) {
    case 'CSecondsPerRotationOrbitSpeed':
      return (seconds / Math.max(Number.EPSILON, Number(node.Speed ?? 1))) * 360;

    case 'CRotationPerSecondsOrbitSpeed':
      return seconds * Number(node.Speed ?? 0) * 360;

    case 'CPixelsPerSecondOrbitSpeed':
      // The pixel speed only becomes an angle once the radius is known; the
      // caller passes it as `Speed` in degrees per second.
      return seconds * Number(node.speed ?? 0);

    default:
      return 0;
  }
}

/**
 * Seconds a leg of a two-point move takes.
 *
 * @param {Record<string, any> | undefined} node `C*MoveBetweenPointsSpeed` node.
 * @param {number} distance Length of the leg, in pixels.
 * @returns {number} Seconds.
 */
export function legDuration(node, distance) {
  const speed = Number(node?.Speed ?? node?.speed ?? 0);
  if (speed <= 0) return 0;

  switch (node?.__class__) {
    case 'CPixelsPerSecondMoveBetweenPointsSpeed':
      return distance / speed;

    case 'CLegsPerSecondsMoveBetweenPointsSpeed':
      return 1 / speed;

    case 'CSecondsPerLegMoveBetweenPointsSpeed':
    default:
      return speed;
  }
}

/**
 * Scale of a brick a spawner creates.
 *
 * @param {Record<string, any> | undefined} node `C*Scale` node.
 * @param {{ current?: number; distance?: number }} [state]
 *   `current` is the scale of the source brick, `distance` the distance
 *   between the two reference points.
 * @returns {number} The scale factor.
 */
export function scaleOf(node, state = {}) {
  switch (node?.__class__) {
    case 'CScaleTypeProportionate':
      return Number(node.by ?? 1);

    case 'CScaleTypeBasedOnDistance': {
      const minimum = Number(node.Minimum ?? 0);
      const maximum = Number(node.Maximum ?? 1);
      const distance = state.distance ?? 0;

      return Math.min(Math.max(distance, minimum), maximum);
    }

    case 'CEscalatingScale':
      return Number(node['First Scale'] ?? 1);

    case 'CScaleTypeStretched':
    case 'CCurrentScale':
    default:
      return state.current ?? 1;
  }
}

/**
 * Angle a brick faces.
 *
 * @param {Record<string, any> | undefined} node `CFaceAngle*` node.
 * @param {{ angle?: number; origin?: { x: number; y: number }; target?: { x: number; y: number } }} [state]
 *   Current angle, and the two points the angle is measured between.
 * @returns {number} Degrees.
 */
export function faceAngle(node, state = {}) {
  switch (node?.__class__) {
    case 'CFaceAngleAbsoluteAngle':
      return Number(node.Angle ?? 0);

    case 'CFaceAngleTowardsPosition': {
      const target = Array.isArray(node.Position)
        ? { x: Number(node.Position[0]), y: Number(node.Position[1]) }
        : undefined;

      return angleBetween(state.origin, target) ?? state.angle ?? 0;
    }

    case 'CFaceAngleTowardsTarget':
      return angleBetween(state.origin, state.target) ?? state.angle ?? 0;

    case 'CFaceAngleCurrentAngle':
    default:
      return state.angle ?? 0;
  }
}

/**
 * Angle of the line between two points, `0` being straight up.
 *
 * @param {{ x: number; y: number }} [from] Origin.
 * @param {{ x: number; y: number }} [to] Target.
 * @returns {number | undefined} Degrees, or `undefined` when a point is missing.
 */
function angleBetween(from, to) {
  if (from === undefined || to === undefined) return undefined;

  return (Math.atan2(to.x - from.x, -(to.y - from.y)) * 180) / Math.PI;
}
