const END_PAUSE_SECONDS: Record<string, number> = {
  '.': 0.65,
  '?': 0.8,
  '!': 0.8,
  '…': 1.05,
  ';': 0.3,
  ':': 0.3,
  '—': 0.2,
  '–': 0.2,
  ',': 0.15,
};

export function fitSentencePause(
  wav: Float32Array,
  sentence: string,
  speed: number,
  sampleRate = 24000
): Float32Array {
  const blockSize = 240;
  const numBlocks = Math.floor(wav.length / blockSize);
  if (numBlocks < 3) {
    return wav.slice();
  }

  let peak = 0;
  for (let i = 0; i < wav.length; i++) {
    const amplitude = Math.abs(wav[i]);
    if (amplitude > peak) {
      peak = amplitude;
    }
  }

  const meanSquare = new Float32Array(numBlocks);
  for (let b = 0; b < numBlocks; b++) {
    let energy = 0;
    const start = b * blockSize;
    const end = start + blockSize;
    for (let i = start; i < end; i++) {
      energy += wav[i] * wav[i];
    }
    meanSquare[b] = energy / blockSize;
  }

  const thresholdSq = (0.01 * peak) ** 2;
  const isLoud = (blockIndex: number): boolean => {
    const prev = blockIndex > 0 ? meanSquare[blockIndex - 1] : 0;
    const curr = meanSquare[blockIndex];
    const next = blockIndex < numBlocks - 1 ? meanSquare[blockIndex + 1] : 0;
    return (prev / 2 + curr + next / 2) / 2 > thresholdSq;
  };

  let firstLoud = 0;
  while (firstLoud < numBlocks && !isLoud(firstLoud)) {
    firstLoud++;
  }
  if (firstLoud >= numBlocks) {
    return wav.slice();
  }

  let lastLoud = numBlocks - 1;
  while (lastLoud > firstLoud && !isLoud(lastLoud)) {
    lastLoud--;
  }

  const marginSamples = 1440;
  const sliceStart = Math.max(0, firstLoud * blockSize - marginSamples);
  const sliceEnd = Math.min(wav.length, (lastLoud + 1) * blockSize + marginSamples);
  const trailingPunct = sentence.replace(/["»“”'\s]+$/, '').slice(-1);
  const pauseSeconds = END_PAUSE_SECONDS[trailingPunct] ?? 0.65;
  const padSamples = Math.round((sampleRate * pauseSeconds) / speed);

  const output = new Float32Array(sliceEnd - sliceStart + padSamples);
  output.set(wav.subarray(sliceStart, sliceEnd));
  return output;
}

export function timeStretchWsola(
  input: Float32Array,
  rate: number,
  win = 720,
  tol = 240
): Float32Array {
  if (rate === 1) {
    return input;
  }

  const outputLength = Math.floor(input.length / rate);
  if (outputLength <= 0) {
    return input.subarray(0, 0);
  }

  const hop = win >> 1;
  const hann = new Float32Array(win);
  for (let i = 0; i < win; i++) {
    hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / win);
  }

  const padded = new Float32Array(
    tol + input.length + win + tol + Math.floor(hop * rate) + 1
  );
  padded.set(input, tol);

  const output = new Float32Array(outputLength + win);
  let prevBest = tol;

  for (let frame = 0; frame * hop < outputLength; frame++) {
    const target = tol + Math.round(frame * hop * rate);
    let best = target;

    if (frame > 0) {
      const low = Math.max(0, target - tol);
      const high = target + tol;
      let bestCorrelation = -Infinity;

      for (let candidate = low; candidate <= high; candidate++) {
        let correlation = 0;
        for (let j = 0; j < win; j++) {
          correlation += padded[candidate + j] * padded[prevBest + hop + j];
        }
        if (correlation > bestCorrelation) {
          bestCorrelation = correlation;
          best = candidate;
        }
      }
    }

    const outOffset = frame * hop;
    for (let j = 0; j < win; j++) {
      output[outOffset + j] += padded[best + j] * hann[j];
    }
    prevBest = best;
  }

  return output.subarray(0, outputLength);
}
