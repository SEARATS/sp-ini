import {DataTexture,LinearFilter,RepeatWrapping,SRGBColorSpace} from "three";
import {hintSize,previewPixels} from "./preview-blur";

// A placeholder belongs to one loading view. It is never a final texture or an asset ID.
export class TexturePlaceholders {
  private readonly placeholders=new Map<string,DataTexture>();

  get(hash:string) {
    if (!this.placeholders.has(hash)) {
      try {
        const map=new DataTexture(new Uint8Array(previewPixels(hash)),hintSize,hintSize);
        map.colorSpace=SRGBColorSpace;
        map.flipY=true;
        map.wrapS=map.wrapT=RepeatWrapping;
        map.magFilter=map.minFilter=LinearFilter;
        map.needsUpdate=true;
        this.placeholders.set(hash,map);
      } catch { return; } // A bad hint must never block the real texture.
    }
    return this.placeholders.get(hash);
  }

  dispose() {
    for (const map of this.placeholders.values()) map.dispose();
    this.placeholders.clear();
  }
}
