import {
  BoxGeometry, CanvasTexture, CapsuleGeometry, Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, Sprite, SpriteMaterial, SRGBColorSpace, TorusGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const paperSize = 256;
const paperWidth = 0.90;
const paperAlpha = 0.17;

export function artworkGeometry() {
  return new PlaneGeometry(paperWidth, paperWidth);
}

function giftMesh(color, parts, roughness = 0.72) {
  const geometry = parts.length === 1 ? parts[0] : mergeGeometries(parts);
  if (parts.length > 1) for (const part of parts) part.dispose();
  return new Mesh(geometry, new MeshStandardMaterial({ color, roughness }));
}

function giftBox() {
  const model = new Group();
  const box = giftMesh(0xd9878f, [new BoxGeometry(0.18, 0.17, 0.16)]);
  const ribbon = giftMesh(0xf5dc9e, [new BoxGeometry(0.038, 0.185, 0.177), new BoxGeometry(0.19, 0.185, 0.035)]);
  model.add(box, ribbon);
  model.rotation.y = -0.24;
  return model;
}

function chocolateBar() {
  const model = new Group();
  const segments = [new BoxGeometry(0.31, 0.21, 0.047)];
  for (const y of [-0.018, 0.057]) {
    for (const x of [-0.097, 0, 0.097]) {
      segments.push(new BoxGeometry(0.083, 0.062, 0.031).translate(x, y, 0.031));
    }
  }
  model.add(
    giftMesh(0x7b4229, segments, 0.61),
    giftMesh(0xc84c56, [new BoxGeometry(0.325, 0.069, 0.068).translate(0, -0.085, 0.005)]),
    giftMesh(0xffdc89, [new BoxGeometry(0.329, 0.016, 0.073).translate(0, -0.051, 0.005)]),
  );
  model.rotation.set(-0.10, -0.24, 0.18);
  return model;
}

function wrappedCandy() {
  const model = new Group();
  const wrapper = [new CapsuleGeometry(0.069, 0.104, 4, 12).rotateZ(Math.PI / 2)];
  const bands = [];
  for (const side of [-1, 1]) {
    wrapper.push(new CylinderGeometry(0.066, 0.026, 0.078, 6)
      .rotateZ(-side * Math.PI / 2).translate(side * 0.145, 0, 0));
    bands.push(new TorusGeometry(0.067, 0.010, 5, 12).rotateY(Math.PI / 2).translate(side * 0.03, 0, 0));
  }
  model.add(giftMesh(0xf17c9c, wrapper, 0.37), giftMesh(0xffe2a1, bands, 0.45));
  model.rotation.set(0.09, 0.22, -0.19);
  return model;
}

export function createSweet(kind) {
  return kind === 'candy' ? wrappedCandy() : chocolateBar();
}

export function releaseGiftModel(model) {
  for (const mesh of model.children) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  model.removeFromParent();
}

function createGift(group, artworkId) {
  const display = new Group();
  display.position.set(0, -0.42, 0.07);
  group.add(display);
  const label = document.createElement('canvas'); label.width = 128; label.height = 64;
  const texture = new CanvasTexture(label); texture.colorSpace = SRGBColorSpace;
  const spriteMaterial = new SpriteMaterial({ map: texture, transparent: true, depthTest: true, toneMapped: false });
  const badge = new Sprite(spriteMaterial);
  badge.position.set(0.52, 0.18, 0.08);
  badge.scale.set(0.28, 0.14, 1);
  badge.userData.artworkId = artworkId;
  display.add(badge);
  return { display, badge, label, texture, models: new Map(), targets: [], counts: '' };
}

function releaseNameTag(sprite) {
  sprite.removeFromParent();
  const texture = sprite.material.map;
  texture.dispose();
  texture.image.width = texture.image.height = 1;
  sprite.material.dispose();
}

function syncArtworkName(tile, { id, artistName }) {
  if (tile.nameTag?.userData.artistName === artistName) return;
  if (tile.nameTag) releaseNameTag(tile.nameTag);
  tile.nameTag = undefined;
  if (!artistName) return;

  const label = document.createElement('canvas');
  const context = label.getContext('2d');
  const font = '700 52px system-ui, sans-serif';
  context.font = font;
  label.width = Math.min(540, Math.max(148, Math.ceil(context.measureText(artistName).width) + 48));
  label.height = 96;
  context.fillStyle = '#debd78';
  context.beginPath();
  context.roundRect(2, 2, label.width - 4, label.height - 4, 22);
  context.fill();
  context.fillStyle = '#fff6dd';
  context.beginPath();
  context.roundRect(6, 6, label.width - 12, label.height - 12, 18);
  context.fill();
  context.fillStyle = '#382c20';
  context.font = font;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(artistName, label.width / 2, label.height / 2 + 2, label.width - 36);

  const texture = new CanvasTexture(label);
  texture.colorSpace = SRGBColorSpace;
  const sprite = new Sprite(new SpriteMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }));
  sprite.position.set(0, 0.54, 0.07);
  sprite.scale.set(label.width / 570, 0.17, 1);
  sprite.userData.artworkId = id;
  sprite.userData.artistName = artistName;
  tile.group.add(sprite);
  tile.nameTag = sprite;
}

