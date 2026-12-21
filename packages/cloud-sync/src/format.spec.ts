import {
  fromDrawnixDocument,
  isValidDrawnixDocument,
  parseDrawnixDocument,
  serializeAsDrawnixJSON,
  sha256Hex,
  toDrawnixDocument,
} from './format';
import { serializeAsJSON } from '../../drawnix/src/data/json';
import { AppValue } from './ports';

const sampleValue = {
  children: [{ id: 'node-1', type: 'mind', children: [] }],
  viewport: { zoom: 1.25, offsetX: 10, offsetY: 20 },
  theme: { themeColorMode: 'default' },
} as unknown as AppValue;

describe('format', () => {
  it('matches the upstream .drawnix serialization shape', () => {
    const upstream = JSON.parse(
      serializeAsJSON({
        children: sampleValue.children,
        viewport: sampleValue.viewport,
        theme: sampleValue.theme,
      } as any)
    );
    const local = toDrawnixDocument(sampleValue);
    expect(local).toEqual(upstream);
    expect(JSON.parse(serializeAsDrawnixJSON(sampleValue))).toEqual(upstream);
  });

  it('round trips document data', () => {
    const document = toDrawnixDocument(sampleValue);
    expect(isValidDrawnixDocument(document)).toBe(true);
    expect(fromDrawnixDocument(document)).toEqual(sampleValue);
    expect(parseDrawnixDocument(JSON.stringify(document))).toEqual(sampleValue);
  });

  it('rejects invalid document data', () => {
    expect(isValidDrawnixDocument({ type: 'other' })).toBe(false);
    expect(() => parseDrawnixDocument({ type: 'drawnix', elements: [] })).toThrow('invalid file');
  });

  it('computes a stable sha256 digest', async () => {
    const first = await sha256Hex('drawnix');
    const second = await sha256Hex('drawnix');
    expect(first).toBe(second);
    expect(first).toHaveLength(64);
  });
});
