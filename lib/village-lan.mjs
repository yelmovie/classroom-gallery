import { isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import { HttpError } from './gallery.mjs';

const PRIVATE_IPV4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/;
const TUNNEL_DEVICE = /^(utun|tun|tap|tailscale|docker|br-)/i;

function ipv4(address) {
  const plain = address?.replace(/^::ffff:/i, '');
  return plain && isIP(plain) === 4 ? plain : null;
}

function ipv4Number(address) {
  return address.split('.').reduce((total, component) => (total << 8) | Number(component), 0);
}

function currentLanNetworks() {
  return Object.entries(networkInterfaces())
    .filter(([name]) => !TUNNEL_DEVICE.test(name))
    .flatMap(([, networks]) => networks ?? [])
    .filter(({ address, family, internal }) => family === 'IPv4' && !internal && PRIVATE_IPV4.test(address));
}

export function villageLanAddress(preferred, bind) {
  const candidates = currentLanNetworks()
    .map(({ address }) => address)
    .filter((address) => ['0.0.0.0', '::', address].includes(bind));
  return candidates.includes(preferred) ? preferred : candidates[0] ?? null;
}

export function requireVillageLan(req) {
  const localAddress = ipv4(req.socket.localAddress);
  const remoteAddress = ipv4(req.socket.remoteAddress);
  const lan = currentLanNetworks().find(({ address }) => address === localAddress);
  const host = req.headers.host;
  const sameDestination = host === `${localAddress}:${req.socket.localPort}` ||
    (req.socket.localPort === 80 && host === localAddress);
  if (lan && remoteAddress && PRIVATE_IPV4.test(remoteAddress) && sameDestination) {
    const mask = ipv4Number(lan.netmask);
    if ((ipv4Number(localAddress) & mask) === (ipv4Number(remoteAddress) & mask)) return;
  }
  throw new HttpError(403, '선생님과 같은 Wi-Fi에 연결하고 3D 마을 QR을 다시 찍어 주세요.');
}
