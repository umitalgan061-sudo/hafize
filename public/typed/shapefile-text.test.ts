import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {inflateRawSync} from 'node:zlib';
import {prjName,readDbf,readShpHeader,shapefileZipText} from './shapefile-text.ts';

// Written with pyshp 2: a TUREF TM30 parcel layer whose .dbf is in Windows-1254 with a .cpg, and a WGS 84 point
// layer in UTF-8 with no .prj, zipped together.
const zip=new Uint8Array(readFileSync(new URL('../../tests/fixtures/shapefile-katmanlar.zip',import.meta.url)));
const inflate=async(b:Uint8Array)=>new Uint8Array(inflateRawSync(b));

describe('zipped shapefile as text',()=>{
 it('reads geometry type, extent, CRS, fields and rows with Turkish letters from both layers',async()=>{
  const text=(await shapefileZipText(zip,inflate))!;
  expect(text).toContain('Katman: parseller (shapefile)');
  expect(text).toContain('Geometri türü: Poligon');
  expect(text).toContain('Kapsam: x 744000 – 744300, y 4426000 – 4426100');
  expect(text).toContain('Koordinat sistemi: TUREF_TM30');
  expect(text).toContain('Nesne sayısı: 2');
  expect(text).toContain('Alanlar (4): ADA (C10), PARSEL (N6), MAHALLE (C40), ALAN (N12,2)');
  expect(text).toContain('123\t4\tKızılay Çiğdem Şükrü\t10000.50');
  expect(text).toContain('windows-1254');
  expect(text).toContain('Katman: noktalar (shapefile)');
  expect(text).toContain('Geometri türü: Nokta');
  expect(text).toContain('Güvenpark');
  expect(text).toContain('.prj dosyası yok');
 });
 it('returns null for a zip without a shapefile and refuses broken headers',async()=>{
  expect(await shapefileZipText(new Uint8Array([1,2,3]),inflate)).toBeNull();
  expect(readShpHeader(new Uint8Array(100))).toBeNull();
  expect(readDbf(new Uint8Array(10))).toBeNull();
  expect(prjName('GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984"]]')).toBe('GCS_WGS_1984');
  expect(prjName('garbage')).toBe('');
 });
});
