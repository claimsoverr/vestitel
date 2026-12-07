function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

export function encodeWavPcm16(
  chunks: readonly Float32Array[],
  sampleRate: number,
  gapSeconds = 0.18
): Blob {
  const nonEmpty = chunks.filter((chunk) => chunk.length > 0);
  const gapSamples = Math.max(0, Math.round(gapSeconds * sampleRate));

  let totalSamples = 0;
  for (let i = 0; i < nonEmpty.length; i++) {
    totalSamples += nonEmpty[i].length;
    if (i < nonEmpty.length - 1) {
      totalSamples += gapSamples;
    }
  }

  const dataByteLength = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let c = 0; c < nonEmpty.length; c++) {
    const chunk = nonEmpty[c];
    for (let i = 0; i < chunk.length; i++) {
      const clamped = Math.max(-1, Math.min(1, chunk[i]));
      const sample = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
      view.setInt16(offset, sample, true);
      offset += 2;
    }
    if (c < nonEmpty.length - 1) {
      offset += gapSamples * 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}
