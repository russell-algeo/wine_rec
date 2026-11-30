import { describe, expect, it } from 'vitest';
import { UPLOAD_LIMIT_BYTES, fitWithinEdge, needsShrink, prepareUploadFile, uploadProgressLabel } from './photo-upload';

describe('photo upload sizing', () => {
  it('sends photos that fit the upload limit untouched, however many pixels', () => {
    expect(needsShrink(1.8 * 1024 * 1024)).toBe(false);
    expect(needsShrink(4.1 * 1000 * 1000)).toBe(false);
    expect(needsShrink(UPLOAD_LIMIT_BYTES)).toBe(false);
  });
  it('shrinks only photos over the limit', () => {
    expect(needsShrink(UPLOAD_LIMIT_BYTES + 1)).toBe(true);
    expect(needsShrink(9 * 1024 * 1024)).toBe(true);
  });
  it('leaves images within the edge alone', () => {
    expect(fitWithinEdge(1240, 1700)).toBeNull();
    expect(fitWithinEdge(4032, 3024)).toBeNull();
  });
  it('scales a 48 MP photo to the largest edge, keeping aspect', () => {
    expect(fitWithinEdge(8064, 6048)).toEqual({ width: 4096, height: 3072 });
    expect(fitWithinEdge(6048, 8064, 3200)).toEqual({ width: 2400, height: 3200 });
  });
  it('sends a small PDF unchanged without touching the DOM', async () => {
    const pdf = new File([new Uint8Array([37, 80, 68, 70])], 'list.pdf', { type: 'application/pdf' });
    await expect(prepareUploadFile(pdf)).resolves.toBe(pdf);
  });
});

describe('upload progress label', () => {
  it('describes each phase', () => {
    expect(uploadProgressLabel({ phase: 'preparing', percent: null })).toBe('Preparing photo…');
    expect(uploadProgressLabel({ phase: 'uploading', percent: 42 })).toBe('Uploading photo… 42%');
    expect(uploadProgressLabel({ phase: 'uploading', percent: null })).toBe('Uploading photo…');
    expect(uploadProgressLabel({ phase: 'processing', percent: null })).toBe('Starting analysis…');
    expect(uploadProgressLabel(null)).toBe('Starting analysis…');
  });
});
