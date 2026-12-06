export function paintSign(canvas,part){
 canvas.width=1024;canvas.height=part.fuelBoard?192:96;
 const ctx=canvas.getContext('2d');
 ctx.fillStyle=part.fuelBoard?'#3e271d':'#f6e5bd';ctx.textAlign='center';ctx.textBaseline='middle';
 ctx.font=part.fuelBoard?'bold 168px system-ui':'bold 77px Georgia';
 ctx.fillText(part.houseBoard||part.fuelBoard?part.label:part.label.split('').join(' '),512,part.fuelBoard?96:49,998);
}
