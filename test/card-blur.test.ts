import assert from "node:assert/strict";
import test from "node:test";
import {cardBlur} from "../src/card-blur";
import {cardPixels,hintSize} from "../src/preview-blur";

function silhouette(degrees:number,length=240,beam=40) {
  const width=476,height=308,data=new Uint8Array(width*height*4);
  const c=Math.cos(degrees*Math.PI/180),s=Math.sin(degrees*Math.PI/180);
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    const dx=x+.5-210,dy=y+.5-175;
    if (Math.abs(dx*c+dy*s)<length/2 && Math.abs(dy*c-dx*s)<beam/2)
      data.set([78,14,22,255],4*(y*width+x));
  }
  return {width,height,data};
}

test("aligned cards encode the long axis horizontally and restore the original position",()=>{
  for (const degrees of [-73,-20,0,31,82]) {
    const image=silhouette(degrees),before=image.data.slice();
    const [hash,angle,cx,cy,w,h]=cardBlur(image);
    assert.equal(hash.length,166);
    assert.equal(angle,degrees);
    assert.ok(Math.abs(cx*image.width/1000-210)<1);
    assert.ok(Math.abs(cy*image.height/1000-175)<1);
    assert.ok(Math.abs(w*image.width/1000*14/16-240)<2);
    assert.ok(Math.abs(h*image.height/1000*14/16-40)<2);
    const pixels=cardPixels(hash);
    const alpha=(x:number,y:number)=>pixels[4*(y*hintSize+x)+3];
    assert.ok(alpha(2,2)>180 && alpha(13,13)>180);
    assert.equal(alpha(0,8),0);
    assert.deepEqual(image.data,before);
  }
});

test("round crops stay upright and invisible pixels do not steer or tint the hash",()=>{
  const image=silhouette(36,90,90);
  const card=cardBlur(image);
  assert.equal(card[1],0);
  image.data.set([255,255,255,0]);
  assert.deepEqual(cardBlur(image),card);
  image.data.fill(0);
  assert.equal(cardBlur(image),undefined);
});
