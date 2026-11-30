import { describe, expect, it } from 'vitest';
import { MAX_UPLOAD_EDGE, fitWithinEdge, prepareUploadFile, uploadProgressLabel } from './photo-upload';

describe('photo upload sizing', () => {
  it('leaves images within the edge limit alone', () => {
    expect(fitWithinEdge(1240, 1700)).toBeNull();
    expect(fitWithinEdge(MAX_UPLOAD_EDGE, 2400)).toBeNull();
  });
  it('scales a 12 MP portrait photo to the edge limit, keeping aspect', () => {
    expect(fitWithinEdge(3024, 4032)).toEqual({ width: 2400, height: 3200 });
  });
  it('scales a 24 MP landscape photo to the edge limit', () => {
    expect(fitWithinEdge(5712, 4284)).toEqual({ width: 3200, height: 2400 });
  });
  it('sends PDFs unchanged without touching the DOM', async () => {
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
