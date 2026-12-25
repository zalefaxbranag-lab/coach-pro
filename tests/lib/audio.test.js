// @ts-check
// Une note vocale enregistrée sur Android doit se lire sur l'iPhone d'en face : l'AAC passe tel quel, l'Opus part en WAV.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { playAlone, readable, unreadable, wav } from "../../src/lib/audio.js";

const G = /** @type {any} */ (globalThis);
afterEach(() => { delete G.OfflineAudioContext; });

test("wav : l'en-tête que tous les lecteurs attendent, une seule voie, des valeurs qui ne débordent pas", async () => {
  const b = wav([Float32Array.of(0, 1, -1, 2), Float32Array.of(0, 0, -1, 2)], 16000), d = new DataView(await b.arrayBuffer());
  const word = (/** @type {number} */ at) => String.fromCharCode(...[0, 1, 2, 3].map(i => d.getUint8(at + i)));
  assert.equal(b.type, "audio/wav");
  assert.deepEqual([word(0), word(8), word(12), word(36)], ["RIFF", "WAVE", "fmt ", "data"]);
  assert.deepEqual([d.getUint32(4, true), d.getUint16(20, true), d.getUint16(22, true), d.getUint32(24, true), d.getUint32(28, true), d.getUint16(32, true), d.getUint16(34, true), d.getUint32(40, true)],
    [44, 1, 1, 16000, 32000, 2, 16, 8]);
  assert.deepEqual([0, 1, 2, 3].map(i => d.getInt16(44 + i * 2, true)), [0, 16384, -32767, 32767]);
});

test("readable : l'AAC d'un iPhone ou d'un Android récent ne change pas, sans le détail du codec", async () => {
  for (const type of ["audio/mp4", "audio/mp4;codecs=mp4a.40.2"]) {
    const b = await readable(new Blob([Uint8Array.of(1, 2, 3)], { type }));
    assert.equal(b.type, "audio/mp4");
    assert.deepEqual([...new Uint8Array(await b.arrayBuffer())], [1, 2, 3]);
  }
});

test("readable : l'Opus de Chrome part en WAV, même rangé dans un fichier mp4", async () => {
  /** @type {number[][]} */ const asked = [];
  G.OfflineAudioContext = class {
    constructor(/** @type {number} */ ways, /** @type {number} */ n, /** @type {number} */ rate) { asked.push([ways, n, rate]); }
    async decodeAudioData() { return { length: 3, numberOfChannels: 1, getChannelData: () => Float32Array.of(0, 0.5, -0.5) }; }
  };
  for (const type of ["audio/mp4;codecs=opus", "audio/webm;codecs=opus", "audio/ogg;codecs=opus"]) {
    const b = await readable(new Blob([Uint8Array.of(9)], { type }));
    assert.deepEqual([b.type, b.size], ["audio/wav", 50]);
  }
  assert.deepEqual(asked[0], [1, 1, 16000]);
});

test("readable : un navigateur qui ne sait pas relire le son l'envoie tel quel, sans rien perdre", async () => {
  const b = new Blob([Uint8Array.of(7, 7)], { type: "audio/webm;codecs=opus" });
  assert.equal(await readable(b), b, "pas d'OfflineAudioContext");
  G.OfflineAudioContext = class { async decodeAudioData() { throw new Error("EncodingError"); } };
  assert.equal(await readable(b), b, "décodage refusé");
});

test("un seul son à la fois ; un son illisible se dit, un toucher refusé non", async () => {
  const el = () => { const o = { playing: false, play: async () => { o.playing = true; }, pause: () => { o.playing = false; } }; return o; };
  const a = el(), b = el();
  await playAlone(/** @type {any} */ (a));
  await playAlone(/** @type {any} */ (b));
  assert.deepEqual([a.playing, b.playing], [false, true]);
  assert.deepEqual([unreadable({ name: "NotSupportedError" }), unreadable({ code: 4 }), unreadable({ name: "NotAllowedError" }), unreadable(null)], [true, true, false, false]);
});
