import { FEATURES, TOUCH, settings } from './config.js';
import { phonePointer } from './phone.js';
import { showToast } from './ui.js';

let tilt = null, neutral = null, listening = false, screenAngle;
const clampSteer = value => Math.max(-1, Math.min(1, value));

export function canTilt() {
 return FEATURES.tiltSteering && phonePointer.matches && isSecureContext && typeof DeviceOrientationEvent === 'function';
}

function readTilt(event) {
 const angle = screen.orientation?.angle ?? window.orientation ?? 0;
 const value = angle === 90 ? event.beta : angle === -90 || angle === 270 ? -event.beta : event.gamma;
 if (!Number.isFinite(value)) return;
 if (angle !== screenAngle) { screenAngle = angle; neutral = null; }
 tilt = value;
 neutral ??= tilt;
}

export async function calibrateTilt() {
 if (!canTilt()) return;
 try {
  if (!listening && DeviceOrientationEvent.requestPermission &&
      await DeviceOrientationEvent.requestPermission() !== 'granted') {
   showToast('Tilt permission was declined. Steering buttons are still available.');
   return;
  }
  if (!listening) {
   window.addEventListener('deviceorientation', readTilt);
   listening = true;
  }
  neutral = tilt;
  showToast('Hold the phone level to calibrate tilt.');
 } catch { showToast('Tilt steering is unavailable. Use the steering buttons.'); }
}

export function localTiltSteer() {
 if (!FEATURES.tiltSteering || !settings.tiltSteering || neutral === null) return 0;
 const delta = tilt - neutral;
 if (Math.abs(delta) <= TOUCH.deadZone) return 0;
 return clampSteer((delta - Math.sign(delta)*TOUCH.deadZone) / TOUCH.tiltRange * settings.tilt * (settings.invert ? -1 : 1));
}

export function syncTouchSettings() {
 document.querySelector('.touch').hidden = !FEATURES.touchControls || !settings.showTouchButtons;
 const root = document.documentElement;
 root.classList.toggle('touch-left-handed', settings.leftHanded === true);
 root.style.setProperty('--touch-size', Math.max(TOUCH.buttonSize, Math.min(TOUCH.maxButtonSize, Number(settings.touchSize)||TOUCH.buttonSize))+'px');
}

export function canVibrate() {
 return FEATURES.haptics && phonePointer.matches && typeof navigator.vibrate === 'function';
}

export function vibrateGame(event) {
 const pattern = TOUCH.vibration[event];
 if (pattern && settings.haptics && canVibrate() && !document.hidden) navigator.vibrate(pattern);
}

window.addEventListener('touchend', () => {
 if(settings.tiltSteering&&canTilt()&&!listening)calibrateTilt();
}, { once:true, passive:true });
