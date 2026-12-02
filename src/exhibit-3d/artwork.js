import {
  BoxGeometry, CanvasTexture, Color, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry,
  Sprite, SpriteMaterial, SRGBColorSpace,
} from 'three';

const paperSize = 256;
const paperWidth = 0.90;
const paperAlpha = 0.17;

export function artworkGeometry() {
  return new PlaneGeometry(paperWidth, paperWidth);
}

function createGift(drawing) {
  const group = new Group();
  group.position.set(0.39, -0.39, 0.07);
  const box = new BoxGeometry(0.18, 0.17, 0.16);
  const narrow = new BoxGeometry(0.038, 0.185, 0.177);
  const wide = new BoxGeometry(0.19, 0.185, 0.035);
  const wrap = new MeshStandardMaterial({ color: 0xd9878f, roughness: 0.85 });
  const ribbon = new MeshStandardMaterial({ color: 0xf5dc9e, roughness: 0.8 });
  const gift = new Mesh(box, wrap);
  gift.add(new Mesh(narrow, ribbon), new Mesh(wide, ribbon));
  gift.rotation.y = -0.24;
  group.add(gift);
  const label = document.createElement('canvas'); label.width = 128; label.height = 64;
  const texture = new CanvasTexture(label); texture.colorSpace = SRGBColorSpace;
  const spriteMaterial = new SpriteMaterial({ map: texture, transparent: true, depthTest: true, toneMapped: false });
  const badge = new Sprite(spriteMaterial); badge.position.set(0.12, 0.16, 0.08); badge.scale.set(0.28, 0.14, 1);
  group.add(badge);
  gift.userData.artworkId = badge.userData.artworkId = drawing.id;
  return { group, gift, badge, box, narrow, wide, wrap, ribbon, label, texture, spriteMaterial, count: -1 };
}

export function syncArtworkAppreciation(tile, drawing) {
  tile.drawing = drawing;
  const count = drawing.appreciation?.giftCount ?? 0;
  const gift = tile.gift;
  gift.group.visible = count > 0;
  if (gift.count === count) return;
  gift.count = count;
  const context = gift.label.getContext('2d');
  context.clearRect(0, 0, 128, 64);
  context.fillStyle = '#fff5dc'; context.beginPath(); context.roundRect(4, 4, 120, 56, 26); context.fill();
  context.fillStyle = '#453a35'; context.font = 'bold 40px sans-serif'; context.textAlign = 'center'; context.textBaseline = 'middle';
  context.fillText(String(count), 64, 34);
  gift.texture.needsUpdate = true;
  const kinds = drawing.appreciation?.gifts;
  gift.wrap.color.setHex(kinds?.flower > (kinds?.heart ?? 0) ? 0x9abb8c : kinds?.star > (kinds?.heart ?? 0) ? 0xe7bc60 : 0xd9878f);
}

export function createArtwork(geometry, paintDrawing, drawing, position, rotation, revealAt) {
  const paper = document.createElement('canvas');
  paper.width = paperSize;
  paper.height = paperSize;
  const context = paper.getContext('2d', { willReadFrequently: true });
  paintDrawing(paper, drawing);
  const pixels = context.getImageData(0, 0, paperSize, paperSize).data;
  const hitMask = new Uint8Array(paperSize * paperSize);
  for (let i = 0; i < hitMask.length; i += 1) hitMask[i] = pixels[4 * i + 3];

  const texture = new CanvasTexture(paper);
  texture.colorSpace = SRGBColorSpace;
  const face = new Mesh(geometry, new MeshBasicMaterial({
    map: texture,
    alphaTest: paperAlpha,
    side: DoubleSide,
    toneMapped: false,
  }));
  const shadow = new Mesh(geometry, new MeshBasicMaterial({
    color: 0x122639,
    map: texture,
    transparent: true,
    depthWrite: false,
    opacity: 0.24,
    side: DoubleSide,
    toneMapped: false,
  }));
  shadow.position.set(0.028, -0.043, -0.020);
  shadow.scale.setScalar(1.035);

  const group = new Group();
  group.position.copy(position);
  group.quaternion.copy(rotation);
  group.add(shadow, face);
  face.userData.artworkId = drawing.id;
  const gift = createGift(drawing);
  group.add(gift.group);
  const tile = { drawing, group, face, shadow, texture, hitMask, revealAt, gift };
  syncArtworkAppreciation(tile, drawing);
  return tile;
}

const ivory = new Color(0xffffff);
const glow = new Color(1.27, 1.16, 1.02);

export function updateArtwork(artwork, time, reducedMotion, hovered) {
  const progress = reducedMotion || artwork.revealAt === null ? 1 : Math.max(0, Math.min(1, (time - artwork.revealAt) / 520));
  const spring = 1 - (1 - progress) ** 3;
  const amount = hovered ? 1.043 : 1;
  artwork.group.scale.setScalar((0.61 + 0.39 * spring) * amount);
  artwork.face.material.color.copy(ivory).lerp(glow, Math.max(1 - progress, hovered ? 0.35 : 0));
}

export function artworkHit(artwork, uv) {
  if (!uv) return false;
  const x = Math.min(paperSize - 1, Math.max(0, Math.floor(uv.x * paperSize)));
  const y = Math.min(paperSize - 1, Math.max(0, Math.floor((1 - uv.y) * paperSize)));
  return artwork.hitMask[y * paperSize + x] >= 255 * paperAlpha;
}

export function releaseArtwork(artwork) {
  artwork.group.removeFromParent();
  artwork.face.material.dispose();
  artwork.shadow.material.dispose();
  artwork.texture.dispose();
  artwork.texture.image.width = 1;
  artwork.texture.image.height = 1;
  const gift = artwork.gift;
  for (const resource of [gift.box, gift.narrow, gift.wide, gift.wrap, gift.ribbon, gift.texture, gift.spriteMaterial]) resource.dispose();
  gift.label.width = gift.label.height = 1;
}
