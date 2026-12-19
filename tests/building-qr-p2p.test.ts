import { describe, expect, it } from 'vitest';
import {
  calculateElectricalLineModule,
  calculateFacadeModule,
  calculateFinishingModule,
  calculatePipeDuctModule,
  calculateRoofModule,
  calculateWallThermalSp50,
} from '../src/core/field/buildingModules';
import { generateQrMatrix, qrMatrixToSvgDataUrl } from '../src/infrastructure/p2p/qrCode';
import { ChunkReassembler, chunkBytesForTransfer, decodeCompactSignal, encodeCompactSignal } from '../src/infrastructure/p2p/webrtcSync';
import { sha256Hex } from '../src/infrastructure/media/imageCompression';

describe('Stage 6 building modules (including SP 50 thermal), QR generator, and WebRTC P2P protocol', () => {
  it('computes roof, facade, finishing, MEP, electrics, and SP 50 thermal resistance + dew point', () => {
    const roof = calculateRoofModule({
      buildingWidthM: 10, roofLengthM: 12, pitchDeg: 30, eaveOverhangM: 0.6, rafterStepM: 0.6, purlinStepM: 0.35,
    });
    expect(roof.rafterLenM).toBeCloseTo(5.6 / Math.cos(Math.PI / 6), 3);
    expect(roof.totalRaftersCount).toBe(42);

    const facade = calculateFacadeModule({ grossAreaM2: 300, openingsM2: 50, insulationThickMm: 100 });
    expect(facade.netAreaM2).toBe(250);
    expect(facade.insulationVolM3).toBeCloseTo(25, 3);

    const finish = calculateFinishingModule({ areaM2: 36, tileWidthMm: 600, tileHeightMm: 600, wastePercent: 10 });
    expect(finish.tilesCount).toBe(110); // 36*1.1 / 0.36 = 110

    const mep = calculatePipeDuctModule({ medium: 'water', flowRateValue: 3.6, diameterMm: 40 });
    expect(mep.velocityMS).toBeCloseTo(0.796, 2);
    expect(mep.passesVelocity).toBe(true);

    const elec = calculateElectricalLineModule({ powerKW: 15, phases: 3, lengthM: 50, crossSectionMm2: 6, conductor: 'copper' });
    expect(elec.currentA).toBeGreaterThan(20);
    expect(elec.passesDrop).toBe(true);

    const thermal = calculateWallThermalSp50({
      layers: [
        { name: 'Газобетон D500', thicknessMm: 300, lambdaWMK: 0.14 },
        { name: 'Минвата', thicknessMm: 100, lambdaWMK: 0.042 },
      ],
      tempInsideC: 20, tempOutsideC: -28, relHumidityInsidePct: 55, requiredRM2KW: 3.2,
    });
    // R0 = 1/8.7 + 0.3/0.14 + 0.1/0.042 + 1/23 = 0.1149 + 2.1429 + 2.3810 + 0.0435 = 4.68 m2*C/W
    expect(thermal.rTotal).toBeCloseTo(4.68, 2);
    expect(thermal.passesR).toBe(true);
    expect(thermal.noSurfaceCondensation).toBe(true);
    expect(thermal.dewPointC).toBeCloseTo(10.7, 0);
  });

  it('generates valid QR Model 2 matrix with finder patterns and SVG output', () => {
    const qr = generateQrMatrix('EOP1:test-payload-for-local-webrtc-sync-between-iphone-and-pc');
    expect(qr.size).toBeGreaterThanOrEqual(21);
    // Check top-left 7x7 finder outer ring corners are dark (true)
    expect(qr.modules[0][0]).toBe(true);
    expect(qr.modules[0][6]).toBe(true);
    expect(qr.modules[6][0]).toBe(true);
    expect(qr.modules[6][6]).toBe(true);
    expect(qr.modules[1][1]).toBe(false);
    expect(qr.modules[3][3]).toBe(true);
    // Check bottom-left dark module at (size - 8, 8)
    expect(qr.modules[qr.size - 8][8]).toBe(true);

    const svgUrl = qrMatrixToSvgDataUrl(qr);
    expect(svgUrl.startsWith('data:image/svg+xml')).toBe(true);
  });

  it('encodes/decodes compact WebRTC SDP tokens and reassembles SHA-256 verified file chunks', async () => {
    const sampleSdp = [
      'v=0',
      'o=- 123 2 IN IP4 127.0.0.1',
      's=-',
      't=0 0',
      'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
      'a=ice-ufrag:AbCd12',
      'a=ice-pwd:SecretIcePassword123456',
      'a=fingerprint:sha-256 AA:BB:CC:DD:EE:FF',
      'a=setup:actpass',
      'a=candidate:1 1 udp 2122260223 192.168.1.42 54321 typ host generation 0',
    ].join('\r\n');

    const token = encodeCompactSignal('offer', sampleSdp);
    expect(token.startsWith('EOP1:')).toBe(true);
    expect(token.length).toBeLessThan(350); // easily fits in a crisp QR code

    const decoded = decodeCompactSignal(token);
    expect(decoded.type).toBe('offer');
    expect(decoded.sdp).toContain('a=ice-ufrag:AbCd12');
    expect(decoded.sdp).toContain('192.168.1.42 54321 typ host');

    const payload = new Uint8Array(40000);
    for (let i = 0; i < payload.length; i += 1) payload[i] = i % 251;
    const chunks = chunkBytesForTransfer(payload, 16384);
    expect(chunks.length).toBe(3);

    const rx = new ChunkReassembler();
    rx.setHeader({
      kind: 'meta',
      fileName: 'project-test.zip',
      totalBytes: payload.length,
      totalChunks: chunks.length,
      sha256: await sha256Hex(payload),
    });
    for (const ch of chunks) rx.pushChunk(ch);
    expect(rx.isComplete()).toBe(true);
    const done = await rx.finalize();
    expect(done.fileName).toBe('project-test.zip');
    expect(new Uint8Array(await done.blob.arrayBuffer())).toEqual(payload);
  });
});
