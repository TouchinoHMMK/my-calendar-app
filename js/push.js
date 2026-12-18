// Service Worker とプッシュ通知
import { b64urlToBytes, bytesToB64url, uid } from './util.js';

export async function registerSW() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('sw.js');
  } catch (e) {
    console.warn('SW登録失敗', e);
    return null;
  }
}

export function deviceId() {
  let id = localStorage.getItem('mycal.device');
  if (!id) {
    id = 'dev-' + uid();
    localStorage.setItem('mycal.device', id);
  }
  return id;
}

export function deviceName() {
  const ua = navigator.userAgent;
  if (/iPad|Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows PC';
  if (/Macintosh/.test(ua)) return 'Mac';
  return 'その他の端末';
}

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function enablePush(vapidPublicKey) {
  if (!pushSupported()) {
    throw new Error('このブラウザはプッシュ通知に未対応です。iPhone/iPad は「共有 → ホーム画面に追加」したアプリから開いてください。');
  }
  if (!vapidPublicKey) throw new Error('先に「通知用の鍵」を作成してください');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('通知が許可されませんでした（端末の設定で許可してください）');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    const k = sub.options && sub.options.applicationServerKey;
    if (k && bytesToB64url(new Uint8Array(k)) !== vapidPublicKey) {
      await sub.unsubscribe();
      sub = null;
    }
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(vapidPublicKey) });
  }
  return sub.toJSON();
}

export async function disablePush() {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) await sub.unsubscribe();
}

// VAPID 鍵ペア（web-push と同じ形式）をブラウザ内で生成
export async function generateVapid() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  return { publicKey: bytesToB64url(raw), privateKey: jwk.d };
}

export async function localNotify(title, body, url) {
  if (!('Notification' in window)) throw new Error('通知に未対応のブラウザです');
  if (Notification.permission !== 'granted') {
    const p = await Notification.requestPermission();
    if (p !== 'granted') throw new Error('通知が許可されていません');
  }
  const reg = await navigator.serviceWorker?.ready;
  if (reg) return reg.showNotification(title, { body, icon: 'icons/icon-192.png', data: { url } });
  new Notification(title, { body });
}
