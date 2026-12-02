declare module "spectral.js" {
  export class Color {
    constructor(value: string | number[]);
    readonly R: number[];
    readonly KS: number[];
    readonly lRGB: number[];
    readonly luminance: number;
  }
  export function mix(...colors: [Color, number][]): Color;
}
