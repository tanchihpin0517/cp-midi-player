import { resolveAssetBase } from "./asset-base";
import { defineElement, setDefaultAssetBase } from "./cp-midi-player";

declare const __MRP_VERSION__: string;

setDefaultAssetBase(resolveAssetBase(import.meta.url, __MRP_VERSION__));
defineElement();

export * from "./cp-midi-player";

declare global {
  interface HTMLElementTagNameMap {
    "cp-midi-player": import("./cp-midi-player").CpMidiPlayerElement;
  }
}
