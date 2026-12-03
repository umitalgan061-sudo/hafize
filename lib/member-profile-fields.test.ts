import {expect,it} from 'vitest';
import {normalizeAccountLabels,normalizeSharedLocation} from './member-profile-fields.ts';
it('normalizes bounded labels and rejects unsafe input',()=>{
 expect(normalizeAccountLabels([' VIP ','Beta','VIP'])).toEqual(['VIP','Beta']);
 expect(normalizeAccountLabels([])).toEqual([]);
 expect(normalizeAccountLabels(['<script>'])).toBeNull();
 expect(normalizeAccountLabels(Array(9).fill('tag'))).toBeNull();
 expect(normalizeAccountLabels(['x'.repeat(33)])).toBeNull();
});
it('rounds device coordinates and accepts a city or withdrawal',()=>{
 expect(normalizeSharedLocation('Yaklaşık koordinat: 39.98765, 32.123456')).toBe('Yaklaşık koordinat: 40.0, 32.1');
 expect(normalizeSharedLocation('Yaklaşık koordinat: 91, 32')).toBeNull();
 expect(normalizeSharedLocation(' Ankara ')).toBe('Ankara');
 expect(normalizeSharedLocation('')).toBe('');
 expect(normalizeSharedLocation('39.98765,32.123456')).toBeNull();
});
