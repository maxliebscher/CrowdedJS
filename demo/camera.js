import { PerspectiveCamera } from 'three';
import { monarchSize } from './flight.js';

export function valleyCamera(aspect) {
  // In landscape the side view of the flower looks diagonally along the
  // panorama. Its far corner must stay inside the depth range as we bank.
  return new PerspectiveCamera(49,aspect,.03,400);
}

// Keep the foreground large on wide displays without seeing past the panorama.
function lens(camera,degrees,horizontal) {
  const fov = Math.min(degrees, 2*Math.atan(horizontal/camera.aspect)*180/Math.PI);
  if (camera.fov!==fov) {
    camera.fov=fov;
    camera.updateProjectionMatrix();
  }
}

export function placeCamera(camera,time,yaw,pitch) {
  lens(camera,49,1.1);
  const x=.135*Math.sin(time*.49)+yaw*.23;
  camera.position.set(x,1.42+.044*Math.sin(time*.61)+pitch*.07,5.2+.11*Math.cos(time*.41));
  camera.lookAt(x*.2+yaw*.38,.87+pitch*.35,0);
}

export function frameView(camera,view,time,subject) {
  const slide=Math.sin(.38*time);
  const portrait=Math.min(1,camera.aspect);
  switch(view) {
    case 'meadow':
      placeCamera(camera,time,0,0);
      break;
    case 'landing': {
      lens(camera,36,.80);
      // The short side of the picture always fits the fully extended wings.
      // Turn slightly towards the flower as the feet reach the petals.
      const {x,y,z,rest}=subject;
      const span=monarchSize*(3.54-1.04*rest);
      const distance=span/(2*portrait*Math.tan(camera.fov*Math.PI/360));
      const bearing=-.22-.16*rest+.03*slide;
      camera.position.set(x+Math.sin(bearing)*distance,y+(.41-.17*rest)*distance,z+Math.cos(bearing)*distance);
      camera.lookAt(x-.005,y-.047+.09*rest,z);
      break;
    }
    case 'wave':
      lens(camera,37,.99);
      camera.position.set(.9+.16*slide,2.7,6.5);
      camera.lookAt(.06,2.07,0);
      break;
    case 'swarm':
      lens(camera,37,.98);
      camera.position.set(-.6+.24*slide,1.25+.045*Math.cos(time*.7),5.18+.1*slide);
      camera.lookAt(-.32,1.62,0);
      break;
    case 'sun': {
      lens(camera,19,.66);
      // Pull back along the sun's azimuth. Keep the near edge of the
      // grass below the frame and the disc inside the narrowest crop.
      const x=-2.2+.62*slide;
      camera.position.set(x,3.8,38+.85*Math.cos(time*.31));
      camera.lookAt(x+4.33-1.98*portrait,7.24,0);
      break;
    }
  }
}
