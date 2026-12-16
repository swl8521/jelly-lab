import type { Creature, Leg } from "./creatures";
interface Spot { x: number; y: number; z: number }
export const WOBBLE: readonly [number, number];
export const TAPER_MS: number;
export function roll(seed: number, index: number): number;
export function slerp(a: Spot, b: Spot, t: number): Spot;
export function legAt(one: Creature, now: number): Leg | null;
export function creatureAt(one: Creature, now: number): Spot;
