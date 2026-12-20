import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from '../client/node_modules/jszip/dist/jszip.min.js';
import { analyze3MFColors, extractSlotsFromPaintColor } from '../server/utils/geometryCalculator.js';

function makeSimpleModelXml(trianglesXml, extraResources = '', objectAttrs = '') {
  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">
  <resources>
    ${extraResources}
    <object id="1" type="model" ${objectAttrs}>
      <mesh>
        <vertices>
          <vertex x="0" y="0" z="0"/>
          <vertex x="10" y="0" z="0"/>
          <vertex x="0" y="10" z="0"/>
          <vertex x="0" y="0" z="10"/>
        </vertices>
        <triangles>
          ${trianglesXml}
        </triangles>
      </mesh>
    </object>
  </resources>
  <build><item objectid="1"/></build>
</model>`;
}

describe('3MF Color Analysis (analyze3MFColors)', () => {
  it('extracts slots from Bambu/Orca paint_color strings accurately', () => {
    assert.deepEqual(extractSlotsFromPaintColor('4'), [1]);
    assert.deepEqual(extractSlotsFromPaintColor('8'), [2]);
    assert.deepEqual(extractSlotsFromPaintColor('0C'), [3]);
    assert.deepEqual(extractSlotsFromPaintColor('1C'), [4]);
    assert.deepEqual(extractSlotsFromPaintColor('4C'), [7]);
    assert.deepEqual(extractSlotsFromPaintColor('8C'), [9]);
  });

  it('detects single-color 3MF even when 4 AMS slots are configured in project_settings.config', async () => {
    const zip = new JSZip();
    zip.file('Metadata/project_settings.config', JSON.stringify({
      filament_colour: ['#FFFFFF', '#FF0000', '#00FF00', '#0000FF']
    }));
    zip.file('3D/3dmodel.model', makeSimpleModelXml(`
      <triangle v1="0" v2="1" v3="2"/>
      <triangle v1="0" v2="1" v3="3"/>
    `));

    const result = await analyze3MFColors(zip);
    assert.equal(result.isMultiColor, false);
    assert.equal(result.colorCount, 1);
    assert.deepEqual(result.colors, ['#ffffff']);
  });

  it('detects multicolor 3MF from Bambu/Orca paint_color triangles (3 used colors out of 4 AMS slots)', async () => {
    const zip = new JSZip();
    zip.file('Metadata/project_settings.config', JSON.stringify({
      filament_colour: ['#FFFFFF', '#FF0000', '#00FF00', '#0000FF']
    }));
    zip.file('3D/3dmodel.model', makeSimpleModelXml(`
      <triangle v1="0" v2="1" v3="2"/>
      <triangle v1="0" v2="1" v3="3" paint_color="8"/>
      <triangle v1="1" v2="2" v3="3" paint_color="0C"/>
    `));

    const result = await analyze3MFColors(zip);
    assert.equal(result.isMultiColor, true);
    assert.equal(result.colorCount, 3);
    assert.deepEqual(result.colors.sort(), ['#00ff00', '#ff0000', '#ffffff']);
  });

  it('uses slice_info.config used_g > 0 to ignore unused AMS filaments', async () => {
    const zip = new JSZip();
    zip.file('Metadata/project_settings.config', JSON.stringify({
      filament_colour: ['#FFFFFF', '#FF0000', '#00FF00', '#0000FF']
    }));
    zip.file('Metadata/slice_info.config', `
      <config>
        <plate>
          <filament id="1" type="PLA" color="#FFFFFF" used_m="5.2" used_g="15.4"/>
          <filament id="2" type="PLA" color="#FF0000" used_m="0" used_g="0"/>
          <filament id="3" type="PLA" color="#00FF00" used_m="2.1" used_g="6.3"/>
          <filament id="4" type="PLA" color="#0000FF" used_m="0" used_g="0"/>
        </plate>
      </config>
    `);
    zip.file('3D/3dmodel.model', makeSimpleModelXml(`<triangle v1="0" v2="1" v3="2"/>`));

    const result = await analyze3MFColors(zip);
    assert.equal(result.isMultiColor, true);
    assert.equal(result.colorCount, 2);
    assert.deepEqual(result.colors.sort(), ['#00ff00', '#ffffff']);
  });

  it('detects single-color sliced 3MF in slice_info.config when only 1 filament has used_g > 0', async () => {
    const zip = new JSZip();
    zip.file('Metadata/slice_info.config', `
      <config>
        <plate>
          <filament id="1" type="PLA" color="#38BDF8" used_m="10.0" used_g="30.0"/>
          <filament id="2" type="PLA" color="#EF4444" used_m="0" used_g="0"/>
        </plate>
      </config>
    `);
    zip.file('3D/3dmodel.model', makeSimpleModelXml(`<triangle v1="0" v2="1" v3="2"/>`));

    const result = await analyze3MFColors(zip);
    assert.equal(result.isMultiColor, false);
    assert.equal(result.colorCount, 1);
    assert.deepEqual(result.colors, ['#38bdf8']);
  });

  it('detects single-color standard 3MF even when colorgroup defines multiple unused colors', async () => {
    const zip = new JSZip();
    const colorGroup = `
      <m:colorgroup id="2">
        <m:color color="#112233FF"/>
        <m:color color="#AABBCCFF"/>
        <m:color color="#FF0000FF"/>
      </m:colorgroup>
    `;
    zip.file('3D/3dmodel.model', makeSimpleModelXml(`
      <triangle v1="0" v2="1" v3="2" pid="2" p1="0"/>
      <triangle v1="0" v2="1" v3="3" pid="2" p1="0"/>
    `, colorGroup));

    const result = await analyze3MFColors(zip);
    assert.equal(result.isMultiColor, false);
    assert.equal(result.colorCount, 1);
    assert.deepEqual(result.colors, ['#112233']);
  });

  it('detects multicolor standard 3MF when multiple colors from colorgroup are referenced', async () => {
    const zip = new JSZip();
    const colorGroup = `
      <m:colorgroup id="2">
        <m:color color="#112233FF"/>
        <m:color color="#AABBCCFF"/>
        <m:color color="#FF0000FF"/>
      </m:colorgroup>
    `;
    zip.file('3D/3dmodel.model', makeSimpleModelXml(`
      <triangle v1="0" v2="1" v3="2" pid="2" p1="0"/>
      <triangle v1="0" v2="1" v3="3" pid="2" p1="2"/>
    `, colorGroup));

    const result = await analyze3MFColors(zip);
    assert.equal(result.isMultiColor, true);
    assert.equal(result.colorCount, 2);
    assert.deepEqual(result.colors.sort(), ['#112233', '#ff0000']);
  });

  it('detects multicolor 3MF when model_settings.config assigns distinct extruders to parts', async () => {
    const zip = new JSZip();
    zip.file('Metadata/project_settings.config', JSON.stringify({
      filament_colour: ['#FFFFFF', '#000000', '#FF0000', '#0000FF']
    }));
    zip.file('Metadata/model_settings.config', `
      <config>
        <object id="1">
          <part id="10"><metadata key="extruder" value="1"/></part>
          <part id="11"><metadata key="extruder" value="3"/></part>
        </object>
      </config>
    `);
    zip.file('3D/3dmodel.model', makeSimpleModelXml(`<triangle v1="0" v2="1" v3="2"/>`));

    const result = await analyze3MFColors(zip);
    assert.equal(result.isMultiColor, true);
    assert.equal(result.colorCount, 2);
    assert.deepEqual(result.colors.sort(), ['#ff0000', '#ffffff']);
  });

  it('returns 1 color and isMultiColor=false for plain geometry-only 3MF', async () => {
    const zip = new JSZip();
    zip.file('3D/3dmodel.model', makeSimpleModelXml(`<triangle v1="0" v2="1" v3="2"/>`));

    const result = await analyze3MFColors(zip);
    assert.equal(result.isMultiColor, false);
    assert.equal(result.colorCount, 1);
    assert.deepEqual(result.colors, []);
  });
});
