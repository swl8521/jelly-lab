/**
 * What a flowing body is made of: the shared room's blob, and where the
 * lab's clay dials start.
 *
 * One recipe for everybody rather than four dials per client: the dials are
 * the lab's, for finding a feel, and this is the feel that was found. The
 * user asked for a wider body and something more like water, and this is
 * where that landed: on the Moon's floor a blob settles about two thirds the
 * height of the jelly standing beside it and nearly twice as wide - call it
 * a puddle three times wider than it is tall - and holds there.
 *
 * The softness is a factor on compliance, and it is what reads as water
 * rather than as clay: a stiff body that has forgotten its shape still
 * holds whatever shape it has. Five is near the top of the range the lab
 * exposes, and it was measured rather than guessed - volume stays at 0.98
 * of rest and no tetrahedron turns inside out, even landing at twelve units
 * a second. Rest volumes stay rigid: a body that can be squeezed smaller is
 * not softer, it is compressible, and every flowing shape here rests on
 * volume being kept.
 *
 * The yield is zero on purpose, which is to say a blob is always giving a
 * little. Its own weight strains a standing body by only a few percent, so
 * any yield worth the name stops it slumping at all - at a fiftieth it is a
 * slightly squat jelly rather than something that flows. The dial earns its
 * keep in the lab, and on a body somebody is pushing around.
 *
 * It does keep a little memory, which is what stops the flow from being a
 * one-way trip: the lengths creep back toward the ones the body was built
 * with, so a blob squeezed through a dent gathers itself up afterwards.
 *
 * The relaxation rate is left at the world's own 2. At 3 the body is no
 * flatter and a percent of volume goes missing, so faster is not wetter.
 *
 * A blob does not sleep. The memory keeps its rest lengths moving for as
 * long as the floor holds it out of the shape it was built in, so it costs a
 * step for as long as it is in the room, where a jelly standing still costs
 * nothing.
 */
export const FLOW_MEMORY = 0.15;
export const FLOW_YIELD = 0;
export const FLOW_SPREAD = 2;
export const FLOW_SOFTNESS = 5;
