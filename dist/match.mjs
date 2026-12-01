export const rate = 16000;
export const frameSize = 512;
export const hop = 256;
const window = Float64Array.from({ length: frameSize }, (_, i) =>
  0.5 - 0.5 * Math.cos(2 * Math.PI * i / (frameSize - 1)));
const order = Array.from({ length: frameSize }, (_, i) =>
  parseInt(i.toString(2).padStart(9, "0").split("").reverse().join(""), 2));

export function feature(samples) {
  const mean = samples.reduce((sum, value) => sum + value, 0) / frameSize;
  const energy = samples.reduce((sum, value) => sum + (value - mean) ** 2, 0);
  const output = new Float64Array(frameSize / 2);
  if (energy < frameSize * 0.002 ** 2) return output;
  const real = Float64Array.from(order, i => (samples[i] - mean) * window[i]);
  const imag = new Float64Array(frameSize);
  for (let width = 2; width <= frameSize; width *= 2) {
    for (let offset = 0; offset < width / 2; offset++) {
      const angle = -2 * Math.PI * offset / width;
      const cosine = Math.cos(angle);
      const sine = Math.sin(angle);
      for (let left = offset; left < frameSize; left += width) {
        const right = left + width / 2;
        const r = real[right] * cosine - imag[right] * sine;
        const j = real[right] * sine + imag[right] * cosine;
        real[right] = real[left] - r;
        imag[right] = imag[left] - j;
        real[left] += r;
        imag[left] += j;
      }
    }
  }
  for (let i = 0; i < output.length; i++) output[i] = Math.hypot(real[i + 1], imag[i + 1]);
  const norm = Math.hypot(...output);
  return output.map(value => value / norm);
}

export function referenceFeatures(samples) {
  const frames = [];
  for (let i = 0; i + frameSize <= samples.length; i += hop) {
    frames.push(feature(samples.subarray(i, i + frameSize)));
  }
  const active = frames.map((frame, i) => frame.some(Boolean) ? i : -1).filter(i => i >= 0);
  if (active.length < 3) throw new Error("Choose a clip with at least 0.1 seconds of clear sound.");
  return frames.slice(active[0], active.at(-1) + 1);
}

export function similarity(reference, recent) {
  return reference.reduce((sum, frame, i) =>
    sum + frame.reduce((dot, value, j) => dot + value * recent[i][j], 0), 0) / reference.length;
}
