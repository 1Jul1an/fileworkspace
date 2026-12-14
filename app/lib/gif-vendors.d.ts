declare module 'gifsicle-wasm-browser' {
  const gifsicle: { run(options: {input: {file: Blob | ArrayBuffer; name: string}[]; command: string[]; isStrict?: boolean}): Promise<File[]> };
  export default gifsicle;
}
declare module 'gifenc' {
  export function quantize(data: Uint8Array | Uint8ClampedArray, maxColors: number, options?: {format?: 'rgba4444'|'rgb565'; oneBitAlpha?: boolean}): number[][];
  export function applyPalette(data: Uint8Array | Uint8ClampedArray,palette:number[][],format?: 'rgba4444'|'rgb565'):Uint8Array;
  export function GIFEncoder():{writeFrame(data:Uint8Array,w:number,h:number,options:{palette:number[][];delay:number;repeat?:number;transparent?:boolean;transparentIndex?:number;dispose?:number}):void;finish():void;bytes():Uint8Array};
}
