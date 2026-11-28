import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import path from "node:path";

// Compile the capture controls into the disposable gallery extension only.
async function main() {
  const source=await readFile("src/obj-viewer.ts","utf8");
  const cameraControls=`
    let recoveryFlight;
    window.flightGallery = {
      ready() {
        return active?.id?.includes("tarawa") && network?.deck.aircraft.length &&
          active.view.platforms.size && active.view.textures.length && !stream;
      },
      aim(close) {
        const root=active.view.nodes.get("models");
        root.updateWorldMatrix(true,false);
        const target=camera.position.clone().set(...(close ? [0.29,0.24,-0.89] : [0,0.17,0]));
        controls.target.copy(root.localToWorld(target));
        const offset=camera.position.set(...(close ? [0.83,0.30,0.23] : [3.1,2.3,1.53]));
        offset.multiplyScalar(root.matrixWorld.getMaxScaleOnAxis()).add(controls.target);
        camera.setViewOffset(innerWidth,innerHeight,close ? 0 : -innerWidth*0.14,0,innerWidth,innerHeight);
        controls.update();
        draw();
      },
      seekTaxi() {
        cancelAnimationFrame(animationFrame);
        for(let i=0;i<40000;i++) {
          const f=traffic.flights[0];
          if(f?.trip.operation==="recovery" && f.trip.ride && f.leg===f.trip.taxiStart) {
            recoveryFlight=f;
            return true;
          }
          traffic.tick(0.05);
        }
        throw Error("No recovery taxi to the side elevator");
      },
      step(seconds) {
        cancelAnimationFrame(animationFrame);
        animate(previousFrame+seconds*1000);
        cancelAnimationFrame(animationFrame);
        const f=recoveryFlight;
        return {riding:!!f && f.leg===f.trip.ride.leg && f.rideTime>0,doorsClosed:f?.doorStage==="closed"};
      }
    };
  `;
  await build({stdin:{contents:source+cameraControls,loader:"ts",resolveDir:path.resolve("src")},
    bundle:true,minify:true,target:"chrome114",outfile:process.argv[2]});
}
main().catch(error=>{console.error(error);process.exitCode=1;});
