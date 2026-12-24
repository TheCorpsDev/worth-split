import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock('../src/db/pool.js', () => ({ pool: { query: queryMock, connect: vi.fn() } }));
vi.mock('../src/auth.js', () => ({ requireAuth: async (request: { userId: string }) => { request.userId = '00000000-0000-4000-8000-000000000002'; } }));

import { registerOperationRoutes } from '../src/routes/operations.js';
import { csvAmount, csvText, movementsCsv, toCsv } from '../src/services/csvExport.js';

describe('csv cells', () => {
  it('writes cents as a decimal comma without thousands separators', () => {
    expect(csvAmount('0')).toBe('0,00');
    expect(csvAmount('5')).toBe('0,05');
    expect(csvAmount('-5')).toBe('-0,05');
    expect(csvAmount('123456')).toBe('1234,56');
    expect(csvAmount('-123456789012345678')).toBe('-1234567890123456,78');
    expect(csvAmount(100n)).toBe('1,00');
  });

  it('quotes cells that contain the separator, quotes or line breaks', () => {
    expect(csvText('Affitto')).toBe('Affitto');
    expect(csvText('a;b')).toBe('"a;b"');
    expect(csvText('dice "ciao"')).toBe('"dice ""ciao"""');
    expect(csvText('riga 1\nriga 2')).toBe('"riga 1\nriga 2"');
    expect(csvText(null)).toBe('');
  });

  it('neutralises text a spreadsheet would run as a formula', () => {
    expect(csvText('=SOMMA(A1:A9)')).toBe("'=SOMMA(A1:A9)");
    expect(csvText('+39 333 1234567')).toBe("'+39 333 1234567");
    expect(csvText('-cmd|calc')).toBe("'-cmd|calc");
    expect(csvText('@SUM(1)')).toBe("'@SUM(1)");
    expect(csvText('\t=1+1')).toBe("'\t=1+1");
    expect(csvText('=HYPERLINK("http://x";"y")')).toBe('"\'=HYPERLINK(""http://x"";""y"")"');
    expect(csvText('Rata = 100')).toBe('Rata = 100');
  });

  it('starts with a byte-order mark and ends lines with CRLF', () => {
    const text = toCsv(['A', 'B'], [['1', '2']]);
    expect(text.startsWith('\uFEFF')).toBe(true);
    expect(text).toBe('\uFEFFA;B\r\n1;2\r\n');
  });

  it('builds one line per movement with Italian labels', () => {
    const text = movementsCsv([{ day: '21/12/2026', time: '10:30', kind: 'adjustment', bucketName: 'Vacanze', amountCents: '-5000', balanceAfterCents: '1725000', note: '=evil' }], 'it-IT');
    expect(text).toBe("\uFEFFData;Ora;Tipo;Bucket;Importo;Saldo dopo;Nota\r\n21/12/2026;10:30;Rettifica;Vacanze;-50,00;17250,00;'=evil\r\n");
  });
});

describe('POST /api/operations/export', () => {
  async function createApp() {
    const app = Fastify();
    app.setErrorHandler((error, _request, reply) => reply.code(error instanceof ZodError ? 400 : 500).send({ error: 'ERROR' }));
    registerOperationRoutes(app); await app.ready();
    return app;
  }
  beforeEach(() => { queryMock.mockReset(); queryMock.mockResolvedValue({ rows: [{ day: '21/12/2026', time: '10:30', kind: 'transfer', bucketName: 'Conto', amountCents: '-1000', balanceAfterCents: '9000', note: null }] }); });

  it('returns a downloadable CSV of the signed-in user only', async () => {
    const response = await (await createApp()).inject({ method: 'POST', url: '/api/operations/export', payload: {} });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(response.headers['content-disposition']).toMatch(/^attachment; filename="movimenti-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(response.body).toContain('21/12/2026;10:30;Trasferimento;Conto;-10,00;90,00;');
    expect(queryMock.mock.calls[0]![1]).toEqual(['00000000-0000-4000-8000-000000000002']);
  });

  it('binds every filter instead of writing it into the SQL', async () => {
    const bucketId = '00000000-0000-4000-8000-000000000010';
    await (await createApp()).inject({ method: 'POST', url: '/api/operations/export', payload: { year: '2026', month: '12', bucketId, kind: 'adjustment', q: "x'; DROP TABLE operations;--" } });
    const [sql, params] = queryMock.mock.calls[0]!;
    expect(params).toContain(bucketId);
    expect(params).toContain('adjustment');
    expect(params).toContain("x'; DROP TABLE operations;--");
    expect(String(sql)).not.toContain('DROP TABLE');
    expect(String(sql)).toContain('e.bucket_id=');
  });

  it('refuses malformed filters before touching the database', async () => {
    const app = await createApp();
    for (const payload of [{ kind: 'refund' }, { bucketId: 'abc' }, { month: '13' }, { year: '1999' }, { q: 'x'.repeat(101) }, []]) {
      expect((await app.inject({ method: 'POST', url: '/api/operations/export', payload })).statusCode, JSON.stringify(payload)).toBe(400);
    }
    expect((await app.inject({ method: 'POST', url: '/api/operations/export' })).statusCode).toBe(400);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('still answers an app left open from the previous version, with the filters in the address', async () => {
    const response = await (await createApp()).inject({ method: 'GET', url: '/api/operations/export?kind=transfer&q=affitto' });
    expect(response.statusCode).toBe(200);
    expect(queryMock.mock.calls[0]![1]).toEqual(expect.arrayContaining(['transfer', 'affitto']));
  });

  it('refuses an export that would be enormous', async () => {
    queryMock.mockResolvedValue({ rows: new Array(100_001).fill({ day: '', time: '', kind: 'adjustment', bucketName: '', amountCents: '1', balanceAfterCents: '1', note: null }) });
    const response = await (await createApp()).inject({ method: 'POST', url: '/api/operations/export', payload: {} });
    expect(response.statusCode).toBe(413);
    expect(response.json()).toEqual({ error: 'EXPORT_TOO_LARGE' });
  });
});
