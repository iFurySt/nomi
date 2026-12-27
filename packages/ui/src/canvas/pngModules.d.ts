declare module "upng-js" {
  const UPNG: {
    crc: { crc(bytes: Uint8Array, offset: number, length: number): number };
    quantize(
      frames: ArrayBuffer[],
      colors: number,
      roundAlpha: boolean,
    ): { plte: { est: { rgba: number } }[] };
    encode(
      frames: ArrayBuffer[],
      width: number,
      height: number,
      colors: number,
    ): ArrayBuffer;
  };
  export default UPNG;
}
declare module "*.wasm?url&inline" {
  const url: string;
  export default url;
}
