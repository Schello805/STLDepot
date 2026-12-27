import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import JSZip from '../client/node_modules/jszip/dist/jszip.min.js';
import {
  htmlToCleanText,
  normalizeLicense,
  toAsciiSlicerFilename,
  extractMakerWorldModelId,
  extractPrintablesModelId,
  extractThingiverseModelId,
  extractFileOriginMetadata,
  isPlaceholderDescription
} from '../server/utils/metadataExtractor.js';

describe('metadataExtractor - Origin, MakerWorld & ASCII Slicer Filenames', () => {
  it('transliterates umlauts and special characters to ASCII-safe slicer filenames', () => {
    assert.equal(toAsciiSlicerFilename('Gehäuse_Lüfter_Überdachung.3mf'), 'Gehaeuse_Luefter_Ueberdachung.3mf');
    assert.equal(toAsciiSlicerFilename('Größe & Maße (v2).stl'), 'Groesse_Masse_v2.stl');
    assert.equal(toAsciiSlicerFilename('???', '3mf'), 'model.3mf');
  });

  it('extracts MakerWorld model IDs from URLs and raw IDs', () => {
    assert.equal(extractMakerWorldModelId('https://makerworld.com/de/models/123456-awesome-box'), '123456');
    assert.equal(extractMakerWorldModelId('https://makerworld.com/en/models/987654321#profileId-12'), '987654321');
    assert.equal(extractMakerWorldModelId('654321'), '654321');
    assert.equal(extractMakerWorldModelId('https://printables.com/model/12345'), null);
    assert.equal(extractPrintablesModelId('https://www.printables.com/model/3161-3d-benchy'), '3161');
    assert.equal(extractPrintablesModelId('https://www.printables.com/de/model/98765'), '98765');
    assert.equal(extractThingiverseModelId('https://www.thingiverse.com/thing:1278865'), '1278865');
    assert.equal(extractThingiverseModelId('thing:4242'), '4242');
  });

  it('normalizes Creative Commons & standard licenses cleanly', () => {
    assert.equal(normalizeLicense('Creative Commons Attribution-NonCommercial 4.0'), 'CC BY-NC 4.0');
    assert.equal(normalizeLicense('https://creativecommons.org/licenses/by-sa/3.0/'), 'CC BY-SA 3.0');
    assert.equal(normalizeLicense('CC0 Public Domain'), 'CC0 1.0');
    assert.equal(normalizeLicense('Standard Digital File License'), 'Standard Digital File License');
  });

  it('cleans HTML summaries from MakerWorld into readable paragraphs', () => {
    const cleaned = htmlToCleanText('<p>Hallo &amp; willkommen!</p><ul><li>Kein Support nötig</li><li>PLA 0.2mm</li></ul>');
    assert.ok(cleaned.includes('Hallo & willkommen!'));
    assert.ok(cleaned.includes('• Kein Support nötig'));
    assert.ok(cleaned.includes('• PLA 0.2mm'));
  });

  it('recognizes auto-generated placeholder descriptions vs real user descriptions', () => {
    assert.equal(isPlaceholderDescription(''), true);
    assert.equal(isPlaceholderDescription('Batch-Import: test.3mf'), true);
    assert.equal(isPlaceholderDescription('Automatisch importiert aus: Downloads'), true);
    assert.equal(isPlaceholderDescription('Baugruppe aus Ordner "Box" mit 3 Teilen'), true);
    assert.equal(isPlaceholderDescription('Echte eigene Beschreibung'), false);
  });

  it('extracts MakerWorld model ID from 80-byte STL header ("MW 1.0 554433")', async () => {
    const tmpFile = path.join(os.tmpdir(), `mw_test_${Date.now()}.stl`);
    try {
      const buf = Buffer.alloc(134);
      buf.write('MW 1.0 554433 exported', 0, 'ascii');
      fs.writeFileSync(tmpFile, buf);

      const meta = await extractFileOriginMetadata(tmpFile);
      assert.equal(meta.makerworldModelId, '554433');
      assert.equal(meta.source_url, 'https://makerworld.com/en/models/554433');
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });

  it('extracts Designer, Title, Description, License & MakerWorld ID from 3MF metadata', async () => {
    const tmpFile = path.join(os.tmpdir(), `meta_test_${Date.now()}.3mf`);
    try {
      const zip = new JSZip();
      zip.file('3D/3dmodel.model', `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter">
  <metadata name="Title">Kabelhalter Deluxe</metadata>
  <metadata name="Designer">OssiMaker</metadata>
  <metadata name="Description">&lt;p&gt;Praktischer Halter für Schreibtische.&lt;/p&gt;</metadata>
  <metadata name="License">Creative Commons Attribution-NonCommercial-ShareAlike 4.0</metadata>
  <metadata name="DesignModelId">778899</metadata>
  <resources/>
  <build/>
</model>`);
      const content = await zip.generateAsync({ type: 'nodebuffer' });
      fs.writeFileSync(tmpFile, content);

      const meta = await extractFileOriginMetadata(tmpFile);
      assert.equal(meta.title, 'Kabelhalter Deluxe');
      assert.equal(meta.author, 'OssiMaker');
      assert.equal(meta.description, 'Praktischer Halter für Schreibtische.');
      assert.equal(meta.license, 'CC BY-NC-SA 4.0');
      assert.equal(meta.makerworldModelId, '778899');
      assert.equal(meta.source_url, 'https://makerworld.com/en/models/778899');
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });
});
