import { paintSign } from './sign-painter.js';

const canvas=new OffscreenCanvas(1024,96);
self.onmessage=async ({data:{id,part}})=>{
 paintSign(canvas,part);
 const original=canvas.transferToImageBitmap();
 const bitmap=await createImageBitmap(original,{imageOrientation:'flipY'});
 original.close();
 self.postMessage({id,bitmap},[bitmap]);
};
