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
 * @param {OrbitSpeed | undefined} node `C*OrbitSpeed` node.
 * @param {number} seconds Seconds the brick has been orbiting.
 * @returns {number} Degrees.
 */
export function orbitAngle(node, seconds) {
  const value = /** @type {{ Speed?: unknown; speed?: unknown } | undefined} */ (node);

  switch (node?.__class__) {
    case 'CSecondsPerRotationOrbitSpeed': {
      const speed = Number(value?.Speed ?? 1);
      if (!Number.isFinite(speed) || speed === 0) return 0;

      return (seconds / speed) * 360;
    }

    case 'CRotationPerSecondsOrbitSpeed':
      return seconds * Number(value?.Speed ?? value?.speed ?? 0) * 360;

    case 'CPixelsPerSecondOrbitSpeed':
      // The pixel speed only becomes an angle once the radius is known; the
      // caller passes it as `Speed` in degrees per second.
      return seconds * Number(value?.speed ?? value?.Speed ?? 0);

    default:
      return 0;
  }
}

/**
 * Seconds a leg of a two-point move takes.
 *
 * @param {MoveBetweenPointsSpeed | undefined} node `C*MoveBetweenPointsSpeed` node.
 * @param {number} distance Length of the leg, in pixels.
 * @returns {number} Seconds.
 */
export function legDuration(node, distance) {
  if (node === undefined) return 0;

  const value = /** @type {{ Speed?: unknown; speed?: unknown }} */ (node);

  switch (node.__class__) {
    case 'CPixelsPerSecondMoveBetweenPointsSpeed': {
      const speed = Number(value.speed ?? value.Speed);
      return speed > 0 ? distance / speed : 0;
    }

    case 'CLegsPerSecondsMoveBetweenPointsSpeed': {
      const speed = Number(value.Speed ?? value.speed);
      return speed > 0 ? 1 / speed : 0;
    }

    case 'CSecondsPerLegMoveBetweenPointsSpeed': {
      const speed = Number(value.Speed ?? value.speed);
      return speed > 0 ? speed : 0;
    }

    default:
      return 0;
  }
}

/**
 * Scale of a brick a spawner creates.
 *
 * @param {ScaleType | undefined} node `C*Scale` node.
 * @param {{ current?: number; distance?: number; index?: number; count?: number }} [state]
 *   `current` is the scale of the source brick, `distance` the distance
 *   between the two reference points, and `index`/`count` position an
 *   escalating scale.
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

    case 'CEscalatingScale': {
      const first = Number(node['First Scale'] ?? 1);
      const last = Number(node['Last Scale'] ?? first);
      const count = Number(state.count ?? 0);
      const index = Number(state.index ?? 0);

      if (!Number.isFinite(count) || count <= 1 || !Number.isFinite(index)) return first;

      const t = Math.min(1, Math.max(0, index / (count - 1)));

      return first + (last - first) * t;
    }

    case 'CScaleTypeStretched':
    case 'CCurrentScale':
    default:
      return state.current ?? 1;
  }
}

/**
 * Angle a brick faces.
 *
 * @param {FaceAngle | undefined} node `CFaceAngle*` node.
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
