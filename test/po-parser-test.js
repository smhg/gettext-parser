import { describe, it } from 'node:test';
import assert from 'node:assert';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs';
import * as gettextParser from '../index.js';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const readFile = promisify(fs.readFile);

describe('PO Parser', () => {
  describe('headers', () => {
    it('should detect charset in header', async () => {
      const [po, json] = await Promise.all([
        readFile(path.join(__dirname, 'fixtures/headers-charset.po')),
        readFile(path.join(__dirname, 'fixtures/headers-charset.json'), 'utf8')
      ]);

      const parsed = gettextParser.po.parse(po);

      assert.deepStrictEqual(parsed, JSON.parse(json));
    });

    it('should parse all known headers', async () => {
      const [po, json] = await Promise.all([
        readFile(path.join(__dirname, 'fixtures/headers-known.po')),
        readFile(path.join(__dirname, 'fixtures/headers-known.json'), 'utf8')
      ]);

      const parsed = gettextParser.po.parse(po);

      assert.deepStrictEqual(parsed, JSON.parse(json));
    });
  });

  describe('UTF-8', () => {
    it('should parse', async () => {
      const [po, json] = await Promise.all([
        readFile(path.join(__dirname, 'fixtures/utf8.po')),
        readFile(path.join(__dirname, 'fixtures/utf8-po.json'), 'utf8')
      ]);

      const parsed = gettextParser.po.parse(po);

      assert.deepStrictEqual(parsed, JSON.parse(json));
    });
  });

  describe('UTF-8 as a string', () => {
    it('should parse', async () => {
      const [po, json] = await Promise.all([
        readFile(path.join(__dirname, 'fixtures/utf8.po'), 'utf8'),
        readFile(path.join(__dirname, 'fixtures/utf8-po.json'), 'utf8')
      ]);

      const parsed = gettextParser.po.parse(po);

      assert.deepStrictEqual(parsed, JSON.parse(json));
    });
  });

  describe('Stream input', () => {
    it('should parse', (_, done) => {
      const po = fs.createReadStream(path.join(__dirname, 'fixtures/utf8.po'), {
        highWaterMark: 1 // ensure that any utf-8 sequences will be broken when streaming
      });

      const json = fs.readFileSync(path.join(__dirname, 'fixtures/utf8-po.json'), 'utf8');

      let parsed;

      const stream = po.pipe(gettextParser.po.createParseStream({
        initialTreshold: 800 // home many bytes to cache for parsing the header
      }));

      stream.on('data', data => {
        parsed = data;
      });

      stream.on('end', () => {
        assert.deepStrictEqual(parsed, JSON.parse(json));
        done();
      });
    });
  });

  describe('skipComments', () => {
    const po = [
      '# Catalog',
      'msgid ""',
      'msgstr "Plural-Forms: nplurals=2; plural=(n!=1);\\n"',
      '',
      '# Note',
      '#. Extracted',
      '#: example.js:42',
      '#, fuzzy',
      '#| msgid "Old"',
      'msgctxt "menu"',
      'msgid "Item"',
      'msgid_plural "Items"',
      'msgstr[0] "#1"',
      'msgstr[1] "#2"',
      '',
      '#~ msgid "Removed"',
      '#~ msgstr "Gone"',
      ''
    ].join('\n');

    it('omits only comments, including header and obsolete comments', () => {
      const expected = gettextParser.po.parse(po);
      assert.deepStrictEqual(gettextParser.po.parse(po, { skipComments: false }), expected);
      assert.strictEqual(expected.translations.menu.Item.comments.reference, 'example.js:42');

      delete expected.translations[''][''].comments;
      delete expected.translations.menu.Item.comments;
      delete expected.obsolete[''].Removed.comments;
      assert.deepStrictEqual(gettextParser.po.parse(po, { skipComments: true, validation: true }), expected);
    });

    it('skips comments in the stream while keeping literal # characters', async () => {
      const stream = gettextParser.po.createParseStream({ skipComments: true }, { initialTreshold: 1 });
      stream.write(po.slice(0, 8));
      stream.end(po.slice(8));
      const [parsed] = await stream.toArray();

      assert.strictEqual(Object.hasOwn(parsed.translations.menu.Item, 'comments'), false);
      assert.deepStrictEqual(parsed.translations.menu.Item.msgstr, ['#1', '#2']);
    });
  });

  describe('Latin-13', () => {
    it('should parse', async () => {
      const [po, json] = await Promise.all([
        readFile(path.join(__dirname, 'fixtures/latin13.po')),
        readFile(path.join(__dirname, 'fixtures/latin13-po.json'), 'utf8')
      ]);

      const parsed = gettextParser.po.parse(po);

      assert.deepStrictEqual(parsed, JSON.parse(json));
    });
  });

  describe('parsing errors', () => {
    const invalidKeyError = /Error parsing PO data: Invalid key name/;

    it('should throw (stream with unescaped quote)', (_, done) => {
      const poStream = fs.createReadStream(path.join(__dirname, 'fixtures/error-unescaped-quote.po'), {
        highWaterMark: 1 // ensure that any utf-8 sequences will be broken when streaming
      });

      const stream = poStream.pipe(gettextParser.po.createParseStream({
        initialTreshold: 800 // home many bytes to cache for parsing the header
      }));

      stream.on('error', error => {
        assert.match(error.message, invalidKeyError);
        done();
      });
    });

    it('rejects a "|" that does not belong to a "#|" or "#~|" previous comment', () => {
      const po = [
        'msgid "test"',
        'msgstr "test"',
        '',
        '| no leading "#", so this is not a comment',
        ''
      ].join('\n');

      assert.throws(() => gettextParser.po.parse(po), invalidKeyError);
    });

    it('continues a string on the next line after a trailing backslash, like GNU gettext', () => {
      const po = [
        'msgid "test"',
        'msgstr "Hello\\',
        'World"',
        ''
      ].join('\n');

      assert.strictEqual(gettextParser.po.parse(po).translations[''].test.msgstr[0], 'HelloWorld');
    });

    describe('when validation is disabled', () => {
      const options = { validation: false };

      it('should throw (unescaped quote)', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/error-unescaped-quote.po'));

        assert.throws(() => gettextParser.po.parse(po, options), invalidKeyError);
      });

      it('should throw (double-escaped quote)', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/error-double-escaped-quote.po'));

        assert.throws(() => gettextParser.po.parse(po, options), invalidKeyError);
      });

      it('should not throw (an entry has too few plural forms)', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-too-few-plural-forms.po'));

        assert.doesNotThrow(() => gettextParser.po.parse(po, options));
      });

      it('should not throw (an entry has too many plural forms)', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-too-many-plural-forms.po'));

        assert.doesNotThrow(() => gettextParser.po.parse(po, options));
      });

      it('should not throw (an entry misses "msgid_plural")', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-missing-msgid-plural.po'));

        assert.doesNotThrow(() => gettextParser.po.parse(po, options));
      });

      it('should not throw (an entry misses single "msgstr")', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-missing-msgstr.po'));

        assert.doesNotThrow(() => gettextParser.po.parse(po, options));
      });

      it('should not throw (duplicate entries found in the same context)', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-context-duplicate-entries.po'));

        assert.doesNotThrow(() => gettextParser.po.parse(po, options));
      });

      it('should not throw (an entry with multiple "msgid_plural")', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-redundant-msgid-plural.po'));

        assert.doesNotThrow(() => gettextParser.po.parse(po, options));
      });

      it('should not throw (plural forms without a header entry)', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-missing-header.po'));

        assert.doesNotThrow(() => gettextParser.po.parse(po, options));
      });

      it('should not throw (plural forms without a "Plural-Forms" header)', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-missing-nplurals.po'));

        assert.doesNotThrow(() => gettextParser.po.parse(po, options));
      });

      it('should not throw (plural forms with an invalid "nplurals" value)', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-invalid-nplurals.po'));

        assert.doesNotThrow(() => gettextParser.po.parse(po, options));
      });

      it('should not throw (end-of-line within string)', () => {
        const po = [
          'msgid "multi_line_text"',
          'msgstr "Hello',
          'World"',
          ''
        ].join('\n');

        assert.strictEqual(gettextParser.po.parse(po, options).translations[''].multi_line_text.msgstr[0], 'Hello\nWorld');
      });

      it('should not throw (end-of-file within string)', () => {
        const po = 'msgid "test"\nmsgstr "Hello';

        assert.doesNotThrow(() => gettextParser.po.parse(po, options));
      });
    });

    describe('when validation is enabled', () => {
      const options = { validation: true };

      it('should throw (unescaped quote)', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/error-unescaped-quote.po'));

        assert.throws(() => gettextParser.po.parse(po, options), invalidKeyError);
      });

      it('should throw (double-escaped quote)', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/error-double-escaped-quote.po'));

        assert.throws(() => gettextParser.po.parse(po, options), invalidKeyError);
      });

      it('should throw (an entry has too few plural forms)', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-too-few-plural-forms.po'));

        assert.throws(
          () => gettextParser.po.parse(po, options),
          /Plural forms range error: Expected to find 3 forms but got 2 for entry "o1-1" in "" context\./
        );
      });

      it('should throw (an entry has too many plural forms)', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-too-many-plural-forms.po'));

        assert.throws(
          () => gettextParser.po.parse(po, options),
          /Plural forms range error: Expected to find 2 forms but got 3 for entry "o1-1" in "" context\./
        );
      });

      it('should throw (plural forms without a header entry)', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-missing-header.po'));

        assert.throws(
          () => gettextParser.po.parse(po, options),
          /Plural forms error: entry "o1-1" in "" context has plural forms but no valid "nplurals" value was found in the "Plural-Forms" header\./
        );
      });

      it('should throw (plural forms without a "Plural-Forms" header)', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-missing-nplurals.po'));

        assert.throws(
          () => gettextParser.po.parse(po, options),
          /Plural forms error: entry "o1-1" in "" context has plural forms but no valid "nplurals" value was found in the "Plural-Forms" header\./
        );
      });

      it('should throw (plural forms with an invalid "nplurals" value)', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-invalid-nplurals.po'));

        assert.throws(
          () => gettextParser.po.parse(po, options),
          /Plural forms error: entry "o1-1" in "" context has plural forms but no valid "nplurals" value was found in the "Plural-Forms" header\./
        );
      });

      it('should not throw (no plural forms and no header entry)', () => {
        const po = 'msgid "o1"\nmsgstr "t1"\n';

        assert.doesNotThrow(() => gettextParser.po.parse(po, options));
      });

      it('should throw (an entry misses "msgid_plural")', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-missing-msgid-plural.po'));

        assert.throws(
          () => gettextParser.po.parse(po, options),
          /Translation string range error: Expected 1 msgstr definitions associated with "o1-1" in "" context, found 2\./
        );
      });

      it('should throw (an entry misses single "msgstr")', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-missing-msgstr.po'));

        assert.throws(
          () => gettextParser.po.parse(po, options),
          /Translation string range error: Expected 1 msgstr definitions associated with "o1" in "" context, found 0\./
        );
      });

      it('should accept entries named like a member of Object.prototype', () => {
        for (const msgid of ['constructor', 'toString', '__proto__']) {
          const po = `msgid ""\nmsgstr ""\n\nmsgid "${msgid}"\nmsgstr "x"\n`;
          const { translations } = gettextParser.po.parse(po, options);

          assert.deepEqual(Object.keys(translations['']), ['', msgid]);

          assert.throws(
            () => gettextParser.po.parse(`${po}\nmsgid "${msgid}"\nmsgstr "y"\n`, options),
            new RegExp(`Duplicate msgid error: entry "${msgid}" in "" context has already been declared\\.`)
          );
        }
      });

      it('should throw (duplicate entries found in the same context)', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-context-duplicate-entries.po'));

        assert.throws(
          () => gettextParser.po.parse(po, options),
          /Duplicate msgid error: entry "o1-1" in "c2" context has already been declared\./
        );
      });

      it('should throw (an entry with multiple "msgid_plural")', async () => {
        const po = await readFile(path.join(__dirname, 'fixtures/validate-redundant-msgid-plural.po'));

        assert.throws(
          () => gettextParser.po.parse(po, options),
          /Multiple msgid_plural error: entry "o1-1" in "" context has multiple msgid_plural declarations\./
        );
      });

      it('should throw (end-of-line within string)', () => {
        const po = [
          'msgid "multi_line_text"',
          'msgstr "Hello',
          'World"',
          ''
        ].join('\n');

        assert.throws(() => gettextParser.po.parse(po, options), /End-of-line within string at line 3/);
      });

      it('should throw (end-of-file within string)', () => {
        const po = 'msgid "test"\nmsgstr "Hello';

        assert.throws(() => gettextParser.po.parse(po, options), /End-of-file within string at line 2/);
      });
    });
  });

  describe('prototype pollution', () => {
    it('should not pollute Object.prototype via msgctxt', () => {
      const po = 'msgctxt "__proto__"\nmsgid "polluted"\nmsgstr "yes"\n';

      gettextParser.po.parse(po);

      assert.strictEqual({}.polluted, undefined, 'Object.prototype should not be polluted');
      assert.strictEqual(({}).polluted, undefined, 'Object.prototype should not be polluted');
    });
  });
});
