import { describe, it } from 'node:test';
import assert from 'node:assert';
import { promisify } from 'node:util';
import path from 'node:path';
import { mo } from '../index.js';
import { readFile as fsReadFile } from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const readFile = promisify(fsReadFile);

describe('MO Compiler', () => {
  describe('UTF-8', () => {
    it('should compile', async () => {
      const [json, moData] = await Promise.all([
        readFile(path.join(__dirname, 'fixtures/utf8-po.json'), 'utf8'),
        readFile(path.join(__dirname, 'fixtures/utf8.mo'))
      ]);

      const compiled = mo.compile(JSON.parse(json));

      assert.deepStrictEqual(compiled.toString('utf8'), moData.toString('utf8'));
    });
  });

  describe('Latin-13', () => {
    it('should compile', async () => {
      const [json, moData] = await Promise.all([
        readFile(path.join(__dirname, 'fixtures/latin13-po.json'), 'utf8'),
        readFile(path.join(__dirname, 'fixtures/latin13.mo'))
      ]);

      const compiled = mo.compile(JSON.parse(json));

      assert.strictEqual(compiled.toString('utf8'), moData.toString('utf8'));
    });
  });

  describe('Sorting', () => {
    // without a hash table, GNU gettext finds messages with a binary search
    // (strcmp), so the original strings must be sorted by their bytes
    const readOriginals = (buffer, encoding) => {
      const count = buffer.readUInt32LE(8);
      const offset = buffer.readUInt32LE(12);
      const originals = [];

      for (let i = 0; i < count; i++) {
        const length = buffer.readUInt32LE(offset + i * 8);
        const position = buffer.readUInt32LE(offset + i * 8 + 4);

        originals.push(buffer.toString(encoding, position, position + length));
      }

      return originals;
    };

    it('should sort UTF-8 msgids by bytes', () => {
      const compiled = mo.compile({
        charset: 'utf-8',
        translations: {
          '': {
            '\u{1F600}': { msgid: '\u{1F600}', msgstr: ['smile'] },
            '\uFF08': { msgid: '\uFF08', msgstr: ['parenthesis'] }
          }
        }
      });

      assert.deepStrictEqual(readOriginals(compiled, 'utf8'), ['', '\uFF08', '\u{1F600}']);
    });

    it('should sort non UTF-8 msgids by bytes', () => {
      const compiled = mo.compile({
        charset: 'iso-8859-1',
        translations: {
          '': {
            '\u00FC': { msgid: '\u00FC', msgstr: ['u'] },
            '\u00E9': { msgid: '\u00E9', msgstr: ['e'] }
          }
        }
      });

      assert.deepStrictEqual(readOriginals(compiled, 'latin1'), ['', '\u00E9', '\u00FC']);
    });
  });

  describe('Untranslated entries', () => {
    it('should skip plural entries with an empty first msgstr', async () => {
      const [json, moData] = await Promise.all([
        readFile(path.join(__dirname, 'fixtures/plural-first-empty-po.json'), 'utf8'),
        readFile(path.join(__dirname, 'fixtures/plural-first-empty.mo'))
      ]);

      const compiled = mo.compile(JSON.parse(json));

      assert.deepStrictEqual(compiled, moData);
    });

    it('should keep plural entries with an empty msgstr at another index', async () => {
      const [json, moData] = await Promise.all([
        readFile(path.join(__dirname, 'fixtures/plural-last-empty-po.json'), 'utf8'),
        readFile(path.join(__dirname, 'fixtures/plural-last-empty.mo'))
      ]);

      const compiled = mo.compile(JSON.parse(json));

      assert.deepStrictEqual(compiled, moData);
    });
  });
});
