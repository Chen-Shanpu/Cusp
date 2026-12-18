import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openProjects } from '../server/store.mjs'

function pair(t, options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'prism-store-'))
  const projects = openProjects(root, options)
  t.after(() => {
    projects.close()
    rmSync(root, { recursive: true, force: true })
  })
  return { a: projects.forUser('alice'), b: projects.forUser('bob'), root }
}
function paper(data = 'text', assets = {}) {
  return { name: 'Draft', main: 'main.tex', files: { 'main.tex': data, ...assets } }
}

test('archive, restore and purge check ownership and stale revisions', (t) => {
  const { a, b } = pair(t)
  const p = a.create(paper())
  const v = a.checkpoint(p, 'draft')
  assert.throws(() => a.purge(p.id, p.rev), { status: 409 })
  assert.throws(() => b.archive(p.id, p.rev), { status: 404 })
  assert.throws(() => a.archive(p.id, 99), { status: 409 })
  a.archive(p.id, p.rev)
  assert.equal(a.list().length, 1)
  assert.notEqual(a.list()[0].id, p.id)
  assert.equal(a.archived()[0].id, p.id)
  assert.throws(() => a.read(p.id), { status: 404 })
  assert.deepEqual(b.archived(), [])
  assert.throws(() => b.restore(p.id), { status: 404 })
  assert.throws(() => b.purge(p.id, p.rev), { status: 409 })
  assert.deepEqual(a.restore(p.id), { id: p.id })
  assert.deepEqual(a.version(p.id, v.time), p)
  assert.throws(() => a.save(p), { status: 409 })
  a.archive(p.id, a.read(p.id).rev)
  assert.throws(() => a.purge(p.id, p.rev), { status: 409 })
  assert.deepEqual(a.purge(p.id, a.archived()[0].rev), { ok: true })
  assert.throws(() => a.restore(p.id), { status: 404 })
  assert.deepEqual(a.archived(), [])
})

test('collection preserves shared files, snapshots, other accounts and pending uploads', (t) => {
  const { a, b } = pair(t)
  const upload = (key) => a.upload(Buffer.from(key))
  const obsolete = upload('gone')
  const shared = upload('shared')
  const historic = upload('version')
  const pending = upload('unsaved')
  b.upload(Buffer.from('gone'))
  const old = a.create(paper('a', { 'a.png': obsolete, 'b.pdf': shared, 'file.png': pending }))
  a.checkpoint(old, 'snapshot')
  const current = a.create(paper('b', { 'shared.png': shared, 'historic.png': historic }))
  a.checkpoint(current, 'with attachments')
  a.save({ ...current, files: paper('b', { 'shared.png': shared }).files })
  const later = Date.now() + 25 * 3600_000
  t.mock.method(Date, 'now', () => later)
  upload('unsaved')
  const fresh = upload('new')
  a.archive(old.id, old.rev)
  a.purge(old.id, old.rev)
  assert.throws(() => a.asset(obsolete.blob), { status: 404 })
  assert.equal(b.asset(obsolete.blob).toString(), 'gone')
  assert.equal(a.asset(shared.blob).toString(), 'shared')
  assert.equal(a.asset(historic.blob).toString(), 'version')
  assert.equal(a.asset(pending.blob).toString(), 'unsaved')
  assert.equal(a.asset(fresh.blob).toString(), 'new')
})

test('live edits can rotate automatic backups at quota without pruning user snapshots', (t) => {
  const { a } = pair(t, { quotaBytes: 2200 })
  const p = a.create(paper('x'.repeat(1000)))
  const edited = { ...p, files: paper('y'.repeat(900)).files }
  assert.equal(a.save(edited).rev, 2)
  assert.equal(a.history(p.id).length, 0)
  const current = a.read(p.id)
  a.save({ ...current, files: paper('text').files })
  assert.equal(a.history(p.id).length, 1)
  const v = a.checkpoint(a.read(p.id), '自动保存')
  a.save({ ...a.read(p.id), files: paper('z'.repeat(1300)).files })
  assert.equal(a.history(p.id).length, 1)
  assert.equal(a.version(p.id, v.time).files['main.tex'], 'text')
  assert.throws(() => a.save({ ...a.read(p.id), files: paper('z'.repeat(2000)).files }), { status: 413 })
  assert.equal(a.read(p.id).files['main.tex'].length, 1300)
  assert.throws(() => a.archive(p.id, a.read(p.id).rev), { status: 413 })
  assert.equal(a.list()[0].id, p.id)
})

test('quota collection reclaims uncommitted uploads only after their grace period', (t) => {
  const { a } = pair(t, { quotaBytes: 1600 })
  const old = a.upload(Buffer.alloc(1400))
  assert.throws(() => a.upload(Buffer.alloc(1000)), { status: 413 })
  const later = Date.now() + 25 * 3600_000
  t.mock.method(Date, 'now', () => later)
  a.upload(Buffer.alloc(1000))
  assert.throws(() => a.asset(old.blob), { status: 404 })
})

test('legacy rows migrate without losing uncommitted uploads', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'prism-legacy-'))
  const db = new DatabaseSync(join(root, 'manuscripts.sqlite'))
  db.exec(`
    CREATE TABLE versions (owner TEXT,id TEXT,time INTEGER,title TEXT,body BLOB,PRIMARY KEY(owner,id,time));
    CREATE TABLE blobs (owner TEXT,hash TEXT,body BLOB,PRIMARY KEY(owner,hash));
  `)
  const key = '0'.repeat(64)
  db.prepare('INSERT INTO blobs VALUES (?,?,?)').run('alice', key, Buffer.from('asset'))
  db.close()
  const projects = openProjects(root)
  t.after(() => {
    projects.close()
    rmSync(root, { recursive: true, force: true })
  })
  const a = projects.forUser('alice')
  const p = a.create(paper())
  a.checkpoint(p, 'draft')
  a.archive(p.id, p.rev)
  a.purge(p.id, p.rev)
  assert.equal(a.asset(key).toString(), 'asset')
})
