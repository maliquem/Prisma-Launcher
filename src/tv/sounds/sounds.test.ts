import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { MOVE_GAP_MS, parseVolume, playSound, setTvSounds, SETTLE_MS, tvSound } from "./index";

// Web Audio de mentira: anota o que tocou (o tamanho do buffer identifica o arquivo) e o volume.
const played: { length: number; gain: number }[] = [];
const decoded: number[] = [];
class FakeAudio {
  state = "running";
  destination = {};
  decodeAudioData = async (b: ArrayBuffer) => {
    decoded.push(b.byteLength);
    return { length: b.byteLength };
  };
  createGain = () => ({ gain: { value: 1 }, connect: () => {} });
  createBufferSource() {
    let gain: { gain: { value: number } };
    const source = {
      buffer: null as { length: number } | null,
      connect: (g: typeof gain) => ((gain = g), g),
      start: () => void played.push({ length: source.buffer!.length, gain: gain.gain.value }),
    };
    return source;
  }
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
let now = 0;

describe("sons da tela cheia", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("AudioContext", FakeAudio);
    vi.spyOn(performance, "now").mockImplementation(() => now);
    now += 10_000;
    played.length = 0;
  });
  afterEach(() => {
    setTvSounds(null);
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test("o som de foco não empilha: um a cada 60 ms", async () => {
    setTvSounds(100);
    // Um pedido a cada 20 ms por 200 ms: passam os de 0, 60, 120 e 180.
    for (let t = 0; t < 200; t += 20) {
      tvSound("move");
      now += 20;
      await wait(SETTLE_MS + 1);
    }
    expect(MOVE_GAP_MS).toBe(60);
    expect(played).toHaveLength(4);
  });

  test("no mesmo instante toca só o mais importante, no volume escolhido", async () => {
    setTvSounds(25);
    await playSound("open", 100);
    const open = played.pop()!.length;
    tvSound("confirm");
    tvSound("open");
    tvSound("move");
    await wait(SETTLE_MS);
    expect(played).toEqual([{ length: open, gain: 0.25 }]);
  });

  test("fora da tela cheia não toca; o Ouvir toca sempre e os arquivos são lidos uma vez", async () => {
    tvSound("confirm");
    await wait(SETTLE_MS);
    expect(played).toHaveLength(0);
    await playSound("move", 50);
    await playSound("move", 0);
    expect(played).toHaveLength(1);
    expect(decoded).toHaveLength(6);
  });

  test("volume gravado fora de 0 a 100 é aparado e lixo vira o padrão", () => {
    expect([parseVolume("40"), parseVolume("250"), parseVolume("-3"), parseVolume(""), parseVolume("x")]).toEqual([40, 100, 0, 60, 60]);
  });
});
