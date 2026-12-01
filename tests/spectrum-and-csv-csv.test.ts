// Regression: CSV exports must not hand a spreadsheet a formula (= + - @, tab, CR) taken from someone else's text.
import { describe, expect, it } from 'vitest';
import { csvCell } from '@/lib/download';
import { toCsv, rows } from '@/lib/friends';
import { issuesCsv } from '@/lib/issue-council';
import { cell, hangarCsv, type Pledge } from '@/lib/hangar';
import { xplorCsv, type XplorRow } from '@/lib/export';
import { member } from './fixtures';

describe('csvCell', () => {
  it.each([
    ['=SUM(1+0)*cmd', "'=SUM(1+0)*cmd"],
    ['+1+1', "'+1+1"],
    ['-2+3', "'-2+3"],
    ['@SUM(1)', "'@SUM(1)"],
    ['\t=1', "'\t=1"],
    ['  =1', "'  =1"],
  ])('neutralises %j', (v, want) => expect(csvCell(v)).toBe(want));
  it('quotes a cell that needs it after neutralising, including a bare CR', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell('\r=1')).toBe(`"'\r=1"`);
    expect(csvCell('a\rb')).toBe('"a\rb"');
    expect(csvCell('a,b')).toBe('"a,b"');
  });
  it('leaves plain text and numbers (negative ones too) alone', () => {
    expect(csvCell('Cutlass Black')).toBe('Cutlass Black');
    expect(csvCell('-5.00')).toBe('-5.00');
    expect(csvCell(-12)).toBe('-12');
    expect(csvCell(110)).toBe('110');
    expect(csvCell(true)).toBe('true');
    expect(csvCell(null)).toBe('');
    expect(csvCell('a-b')).toBe('a-b');
  });
  it('hangar cell is the shared helper', () => expect(cell('=1')).toBe("'=1"));
});

describe('CSV writers', () => {
  it('friends: another member’s display name cannot start a formula', () => {
    const csv = toCsv(rows([member('a', { displayname: '=B2&H2', nickname: '@SUM(1)' })], { 'id-a': { note: 'private note A', tags: ['secret-tag'], firstSeen: 0, lastOnline: null } }));
    expect(csv.split('\n')[1]).toBe("'=B2&H2,'@SUM(1),id-a,offline,,,secret-tag,private note A");
  });
  it('issue council: a reporter’s title cannot start a formula', () => {
    const csv = issuesCsv([{ code: 'STARC-100', title: '=SUM(1+0)*cmd', status: '', contributions: null, rel: ['watched'], updatedAt: 0 } as never]);
    expect(csv.split('\n')[1]!.startsWith("STARC-100,'=SUM(1+0)*cmd,")).toBe(true);
  });
  it('hangar: a nickname cannot start a formula; numbers unchanged', () => {
    const p = { id: '1', name: 'Pack', type: 'ship', value: 110, date: 'x', ships: [], lti: false, insurance: '', warbond: false, giftable: false, meltable: false, nickname: '-1+1' } as unknown as Pledge;
    expect(hangarCsv([p]).split('\n')[1]).toBe("1,Pack,ship,110,x,,false,,false,false,false,,,,,'-1+1");
  });
  it('HangarXPLOR: quoted fields are neutralised too (quotes do not stop a formula)', () => {
    const r = { manufacturer_name: 'Drake', ship_name: '=1+1', lti: false, warbond: false, pledge_id: '9', pledge_name: '@x', pledge_cost: '$45.00 USD', pledge_date: 'd' } as XplorRow;
    expect(xplorCsv([r]).split('\n')[1]).toBe(`"Drake","'=1+1",false,false,9,"'@x","$45.00 USD","d"`);
  });
});