export function syncArtworkAppreciation(tile, drawing) {
  tile.drawing = drawing;
  syncArtworkName(tile, drawing);
  const count = drawing.appreciation?.giftCount ?? 0;
  if (!count && !tile.gift) return;
  const gift = tile.gift ??= createGift(tile.group, drawing.id);
  const { star = 0, flower = 0, heart = 0, chocolate = 0, candy = 0 } = drawing.appreciation?.gifts ?? {};
  const counts = [count, star, flower, heart, chocolate, candy].join(':');
  if (gift.counts === counts) return;
  gift.counts = counts;
  gift.display.visible = count > 0;
  gift.targets = count > 0 ? [gift.badge] : [];
  const visible = [['box', count > chocolate + candy], ['chocolate', chocolate > 0], ['candy', candy > 0]]
    .filter(([, present]) => present).map(([kind]) => kind);
  const positions = visible.length === 3 ? [-0.24, 0.08, 0.43] : visible.length === 2 ? [0.04, 0.43] : [0.39];
  for (const model of gift.models.values()) model.visible = false;
  for (const [index, kind] of visible.entries()) {
    let model = gift.models.get(kind);
    if (!model) {
      model = kind === 'box' ? giftBox() : createSweet(kind);
      for (const mesh of model.children) mesh.userData.artworkId = drawing.id;
      gift.models.set(kind, model);
      gift.display.add(model);
    }
    model.position.x = positions[index];
    model.visible = true;
    gift.targets.push(...model.children);
    if (kind === 'box') model.children[0].material.color.setHex(flower > heart ? 0x9abb8c : star > heart ? 0xe7bc60 : 0xd9878f);
  }
  const context = gift.label.getContext('2d');
  context.clearRect(0, 0, 128, 64);
  context.fillStyle = '#fff5dc'; context.beginPath(); context.roundRect(4, 4, 120, 56, 26); context.fill();
  context.fillStyle = '#453a35'; context.font = 'bold 40px sans-serif'; context.textAlign = 'center'; context.textBaseline = 'middle';
  context.fillText(String(count), 64, 34);
  gift.texture.needsUpdate = true;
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
  const tile = { drawing, group, face, shadow, texture, hitMask, revealAt };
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
  if (artwork.nameTag) releaseNameTag(artwork.nameTag);
  const gift = artwork.gift;
  if (!gift) return;
  for (const model of gift.models.values()) releaseGiftModel(model);
  gift.texture.dispose();
  gift.badge.material.dispose();
  gift.label.width = gift.label.height = 1;
}
